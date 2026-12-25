//! The flat form of a bent sheet, worked out from the model alone: whoever drew it need not have
//! used a sheet metal function.
//!
//! The faces of one side of the sheet are laid into a plane one after the other, from the largest
//! on over every smooth edge. A bend becomes a strip as long as the fibre that keeps its length:
//! angle × (inner radius + K × thickness). Both sides are laid out and must show the same, and the
//! flat form must hold as much material as the model: a sheet of uneven thickness, a flange at a
//! sharp edge or anything welded on would be left out unseen otherwise.

use crate::Shape;
use crate::dxf::{Seg, apart, join, nurbs_at, sort_into_parts};
use crate::geom::{Contour, Vertex};
use crate::mesh::Solid;
use crate::model::{Body, Curve, Edge, Surface, V3, cross, dot, sub, unit};
use crate::solid::{CHORD, OFF, P, THICK, View, in_place, same_outline, thousandth};
use cavalier_contours::polyline::PlineSource;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, VecDeque};
use std::f64::consts::{PI, TAU};

/// Points nearer than this are one (mm).
const SAME: f64 = 0.01;
/// Two faces go over into each other when their normals differ by less (cosine).
const SMOOTH: f64 = 0.9995;
/// A gap round a cylinder smaller than this is none: a closed tube (radians).
const SLIT: f64 = 0.04;
/// That many flat faces are tried as the one to begin with, the largest first.
const TRIES: usize = 6;
/// A notch at the end of a bend line: how deep, and half as wide as it is at the rim (mm). At a
/// right angle a torch still reaches nearly to its tip.
const NOTCH: f64 = 2.0;
/// Smaller ones do not show after the cut.
const NOTCH_LEAST: f64 = 1.2;
/// How far from the rim the dots on a bend line are (mm).
const DOT: f64 = 5.0;

/// Why there is no flat form.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Why {
    /// It is no bent sheet.
    None,
    /// Not of one thickness, or something of it hangs on a sharp edge.
    Uneven,
    /// Closed round: it would have to be cut open somewhere.
    Closed,
    /// Two places of the flat form lie on each other.
    Overlap,
    /// Curved in two directions, a cone, or a curve that could not be read.
    Curved,
}

/// A bent sheet taken apart. Its flat form follows from this for any K ([`Bent::flat`]).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Bent {
    pub thickness: f64,
    /// The inner radii of its bends, each once, with an estimated K.
    pub radii: Vec<Radius>,
    /// The side towards the eye, and the other one, both seen from there.
    sides: [Vec<Piece>; 2],
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Radius {
    pub r: f64,
    pub k: f64,
}

/// A face of one side. A flat one lies as it is; of a bend the points are mm along its axis and
/// the angle round it.
#[derive(Debug, Clone, Serialize, Deserialize)]
struct Piece {
    bend: Option<Bend>,
    /// The rim of the sheet it has.
    rim: Vec<Vec<Seg>>,
    /// The edges to other faces: which, and its two ends here and there. The first piece lies
    /// still, any other is laid against the first one named here.
    joints: Vec<(usize, [P; 2], [P; 2])>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct Bend {
    /// Which of [`Bent::radii`].
    radius: usize,
    /// Bends of one line have one number.
    axis: usize,
    /// Towards the eye.
    up: bool,
    /// Along the axis, and round it.
    along: (f64, f64),
    round: (f64, f64),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Mark {
    #[default]
    None,
    Notches,
    Dots,
}

/// The flat form, its box starting at (0, 0), seen as it lies on the table.
#[derive(Debug, Clone, Serialize)]
pub struct Flat {
    pub shape: Shape,
    pub bends: Vec<Line>,
    /// Places on the bend lines to be marked before the cut.
    pub dots: Vec<P>,
    /// From the left to the right over the upright bend lines, from the front to the back over the
    /// others.
    pub across: Chain,
    pub up: Chain,
    /// It has pockets, which are not cut.
    #[serde(skip)]
    pub pockets: bool,
    /// Its rim is slanted or rounded; the cut is straight.
    #[serde(skip)]
    pub slanted: bool,
}

/// A bend line in the middle of what is bent.
#[derive(Debug, Clone, Serialize)]
pub struct Line {
    /// The pieces of it, where it is broken by an opening.
    pub parts: Vec<(P, P)>,
    /// How wide the strip is that is bent.
    pub width: f64,
    /// Degrees from flat.
    pub angle: f64,
    /// Inside.
    pub radius: f64,
    pub up: bool,
    /// It has a notch or a dot, if that was asked for.
    pub marked: bool,
}

/// Distances to set the stop of the press brake by.
#[derive(Debug, Clone, Default, Serialize)]
pub struct Chain {
    /// Rim, bend lines, rim (mm); empty without a bend line in this direction.
    pub at: Vec<f64>,
    /// The bent sheet, each side measured outside; empty where the bends do not follow each other.
    pub legs: Vec<f64>,
}

/// How far from the inner side the fibre lies that keeps its length, in parts of the thickness:
/// the rule of thumb of DIN 6935.
pub fn k_factor(radius: f64, thickness: f64) -> f64 {
    let k = (0.65 + 0.5 * (radius / thickness).log10()).clamp(0.0, 1.0) / 2.0;
    (k * 100.0).round() / 100.0
}

// ---------------------------------------------------------------- Taking the model apart

/// A round face that is a bend: it has another one round the same axis, a thickness apart.
struct Round {
    origin: V3,
    axis: V3,
    /// Outwards, seen from the material.
    out: bool,
    inner: f64,
}

struct Sheet<'a> {
    body: &'a Body,
    mesh: &'a Solid<'a>,
    /// The faces at each edge.
    beside: Vec<Vec<usize>>,
    rounds: HashMap<usize, Round>,
}

fn off_axis(p: V3, origin: V3, axis: V3) -> V3 {
    let to = sub(p, origin);
    let along = dot(to, axis);
    std::array::from_fn(|i| to[i] - axis[i] * along)
}
fn flip(n: V3, on: bool) -> V3 {
    if on { n.map(|c| -c) } else { n }
}

impl<'a> Sheet<'a> {
    /// The round faces that have a partner `thick` away.
    fn of(body: &'a Body, mesh: &'a Solid<'a>, thick: f64) -> Option<Sheet<'a>> {
        let mut beside = vec![vec![]; body.edges.len()];
        for (k, f) in body.faces.iter().enumerate() {
            for e in f.border.as_ref()? {
                beside.get_mut(*e)?.push(k);
            }
        }
        let all: Vec<(usize, V3, V3, f64, bool)> = (body.faces.iter().enumerate())
            .filter_map(|(k, f)| match f.surface {
                Surface::Cylinder {
                    origin,
                    axis,
                    radius,
                } => {
                    let axis = unit(axis)?;
                    Some((k, origin, axis, radius, mesh.round_out(k, origin, axis)?))
                }
                _ => None,
            })
            .collect();
        let partner = |(_, o, a, r, out): &(usize, V3, V3, f64, bool)| {
            all.iter().find(|(_, p, b, s, other)| {
                let d = off_axis(*p, *o, *a);
                out != other
                    && dot(*a, *b).abs() > 1.0 - 1e-6
                    && dot(d, d).sqrt() < OFF
                    // The outer one is the one round outwards.
                    && ((r - s) * if *out { 1.0 } else { -1.0 } - thick).abs() < OFF
            })
        };
        let rounds = (all.iter())
            .filter_map(|c| {
                let (_, _, _, s, _) = partner(c)?;
                let (k, origin, axis, r, out) = *c;
                Some((
                    k,
                    Round {
                        origin,
                        axis,
                        out,
                        inner: r.min(*s),
                    },
                ))
            })
            .collect();
        Some(Sheet {
            body,
            mesh,
            beside,
            rounds,
        })
    }

    /// Away from the material, at a point of the face.
    fn out(&self, face: usize, p: V3) -> Option<V3> {
        match self.body.faces[face].surface {
            Surface::Plane { normal, .. } => {
                let n = unit(normal)?;
                Some(flip(n, dot(n, self.mesh.out(face)?) < 0.0))
            }
            Surface::Cylinder { .. } => {
                let r = self.rounds.get(&face)?;
                Some(flip(unit(off_axis(p, r.origin, r.axis))?, !r.out))
            }
            Surface::Other => None,
        }
    }

    /// Whether the sheet goes on at this edge from one face to the other.
    fn goes_on(&self, edge: &Edge, from: usize, to: usize) -> bool {
        let Some((a, z)) = edge.start.zip(edge.end) else {
            return false;
        };
        let Some(way) = unit(sub(z, a)) else {
            return false;
        };
        let straight = edge
            .mid
            .is_none_or(|m| dot(off_axis(m, a, way), off_axis(m, a, way)).sqrt() < OFF);
        let along =
            |f: usize| (self.rounds.get(&f)).is_none_or(|r| dot(r.axis, way).abs() > SMOOTH);
        let smooth = [a, z].iter().all(|p| {
            (self.out(from, *p).zip(self.out(to, *p))).is_some_and(|(m, n)| dot(m, n) > SMOOTH)
        });
        straight && along(from) && along(to) && smooth
    }

    /// All faces of the side `first` is on, each after one it hangs on.
    fn side(&self, first: usize) -> Vec<usize> {
        let mut found = vec![first];
        let mut open = VecDeque::from([first]);
        while let Some(f) = open.pop_front() {
            for e in self.body.faces[f].border.iter().flatten() {
                for g in &self.beside[*e] {
                    if !found.contains(g) && self.goes_on(&self.body.edges[*e], f, *g) {
                        found.push(*g);
                        open.push_back(*g);
                    }
                }
            }
        }
        found
    }

    /// The face opposite: as large as can be, a thickness below the middle of this one.
    fn opposite(&self, face: usize, view: &View, thick: f64) -> Option<usize> {
        let place = |f: usize| -> Option<(P, f64)> {
            let pts = (self.body.faces[f].border.iter().flatten())
                .filter_map(|e| self.body.edges[*e].start)
                .collect::<Vec<_>>();
            let first = pts.first()?;
            let (mut lo, mut hi) = (view.at(*first), view.at(*first));
            for p in pts.iter().map(|p| view.at(*p)) {
                lo = (lo.0.min(p.0), lo.1.min(p.1));
                hi = (hi.0.max(p.0), hi.1.max(p.1));
            }
            Some((
                ((lo.0 + hi.0) / 2.0, (lo.1 + hi.1) / 2.0),
                view.height(*first),
            ))
        };
        let (m, h) = place(face)?;
        (0..self.body.faces.len())
            .filter(|f| matches!(self.body.faces[*f].surface, Surface::Plane { .. }))
            .filter(|f| {
                self.out(*f, [0.0; 3])
                    .is_some_and(|n| dot(n, view.n) < -SMOOTH)
            })
            .filter_map(|f| place(f).map(|(n, g)| (f, apart(m, n), h - g)))
            .filter(|(_, _, d)| (d - thick).abs() < OFF)
            .min_by(|a, b| a.1.total_cmp(&b.1))
            .map(|(f, ..)| f)
    }

    /// The faces of one side with what is needed to lay them out; `away`: seen from behind.
    fn pieces(
        &self,
        faces: &[usize],
        view: &View,
        away: bool,
        radii: &[f64],
        axes: &mut Vec<(V3, V3)>,
    ) -> Result<Vec<Piece>, Why> {
        let place: HashMap<usize, usize> = faces.iter().enumerate().map(|(i, f)| (*f, i)).collect();
        // An edge of two faces of this side is no rim.
        let mut seen: BTreeMap<usize, Vec<usize>> = BTreeMap::new();
        for f in faces {
            for e in self.body.faces[*f].border.iter().flatten() {
                seen.entry(*e).or_default().push(*f);
            }
        }
        // Each face as a map of its own.
        let mut maps = vec![];
        for (i, f) in faces.iter().enumerate() {
            maps.push(match self.rounds.get(f) {
                None if i == 0 => Map::Flat(View { ..*view }),
                None => {
                    let n = self.out(*f, [0.0; 3]).ok_or(Why::Curved)?;
                    Map::Flat(View::facing(flip(n, away)).ok_or(Why::Curved)?)
                }
                Some(r) => Map::Round(self.round_map(*f, r, r.out == away)?),
            });
        }
        let mut out = vec![];
        for (i, f) in faces.iter().enumerate() {
            let map = &maps[i];
            let mut piece = Piece {
                bend: None,
                rim: vec![],
                joints: vec![],
            };
            for e in self.body.faces[*f].border.iter().flatten() {
                let edge = &self.body.edges[*e];
                let there = &seen[e];
                if there.len() == 1 {
                    piece.rim.push(map.drawn(edge)?);
                } else if let Some(g) = there.iter().find(|g| *g != f) {
                    let (a, z) = edge.start.zip(edge.end).ok_or(Why::Curved)?;
                    let k = place[g];
                    let ends = |m: &Map| [m.at(a), m.at(z)];
                    piece.joints.push((k, ends(map), ends(&maps[k])));
                } else {
                    // Both sides of the edge are this one face.
                    return Err(Why::Closed);
                }
            }
            // It is laid against one that lies already.
            piece.joints.sort_by_key(|j| j.0);
            if let (Map::Round(m), Some(r)) = (map, self.rounds.get(f)) {
                let same = |(o, a): &(V3, V3)| {
                    let d = off_axis(*o, r.origin, r.axis);
                    dot(*a, r.axis).abs() > 1.0 - 1e-6 && dot(d, d).sqrt() < OFF
                };
                let axis = axes.iter().position(same).unwrap_or_else(|| {
                    axes.push((r.origin, r.axis));
                    axes.len() - 1
                });
                piece.bend = Some(Bend {
                    radius: (radii.iter())
                        .position(|k| (k - r.inner).abs() < OFF)
                        .ok_or(Why::Uneven)?,
                    axis,
                    up: m.up,
                    along: m.along,
                    round: m.round,
                });
            }
            out.push(piece);
        }
        Ok(out)
    }

    /// Where round its axis a face lies: the largest gap in its border is where it is open.
    fn round_map(&self, face: usize, r: &Round, up: bool) -> Result<RoundMap, Why> {
        let x = unit(cross(r.axis, [0.0, 0.0, 1.0]))
            .or_else(|| unit(cross(r.axis, [1.0, 0.0, 0.0])))
            .ok_or(Why::Curved)?;
        let mut m = RoundMap {
            origin: r.origin,
            axis: r.axis,
            x,
            y: cross(r.axis, x),
            middle: 0.0,
            along: (f64::INFINITY, f64::NEG_INFINITY),
            round: (f64::INFINITY, f64::NEG_INFINITY),
            up,
        };
        let mut pts = vec![];
        for e in self.body.faces[face].border.iter().flatten() {
            pts.extend(samples(&self.body.edges[*e]).ok_or(Why::Curved)?);
        }
        let mut angles: Vec<f64> = pts.iter().map(|p| m.angle(*p)).collect();
        angles.sort_by(f64::total_cmp);
        let first = *angles.first().ok_or(Why::Curved)?;
        let (gap, after) = (angles.windows(2).map(|w| (w[1] - w[0], w[0])))
            .chain([(
                first + TAU - angles[angles.len() - 1],
                angles[angles.len() - 1],
            )])
            .fold((0.0, 0.0), |a, b| if b.0 > a.0 { b } else { a });
        if gap < SLIT {
            return Err(Why::Closed);
        }
        m.middle = after + gap / 2.0 + PI;
        for p in pts {
            let (s, t) = m.at(p);
            m.along = (m.along.0.min(s), m.along.1.max(s));
            m.round = (m.round.0.min(t), m.round.1.max(t));
        }
        Ok(m)
    }
}

struct RoundMap {
    origin: V3,
    axis: V3,
    x: V3,
    y: V3,
    /// The angle in the middle of the face, so none of it lies where the angle jumps.
    middle: f64,
    along: (f64, f64),
    round: (f64, f64),
    up: bool,
}

impl RoundMap {
    fn angle(&self, p: V3) -> f64 {
        let d = sub(p, self.origin);
        dot(d, self.y).atan2(dot(d, self.x))
    }
    fn at(&self, p: V3) -> P {
        let turn = (self.angle(p) - self.middle + PI).rem_euclid(TAU) - PI;
        // Seen from its axis the angle runs the other way.
        let turn = if self.up { turn } else { -turn };
        (dot(sub(p, self.origin), self.axis), turn)
    }
}

enum Map {
    Flat(View),
    Round(RoundMap),
}

impl Map {
    fn at(&self, p: V3) -> P {
        match self {
            Map::Flat(v) => v.at(p),
            Map::Round(m) => m.at(p),
        }
    }
    fn drawn(&self, e: &Edge) -> Result<Vec<Seg>, Why> {
        let found = match self {
            Map::Flat(v) => e.drawn(v).filter(|p| !p.is_empty()),
            Map::Round(m) => {
                let pts: Vec<P> = samples(e)
                    .ok_or(Why::Curved)?
                    .iter()
                    .map(|p| m.at(*p))
                    .collect();
                // Straight in the flat form: along the axis, or square to it.
                let still = |c: fn(&P) -> f64| pts.iter().all(|p| (c(p) - c(&pts[0])).abs() < 1e-6);
                let whole = pts.len() > 2 && apart(pts[0], pts[pts.len() - 1]) < 1e-6;
                let ends = [pts[0], pts[pts.len() - 1]];
                let straight = !whole && (still(|p| p.0) || still(|p| p.1));
                let way = if straight { &ends[..] } else { &pts[..] };
                Some(
                    (way.windows(2))
                        .filter(|w| apart(w[0], w[1]) > 1e-12)
                        .map(|w| Seg {
                            a: w[0],
                            z: w[1],
                            b: 0.0,
                        })
                        .collect(),
                )
            }
        };
        found.ok_or(Why::Curved)
    }
}

/// Points along an edge, close enough for a bend; checked against what is known of it.
fn samples(e: &Edge) -> Option<Vec<V3>> {
    let ends = e.start.zip(e.end);
    let gap = |a: V3, z: V3| dot(sub(a, z), sub(a, z)).sqrt();
    let open = ends.filter(|(a, z)| gap(*a, *z) > 1e-6);
    let round = |o: V3, x: V3, y: V3, (ra, rb): (f64, f64)| -> Option<Vec<V3>> {
        let at = |t: f64| -> V3 {
            std::array::from_fn(|i| o[i] + x[i] * ra * t.cos() + y[i] * rb * t.sin())
        };
        let angle = |p: V3| (dot(sub(p, o), y) / rb).atan2(dot(sub(p, o), x) / ra);
        let (from, sweep) = match open {
            None => (0.0, TAU),
            Some((a, z)) => {
                let on = (angle(z) - angle(a)).rem_euclid(TAU);
                let to_mid = (angle(e.mid?) - angle(a)).rem_euclid(TAU);
                (angle(a), if to_mid < on { on } else { on - TAU })
            }
        };
        let step = (8.0 * CHORD / ra.max(rb)).sqrt().min(SLIT / 2.0);
        let n = ((sweep.abs() / step).ceil() as usize).clamp(4, 2000);
        let mut pts: Vec<V3> = (0..=n)
            .map(|k| at(from + sweep * k as f64 / n as f64))
            .collect();
        if let Some((a, z)) = open {
            (pts[0], pts[n]) = (a, z);
        }
        Some(pts)
    };
    let ways: Vec<Vec<V3>> = match &e.curve {
        Curve::Line => ends.map(|(a, z)| vec![a, z]).into_iter().collect(),
        Curve::Circle {
            origin,
            normal,
            radius,
        } => {
            let from =
                open.map_or_else(|| cross(*normal, [0.3, 0.5, 0.8]), |(a, _)| sub(a, *origin));
            let x = unit(from)?;
            let y = cross(unit(*normal)?, x);
            round(*origin, x, y, (*radius, *radius))
                .into_iter()
                .collect()
        }
        Curve::Ellipse {
            origin,
            axis,
            major,
            minor,
        } => {
            // Its plane is only known by the points on it.
            let x = unit(*axis)?;
            let y = [e.start, e.quarter, e.mid, e.end]
                .into_iter()
                .flatten()
                .map(|p| off_axis(p, *origin, x))
                .max_by(|a, b| dot(*a, *a).total_cmp(&dot(*b, *b)))
                .and_then(unit)?;
            round(*origin, x, y, (*major, *minor)).into_iter().collect()
        }
        Curve::Spline {
            degree: p,
            knots,
            points,
            weights,
            multiplied,
        } => {
            let n = points.len();
            if !(1..=25).contains(p)
                || n <= *p
                || knots.len() != n + p + 1
                || knots.windows(2).any(|k| k[1] < k[0])
                || !(weights.is_empty() || weights.len() == n)
                || weights.iter().any(|w| *w <= 0.0)
            {
                return None;
            }
            let long: f64 = points.windows(2).map(|w| gap(w[0], w[1])).sum();
            let many = ((long / (25.0 * CHORD)).ceil() as usize).clamp(16, 4000);
            let (u0, u1) = (knots[*p], knots[n]);
            let w = |i: usize| weights.get(i).copied().unwrap_or(1.0);
            let along = |times_weight: bool| -> Vec<V3> {
                let point = |i: usize| points[i].map(|c| if times_weight { c / w(i) } else { c });
                (0..=many)
                    .map(|k| {
                        let u = u0 + (u1 - u0) * k as f64 / many as f64;
                        nurbs_at(*p, knots, w, point, n, u)
                    })
                    .collect()
            };
            let mut all = vec![along(false)];
            if *multiplied && !weights.is_empty() {
                all.push(along(true));
            }
            // Only the part between its ends, over the seam of a closed one if need be.
            let nearest = |pts: &[V3], p: V3| {
                (0..pts.len()).min_by(|a, b| gap(pts[*a], p).total_cmp(&gap(pts[*b], p)))
            };
            let between = |pts: Vec<V3>| -> Vec<Vec<V3>> {
                let Some((a, z)) = open else {
                    return vec![pts];
                };
                let (Some(s), Some(t)) = (nearest(&pts, a), nearest(&pts, z)) else {
                    return vec![];
                };
                let (lo, hi) = (s.min(t), s.max(t));
                let mut inner = pts[lo..=hi].to_vec();
                let mut outer: Vec<V3> = pts[hi..]
                    .iter()
                    .chain(&pts[1..=lo.max(1)])
                    .copied()
                    .collect();
                if s > t {
                    inner.reverse();
                } else {
                    outer.reverse();
                }
                let closed = gap(pts[0], pts[pts.len() - 1]) < SAME;
                let mut ways = vec![inner];
                if closed {
                    ways.push(outer);
                }
                for w in &mut ways {
                    let last = w.len() - 1;
                    w[0] = a;
                    if last > 0 {
                        w[last] = z;
                    } else {
                        w.push(z);
                    }
                }
                ways
            };
            all.into_iter().flat_map(between).collect()
        }
        Curve::Unknown => return None,
    };
    let beside = |way: &[V3], p: V3| {
        way.windows(2).any(|w| {
            let d = sub(w[1], w[0]);
            let l = dot(d, d);
            let t = if l > 0.0 {
                (dot(sub(p, w[0]), d) / l).clamp(0.0, 1.0)
            } else {
                0.0
            };
            gap(p, std::array::from_fn(|i| w[0][i] + d[i] * t)) < OFF
        })
    };
    let known = || [e.start, e.quarter, e.mid, e.end].into_iter().flatten();
    ways.into_iter()
        .find(|w| w.len() > 1 && known().all(|p| beside(w, p)))
}

/// Takes a bent sheet apart.
pub(crate) fn take_apart(body: &Body, mesh: &Solid) -> Result<Bent, Why> {
    let mut flat: Vec<(usize, f64)> = (body.faces.iter().enumerate())
        .filter(|(_, f)| matches!(f.surface, Surface::Plane { .. }))
        .map(|(k, f)| (k, f.area))
        .collect();
    flat.sort_by(|a, b| b.1.total_cmp(&a.1));
    let mut why = Why::None;
    for (first, _) in flat.into_iter().take(TRIES) {
        match from_face(body, mesh, first) {
            Ok(b) => return Ok(b),
            Err(w) if why == Why::None => why = w,
            Err(_) => {}
        }
    }
    Err(why)
}

fn from_face(body: &Body, mesh: &Solid, first: usize) -> Result<Bent, Why> {
    let n = mesh.out(first).ok_or(Why::None)?;
    let thickness = (mesh.thickness(first, n))
        .filter(|t| *t < THICK)
        .map(thousandth)
        .ok_or(Why::None)?;
    let sheet = Sheet::of(body, mesh, thickness).ok_or(Why::None)?;
    let front = sheet.side(first);
    if !front.iter().any(|f| sheet.rounds.contains_key(f)) {
        return Err(Why::None);
    }
    let n = sheet.out(first, [0.0; 3]).ok_or(Why::None)?;
    let view = View::facing(n).ok_or(Why::None)?;
    let other = sheet.opposite(first, &view, thickness).ok_or(Why::Uneven)?;
    let back = sheet.side(other);
    // Seen from the side most of it is bent towards.
    let up = |side: &[usize]| {
        (side.iter().filter_map(|f| sheet.rounds.get(f)))
            .filter(|r| !r.out)
            .count()
    };
    let (front, back) = if up(&back) > up(&front) {
        (back, front)
    } else {
        (front, back)
    };
    let n = sheet.out(front[0], [0.0; 3]).ok_or(Why::None)?;
    let view = View::facing(n).ok_or(Why::None)?;
    let mut radii: Vec<f64> = vec![];
    for r in front.iter().filter_map(|f| sheet.rounds.get(f)) {
        if !radii.iter().any(|k| (k - r.inner).abs() < OFF) {
            radii.push(r.inner);
        }
    }
    radii.sort_by(f64::total_cmp);
    let mut axes = vec![];
    let bent = Bent {
        thickness,
        sides: [
            sheet.pieces(&front, &view, false, &radii, &mut axes)?,
            sheet.pieces(&back, &view, true, &radii, &mut axes)?,
        ],
        radii: (radii.iter())
            .map(|r| Radius {
                r: thousandth(*r),
                k: k_factor(*r, thickness),
            })
            .collect(),
    };
    // With the fibre in the middle the flat form holds what the model does.
    let half = vec![0.5; radii.len()];
    let area =
        |s: &Shape| s.outer.area().abs() - s.holes.iter().map(|h| h.area().abs()).sum::<f64>();
    let [a, b] = [bent.side(0, &half)?.0, bent.side(1, &half)?.0];
    let held = (area(&a) + area(&b)) / 2.0 * thickness;
    let off = (held / mesh.volume() - 1.0).abs();
    let flat = bent.flat(&half, Mark::None)?;
    // Faces that touch neither side: pockets have some, and what was left out.
    let beyond = || {
        (0..body.faces.len()).any(|f| {
            !front.contains(&f)
                && !back.contains(&f)
                && !(body.faces[f].border.iter().flatten())
                    .flat_map(|e| &sheet.beside[*e])
                    .any(|g| front.contains(g) || back.contains(g))
        })
    };
    let odd = off > 0.03 || (off > 0.004 && !flat.pockets && !flat.slanted && beyond());
    if odd {
        let all: f64 = body.faces.iter().map(|f| f.area).sum();
        let curved: f64 = (body.faces.iter())
            .filter(|f| f.surface == Surface::Other)
            .map(|f| f.area)
            .sum();
        return Err(if curved > 0.05 * all {
            Why::Curved
        } else {
            Why::Uneven
        });
    }
    bent.flat(&bent.estimated(), Mark::None)?;
    Ok(bent)
}

// ---------------------------------------------------------------- Laying it out

/// Turned and moved.
#[derive(Clone, Copy)]
struct Place {
    c: f64,
    s: f64,
    x: f64,
    y: f64,
}
impl Place {
    fn at(&self, p: P) -> P {
        (
            p.0 * self.c - p.1 * self.s + self.x,
            p.0 * self.s + p.1 * self.c + self.y,
        )
    }
    /// So that `here` comes to lie on `there`.
    fn onto(here: [P; 2], there: [P; 2]) -> Place {
        let way = |[a, z]: [P; 2]| (z.1 - a.1).atan2(z.0 - a.0);
        let (s, c) = (way(there) - way(here)).sin_cos();
        let mid = |[a, z]: [P; 2]| ((a.0 + z.0) / 2.0, (a.1 + z.1) / 2.0);
        let turned = Place {
            c,
            s,
            x: 0.0,
            y: 0.0,
        };
        let (m, to) = (turned.at(mid(here)), mid(there));
        Place {
            x: to.0 - m.0,
            y: to.1 - m.1,
            ..turned
        }
    }
}

/// A bend as it lies in the flat form.
struct Strip {
    axis: usize,
    radius: usize,
    up: bool,
    /// Along the line.
    way: P,
    /// Along the line and across it, from (0, 0).
    along: Vec<(f64, f64)>,
    across: (f64, f64),
    /// The flat pieces at its lower and its upper rim.
    beside: [Vec<usize>; 2],
}

impl Bent {
    pub fn estimated(&self) -> Vec<f64> {
        self.radii.iter().map(|r| r.k).collect()
    }

    /// The distance of the fibre that keeps its length from the axis.
    fn fibre(&self, radius: usize, k: &[f64]) -> f64 {
        let k = k.get(radius).copied().unwrap_or(self.radii[radius].k);
        self.radii[radius].r + k * self.thickness
    }

    /// One side laid out: its shape and where each piece came to lie.
    fn side(&self, which: usize, k: &[f64]) -> Result<(Shape, Vec<Place>), Why> {
        let pieces = &self.sides[which];
        let scaled = |i: usize, p: P| match &pieces[i].bend {
            Some(b) => (p.0, p.1 * self.fibre(b.radius, k)),
            None => p,
        };
        let mut places: Vec<Place> = vec![];
        for (i, piece) in pieces.iter().enumerate() {
            let both = |i: usize, e: [P; 2]| e.map(|p| scaled(i, p));
            let place = match piece.joints.iter().find(|j| j.0 < i) {
                Some((on, here, there)) => {
                    let there = both(*on, *there).map(|p| places[*on].at(p));
                    Place::onto(both(i, *here), there)
                }
                None if i == 0 => Place {
                    c: 1.0,
                    s: 0.0,
                    x: 0.0,
                    y: 0.0,
                },
                None => return Err(Why::Curved),
            };
            // Round a closed ring the last one does not meet the first.
            for (on, here, there) in piece.joints.iter().filter(|j| j.0 < i) {
                let (a, b) = (both(i, *here), both(*on, *there));
                if (0..2).any(|e| apart(place.at(a[e]), places[*on].at(b[e])) > OFF) {
                    return Err(Why::Closed);
                }
            }
            places.push(place);
        }
        let rims: Vec<Vec<Seg>> = (pieces.iter().enumerate())
            .flat_map(|(i, p)| p.rim.iter().map(move |r| (i, r)))
            .map(|(i, r)| {
                let at = |p: P| places[i].at(scaled(i, p));
                (r.iter())
                    .map(|s| Seg {
                        a: at(s.a),
                        z: at(s.z),
                        b: s.b,
                    })
                    .collect()
            })
            .collect();
        let (contours, open) = join(rims, SAME);
        if !open.is_empty() || contours.is_empty() {
            return Err(Why::Curved);
        }
        let crossed = |c: &Contour| c.to_pline().scan_for_self_intersect();
        let contours: Vec<Contour> = contours.iter().map(|c| c.simplified(0.002)).collect();
        if contours.iter().any(crossed) {
            return Err(Why::Overlap);
        }
        let mut parts = sort_into_parts(contours);
        match (parts.pop(), parts.is_empty()) {
            (Some(p), true) => Ok((in_place(&p), places)),
            _ => Err(Why::Overlap),
        }
    }

    /// The flat form with these K, one for each of [`Bent::radii`].
    pub fn flat(&self, k: &[f64], mark: Mark) -> Result<Flat, Why> {
        let (over, places) = self.side(0, k)?;
        let (under, _) = self.side(1, k)?;
        let slanted = !same_outline(&over.outer, &under.outer);
        let outer = if under.outer.area().abs() > over.outer.area().abs() {
            under.outer
        } else {
            over.outer
        };
        let middle = |c: &Contour| {
            let b = c.bbox();
            ((b.min_x + b.max_x) / 2.0, (b.min_y + b.max_y) / 2.0)
        };
        let mut below = under.holes;
        let (mut holes, mut pockets) = (vec![], false);
        for h in over.holes {
            let m = middle(&h);
            let near = (0..below.len())
                .map(|i| (i, apart(m, middle(&below[i]))))
                .min_by(|a, b| a.1.total_cmp(&b.1))
                .filter(|n| n.1 < self.thickness);
            match near {
                // Of a countersink the narrow end goes through.
                Some((i, _)) => {
                    let other = below.swap_remove(i);
                    holes.push(if other.area().abs() < h.area().abs() {
                        other
                    } else {
                        h
                    });
                }
                None => pockets = true,
            }
        }
        pockets |= !below.is_empty();
        let strips = self.strips(&places, k);
        // The bend lines upright or level, the longest of them decides.
        let long = |s: &Strip| s.along.iter().map(|a| a.1 - a.0).sum::<f64>();
        let turn = (strips.iter())
            .max_by(|a, b| (long(a) + SAME).total_cmp(&long(b)))
            .map_or(0.0, |s| {
                let a = s.way.1.atan2(s.way.0).to_degrees();
                (a / 90.0).round() * 90.0 - a
            });
        let turn = if turn.abs() < 1e-6 { 0.0 } else { turn };
        let b = outer.transformed(turn, 0.0, 0.0).bbox();
        let lie = |c: &Contour| c.with_ccw(true).transformed(turn, -b.min_x, -b.min_y);
        let (s, c) = turn.to_radians().sin_cos();
        let to = Place {
            c,
            s,
            x: -b.min_x,
            y: -b.min_y,
        };
        let mut shape = Shape {
            outer: lie(&outer),
            holes: holes.iter().map(lie).collect(),
        };
        let size = (b.width(), b.height());
        let mut lines: Vec<(Line, &Strip)> =
            (strips.iter()).map(|s| (self.line(s, &to, k), s)).collect();
        // Upright ones from the left, level ones from the front, then the others.
        let rank = |l: &Line| {
            let (a, z) = l.parts[0];
            match (upright(l), level(l)) {
                (true, _) => (0, a.0),
                (_, true) => (1, a.1),
                _ => (2, (a.0 + z.0) / 2.0),
            }
        };
        lines.sort_by(|a, b| {
            let (p, q) = (rank(&a.0), rank(&b.0));
            p.0.cmp(&q.0)
                .then(if (p.1 - q.1).abs() < SAME {
                    std::cmp::Ordering::Equal
                } else {
                    p.1.total_cmp(&q.1)
                })
                .then(a.0.parts[0].0.1.total_cmp(&b.0.parts[0].0.1))
                .then(a.0.parts[0].0.0.total_cmp(&b.0.parts[0].0.0))
        });
        let across = self.chain(&lines, upright, |p| p.0, (c, -s), size.0);
        let up = self.chain(&lines, level, |p| p.1, (s, c), size.1);
        let mut bends: Vec<Line> = lines.into_iter().map(|l| l.0).collect();
        let mut dots = vec![];
        for l in &mut bends {
            l.marked = match mark {
                Mark::None => false,
                Mark::Notches => notch(&mut shape.outer, l),
                Mark::Dots => {
                    let found = dots_on(&shape, l);
                    dots.extend(&found);
                    !found.is_empty()
                }
            };
        }
        Ok(Flat {
            shape,
            bends,
            dots,
            across,
            up,
            pockets,
            slanted,
        })
    }

    /// The bends, those that lie on one line together.
    fn strips(&self, places: &[Place], k: &[f64]) -> Vec<Strip> {
        let pieces = &self.sides[0];
        let mut out: Vec<Strip> = vec![];
        for (i, piece) in pieces.iter().enumerate() {
            let Some(b) = &piece.bend else { continue };
            let f = self.fibre(b.radius, k);
            let at = |s: f64, t: f64| places[i].at((s, t * f));
            let (a, z) = (at(b.along.0, b.round.0), at(b.along.1, b.round.1));
            let known = out.iter().position(|s| {
                let (lo, hi) = ends(s.way, a, z).1;
                s.axis == b.axis
                    && s.up == b.up
                    && s.radius == b.radius
                    && lo < s.across.1 + OFF
                    && hi > s.across.0 - OFF
            });
            let n = known.unwrap_or_else(|| {
                out.push(Strip {
                    axis: b.axis,
                    radius: b.radius,
                    up: b.up,
                    way: straightened((places[i].c, places[i].s)),
                    along: vec![],
                    across: (f64::INFINITY, f64::NEG_INFINITY),
                    beside: [vec![], vec![]],
                });
                out.len() - 1
            });
            let s = &mut out[n];
            let (along, across) = ends(s.way, a, z);
            s.along.push(along);
            s.across = (s.across.0.min(across.0), s.across.1.max(across.1));
            for (on, here, _) in &piece.joints {
                if pieces[*on].bend.is_none() {
                    let p = at(here[0].0, here[0].1);
                    let q = p.1 * s.way.0 - p.0 * s.way.1;
                    let middle = (across.0 + across.1) / 2.0;
                    s.beside[usize::from(q > middle)].push(self.panel(*on));
                }
            }
        }
        for s in &mut out {
            // Pieces beside or behind each other become one.
            s.along.sort_by(|a, b| a.0.total_cmp(&b.0));
            let mut one: Vec<(f64, f64)> = vec![];
            for a in s.along.drain(..) {
                match one.last_mut() {
                    Some(l) if a.0 < l.1 + SAME => l.1 = l.1.max(a.1),
                    _ => one.push(a),
                }
            }
            s.along = one;
        }
        out
    }

    /// The first of the flat pieces that lie in one plane with this one.
    fn panel(&self, piece: usize) -> usize {
        let pieces = &self.sides[0];
        let mut at = piece;
        while let Some(j) =
            (pieces[at].joints.iter()).find(|j| j.0 < at && pieces[j.0].bend.is_none())
        {
            at = j.0;
        }
        at
    }

    fn line(&self, s: &Strip, to: &Place, k: &[f64]) -> Line {
        let q = (s.across.0 + s.across.1) / 2.0;
        let at = |a: f64| to.at((s.way.0 * a - s.way.1 * q, s.way.1 * a + s.way.0 * q));
        let width = s.across.1 - s.across.0;
        Line {
            parts: s.along.iter().map(|(a, z)| (at(*a), at(*z))).collect(),
            width,
            angle: (width / self.fibre(s.radius, k)).to_degrees(),
            radius: self.radii[s.radius].r,
            up: s.up,
            marked: false,
        }
    }

    /// The distances over the bend lines of one direction, `size` long altogether. `dir`: that
    /// direction, before all of it was turned to lie straight.
    fn chain(
        &self,
        lines: &[(Line, &Strip)],
        of: fn(&Line) -> bool,
        at: fn(P) -> f64,
        dir: P,
        size: f64,
    ) -> Chain {
        /// Bends at one place, and the flat pieces before and after them.
        struct Stop {
            at: f64,
            adds: Vec<f64>,
            before: Vec<usize>,
            after: Vec<usize>,
        }
        // What a bend adds to a side measured outside, less the half of it that lies there flat.
        let adds = |l: &Line| {
            let r = l.radius + self.thickness;
            let set = if l.angle < 90.5 {
                r * (l.angle.to_radians() / 2.0).tan()
            } else {
                r
            };
            set - l.width / 2.0
        };
        let mut stops: Vec<Stop> = vec![];
        for (l, s) in lines.iter().filter(|l| of(&l.0)) {
            let p = at(l.parts[0].0);
            if stops.last().is_none_or(|s| (s.at - p).abs() > OFF) {
                stops.push(Stop {
                    at: p,
                    adds: vec![],
                    before: vec![],
                    after: vec![],
                });
            }
            let stop = stops.last_mut().unwrap();
            stop.adds.push(adds(l));
            let [mut low, mut high] = s.beside.each_ref();
            if dir.1 * s.way.0 - dir.0 * s.way.1 < 0.0 {
                (low, high) = (high, low);
            }
            stop.before.extend(low);
            stop.after.extend(high);
        }
        if stops.is_empty() {
            return Chain::default();
        }
        let mut all = vec![0.0];
        all.extend(stops.iter().map(|s| s.at));
        all.push(size);
        let follow = (stops.windows(2)).all(|w| w[0].after.iter().any(|p| w[1].before.contains(p)));
        let alike = |s: &Stop| s.adds.iter().all(|a| (a - s.adds[0]).abs() < SAME);
        let legs = if follow && stops.iter().all(alike) {
            let add = |i: usize| {
                i.checked_sub(1)
                    .and_then(|i| stops.get(i))
                    .map_or(0.0, |s| s.adds[0])
            };
            (0..=stops.len())
                .map(|i| all[i + 1] - all[i] + add(i) + add(i + 1))
                .collect()
        } else {
            vec![]
        };
        Chain { at: all, legs }
    }
}

/// Along the way and across it.
fn ends(way: P, a: P, z: P) -> ((f64, f64), (f64, f64)) {
    let s = |p: P| p.0 * way.0 + p.1 * way.1;
    let q = |p: P| p.1 * way.0 - p.0 * way.1;
    let sorted = |a: f64, b: f64| (a.min(b), a.max(b));
    (sorted(s(a), s(z)), sorted(q(a), q(z)))
}

/// The same direction, to the right or straight up.
fn straightened(w: P) -> P {
    if w.0 < -1e-9 || (w.0 < 1e-9 && w.1 < 0.0) {
        (-w.0, -w.1)
    } else {
        w
    }
}

fn upright(l: &Line) -> bool {
    let (a, z) = l.parts[0];
    (a.0 - z.0).abs() < SAME
}
fn level(l: &Line) -> bool {
    let (a, z) = l.parts[0];
    (a.1 - z.1).abs() < SAME
}

/// Where the bend line leaves the contour over a straight piece of it: which, how far along it,
/// and how far along the line.
fn crossings(c: &Contour, l: &Line) -> Vec<(usize, f64, f64)> {
    let (a, z) = (l.parts[0].0, l.parts[l.parts.len() - 1].1);
    let long = apart(a, z);
    let w = ((z.0 - a.0) / long, (z.1 - a.1) / long);
    let n = c.verts.len();
    (0..n)
        .filter_map(|i| {
            let (p, q) = (c.verts[i], c.verts[(i + 1) % n]);
            let off = |v: Vertex| (v.y - a.1) * w.0 - (v.x - a.0) * w.1;
            let (d, e) = (off(p), off(q));
            if (d > 0.0) == (e > 0.0) {
                return None;
            }
            let t = d / (d - e);
            let at = (p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t);
            Some((i, t, (at.0 - a.0) * w.0 + (at.1 - a.1) * w.1))
        })
        .collect()
}

/// Notches at the rim where the line ends; whether there was room for one. Beside a corner it is
/// smaller.
fn notch(c: &mut Contour, l: &Line) -> bool {
    let (a, z) = (l.parts[0].0, l.parts[l.parts.len() - 1].1);
    let long = apart(a, z);
    let w = ((z.0 - a.0) / long, (z.1 - a.1) / long);
    let ends: Vec<f64> = (l.parts.iter())
        .flat_map(|(p, q)| [apart(a, *p), apart(a, *q)])
        .collect();
    let n = c.verts.len();
    let mut cuts: Vec<(usize, f64, f64)> = (crossings(c, l).into_iter())
        .filter_map(|(i, t, s)| {
            let (p, q) = (c.verts[i], c.verts[(i + 1) % n]);
            let side = (q.x - p.x).hypot(q.y - p.y);
            // Square to the line, or nearly so.
            let square = ((q.x - p.x) * w.0 + (q.y - p.y) * w.1).abs() < 0.35 * side;
            let deep = (t.min(1.0 - t) * side - 0.2).min(NOTCH);
            let fits = p.b == 0.0 && square && deep >= NOTCH_LEAST;
            (fits && ends.iter().any(|e| (e - s).abs() < NOTCH)).then_some((i, t, deep))
        })
        .collect();
    cuts.sort_by(|a, b| a.0.cmp(&b.0).then(a.1.total_cmp(&b.1)));
    let mut verts = vec![];
    for i in 0..n {
        let (p, q) = (c.verts[i], c.verts[(i + 1) % n]);
        verts.push(p);
        for (_, t, deep) in cuts.iter().filter(|c| c.0 == i) {
            let side = (q.x - p.x).hypot(q.y - p.y);
            let d = ((q.x - p.x) / side * deep, (q.y - p.y) / side * deep);
            let m = (p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t);
            // Counter-clockwise the material lies at the left.
            verts.push(Vertex::new(m.0 - d.0, m.1 - d.1, 0.0));
            verts.push(Vertex::new(m.0 - d.1, m.1 + d.0, 0.0));
            verts.push(Vertex::new(m.0 + d.0, m.1 + d.1, 0.0));
        }
    }
    c.verts = verts;
    !cuts.is_empty()
}

/// Two dots on each piece of the line, off the rim; one on a short piece.
fn dots_on(shape: &Shape, l: &Line) -> Vec<P> {
    let clear = |p: P| {
        shape.outer.contains(p.0, p.1)
            && shape.outer.nearest_point(p).2 > DOT / 2.0
            && (shape.holes.iter())
                .all(|h| !h.contains(p.0, p.1) && h.nearest_point(p).2 > DOT / 2.0)
    };
    (l.parts.iter())
        .flat_map(|(a, z)| {
            let long = apart(*a, *z);
            let at = |s: f64| {
                let t = s / long;
                (a.0 + (z.0 - a.0) * t, a.1 + (z.1 - a.1) * t)
            };
            if long > 3.0 * DOT {
                vec![at(DOT), at(long - DOT)]
            } else {
                vec![at(long / 2.0)]
            }
        })
        .filter(|p| clear(*p))
        .collect()
}
