//! The flat form of a bent sheet, worked out from the model alone: whoever drew it need not have
//! used a sheet metal function.
//!
//! The faces of one side of the sheet are laid into a plane one after the other, from the largest
//! on over every smooth edge. A bend becomes a strip as long as the fibre that keeps its length:
//! angle × (inner radius + K × thickness). Both sides are laid out and must show the same, and the
//! flat form must hold as much material as the model: a sheet of uneven thickness or anything
//! welded on would be left out unseen otherwise.
//!
//! Many draw a bracket without bends: two plates that meet in a sharp edge inside, outside, or
//! both. Such a corner is laid flat as the bend it becomes, its outside where it was drawn.

use crate::Shape;
use crate::dxf::{Seg, apart, join, nurbs_at, sort_into_parts, turned};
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
/// What is taken for the inner radius of a sharp edge, in parts of the thickness: about what a
/// press brake makes; less where the sides are too short for that.
const SHARP: [f64; 3] = [1.0, 0.5, 0.2];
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
    /// Beside a flange the sheet goes on past its bend: it would tear there.
    Relief,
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
    /// The model has a sharp edge there; this is what is taken for it.
    #[serde(default)]
    pub sharp: bool,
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
    /// That radius is only taken for a sharp edge.
    #[serde(default)]
    sharp: bool,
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
    /// The model has a sharp edge there, the radius is only taken for it.
    pub sharp: bool,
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

/// Where two flat faces meet: in a sharp edge, or over a round face without a partner.
struct Corner {
    planes: [usize; 2],
    /// The edge of each of them there; of a sharp one twice the same.
    edges: [usize; 2],
    round: Option<usize>,
    /// Its radius, 0 if it is sharp.
    own: f64,
    normals: [V3; 2],
    way: V3,
    /// Where the two planes cut each other.
    at: V3,
    /// The place of that line seen along it.
    key: V3,
    span: (f64, f64),
}

/// One side of a corner of the sheet that was not drawn as a bend. It is laid flat as one: its
/// strip begins where the bend would.
struct Fold {
    planes: [usize; 2],
    edges: [usize; 2],
    face: Option<usize>,
    /// Outwards, seen from the material.
    out: bool,
    /// The axis of the bend, its inner radius, and whether that is only taken for it.
    origin: V3,
    axis: V3,
    inner: f64,
    sharp: bool,
    /// Half of what it is bent (radians).
    half: f64,
    /// From the axis to the middle of the bend, and to where it ends on each plane.
    middle: V3,
    ends: [V3; 2],
    /// How far from the edge of the plane the bend begins, negative beyond it, and how much of the
    /// way round the edge itself lies.
    from: f64,
    edge: f64,
    /// What the corner holds more than the bend (mm³).
    more: f64,
}

/// What of a flat piece belongs to a bend beside it: the ends of the line where that begins, and
/// the rim beyond it from there to the old edge, each as (along the edge, how far from it).
struct Taken {
    ends: [P; 2],
    rims: [Vec<P>; 2],
}

struct Sheet<'a> {
    body: &'a Body,
    mesh: &'a Solid<'a>,
    /// The faces at each edge.
    beside: Vec<Vec<usize>>,
    rounds: HashMap<usize, Round>,
    /// Counted on after the faces.
    folds: Vec<Fold>,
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
    /// The round faces that have a partner `thick` away, and the corners that have one. `sharp`: the
    /// inner radius to take for an edge.
    fn of(body: &'a Body, mesh: &'a Solid<'a>, thick: f64, sharp: f64) -> Option<Sheet<'a>> {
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
        let mut sheet = Sheet {
            body,
            mesh,
            beside,
            rounds,
            folds: vec![],
        };
        sheet.folds = sheet.find_folds(thick, sharp);
        Some(sheet)
    }

    fn corners(&self) -> Vec<Corner> {
        let flat = |f: usize| matches!(self.body.faces[f].surface, Surface::Plane { .. });
        let ends = |e: usize| {
            let e = &self.body.edges[e];
            let (a, z) = e.start.zip(e.end)?;
            let way = unit(sub(z, a))?;
            let straight = e.mid.is_none_or(|m| {
                let d = off_axis(m, a, way);
                dot(d, d).sqrt() < OFF
            });
            straight.then_some((a, z, way))
        };
        let corner = |planes: [usize; 2], edges: [usize; 2], round, own: f64, from: V3| {
            let normals = [self.out(planes[0], from)?, self.out(planes[1], from)?];
            let c = dot(normals[0], normals[1]);
            // From a slight angle up to nearly turned back.
            if !(-0.94..0.9995).contains(&c) {
                return None;
            }
            let (a, z, way) = ends(edges[0])?;
            // `from` lies on the edge, or on the axis of the round face.
            let at: V3 = std::array::from_fn(|i| {
                from[i] + (normals[0][i] + normals[1][i]) * own / (1.0 + c)
            });
            let (s, t) = (dot(a, way), dot(z, way));
            Some(Corner {
                planes,
                edges,
                round,
                own: own.abs(),
                normals,
                way,
                at,
                key: off_axis(at, [0.0; 3], way),
                span: (s.min(t), s.max(t)),
            })
        };
        let sharp = (0..self.beside.len()).filter_map(|e| match self.beside[e][..] {
            [p, q] if p != q && flat(p) && flat(q) => corner([p, q], [e, e], None, 0.0, ends(e)?.0),
            _ => None,
        });
        let round = (0..self.body.faces.len()).filter_map(|f| {
            let Surface::Cylinder {
                origin,
                axis,
                radius,
            } = self.body.faces[f].surface
            else {
                return None;
            };
            let axis = unit(axis).filter(|_| !self.rounds.contains_key(&f))?;
            let turned = if self.mesh.round_out(f, origin, axis)? {
                1.0
            } else {
                -1.0
            };
            // The flat faces it goes over into along its axis: two, each once.
            let beside: Vec<(usize, usize)> = (self.body.faces[f].border.iter().flatten())
                .filter_map(|e| {
                    let (a, _, way) = ends(*e)?;
                    let g = *self.beside[*e].iter().find(|g| **g != f && flat(**g))?;
                    let n = unit(off_axis(a, origin, axis))?.map(|c| c * turned);
                    let smooth = dot(self.out(g, a)?, n) > SMOOTH;
                    (smooth && dot(way, axis).abs() > SMOOTH).then_some((g, *e))
                })
                .collect();
            match beside[..] {
                [(p, d), (q, e)] if p != q => {
                    corner([p, q], [d, e], Some(f), radius * turned, origin)
                }
                _ => None,
            }
        });
        sharp.chain(round).collect()
    }

    /// Whether the corner is one outwards: the material lies within it.
    fn turned_out(&self, c: &Corner) -> Option<bool> {
        if let Some(f) = c.round {
            let Surface::Cylinder { origin, axis, .. } = self.body.faces[f].surface else {
                return None;
            };
            return self.mesh.round_out(f, origin, unit(axis)?);
        }
        let e = &self.body.edges[c.edges[0]];
        let (a, z) = e.start.zip(e.end)?;
        let middle = std::array::from_fn(|i| (a[i] + z[i]) / 2.0);
        let into = self.mesh.way_into(c.planes[0], middle)?;
        Some(dot(into, c.normals[1]) < 0.0)
    }

    /// The corners with another one `thick` below: both sides of a sheet that was not drawn bent.
    fn find_folds(&self, thick: f64, sharp: f64) -> Vec<Fold> {
        let mut all = self.corners();
        all.sort_by(|a, b| a.key[0].total_cmp(&b.key[0]));
        let mut out = vec![];
        for c in &all {
            let m: V3 = std::array::from_fn(|i| c.normals[0][i] + c.normals[1][i]);
            let cos = dot(c.normals[0], c.normals[1]);
            let below =
                |by: f64| -> V3 { std::array::from_fn(|i| c.at[i] - m[i] * by / (1.0 + cos)) };
            let there = off_axis(below(thick), [0.0; 3], c.way);
            let first = all.partition_point(|d| d.key[0] < there[0] - OFF);
            let overlap = |d: &Corner| {
                let span = if dot(c.way, d.way) > 0.0 {
                    d.span
                } else {
                    (-d.span.1, -d.span.0)
                };
                c.span.1.min(span.1) - c.span.0.max(span.0)
            };
            let faces = |i: usize, d: &Corner, k: usize| dot(c.normals[i], d.normals[k]) < -SMOOTH;
            let other = (all[first..].iter())
                .take_while(|d| d.key[0] < there[0] + OFF)
                .filter(|d| {
                    let off = sub(d.key, there);
                    dot(off, off).sqrt() < OFF
                        && dot(c.way, d.way).abs() > 1.0 - 1e-6
                        && ((faces(0, d, 0) && faces(1, d, 1))
                            || (faces(0, d, 1) && faces(1, d, 0)))
                        && overlap(d) > OFF
                })
                .max_by(|a, b| overlap(a).total_cmp(&overlap(b)));
            let Some(d) = other else { continue };
            let (Some(is_out), Some(other_out)) = (self.turned_out(c), self.turned_out(d)) else {
                continue;
            };
            if is_out == other_out {
                continue;
            }
            let (within, beyond) = if is_out { (d, c) } else { (c, d) };
            let edged = within.own < SAME;
            let inner = if edged { sharp } else { within.own };
            // Outwards the axis lies below, inwards above.
            let origin = below(if is_out { inner + thick } else { -inner });
            let half = cos.clamp(-1.0, 1.0).acos() / 2.0;
            let turned = if is_out { 1.0 } else { -1.0 };
            let radius = if is_out { inner + thick } else { inner };
            let square = |r: f64| r * r;
            out.push(Fold {
                planes: c.planes,
                edges: c.edges,
                face: c.round,
                out: is_out,
                origin,
                axis: c.way,
                inner,
                sharp: edged,
                half,
                middle: unit(m).unwrap_or(m).map(|x| x * turned),
                ends: c.normals.map(|n| n.map(|x| x * turned)),
                from: (radius - c.own) * half.tan(),
                edge: (c.own / radius).min(1.0),
                more: (c.span.1 - c.span.0)
                    * (half.tan() - half)
                    * (square(inner + thick) - square(beyond.own) - square(inner)
                        + square(within.own)),
            });
        }
        out
    }

    /// What the bend takes of a flat piece whose edge from `a` to `z` lies in the corner, `inward`
    /// from there; the rim of the piece ends where the bend begins.
    fn take(rim: &mut [Vec<Seg>], a: P, z: P, inward: P, from: f64) -> Result<Taken, Why> {
        let long = apart(a, z);
        let w = ((z.0 - a.0) / long, (z.1 - a.1) / long);
        let local = |p: P| {
            let d = (p.0 - a.0, p.1 - a.1);
            (d.0 * w.0 + d.1 * w.1, d.0 * inward.0 + d.1 * inward.1)
        };
        let mut taken = Taken {
            ends: [a, z],
            rims: [vec![(0.0, 0.0)], vec![(long, 0.0)]],
        };
        if from.abs() < 1e-6 {
            return Ok(taken);
        }
        for (which, corner) in [a, z].into_iter().enumerate() {
            let mut at = corner;
            let way = &mut taken.rims[which];
            loop {
                let next = (rim.iter().enumerate())
                    .filter(|(_, r)| !r.is_empty())
                    .flat_map(|(i, r)| {
                        [
                            (i, false, apart(at, r[0].a)),
                            (i, true, apart(at, r[r.len() - 1].z)),
                        ]
                    })
                    .min_by(|a, b| a.2.total_cmp(&b.2))
                    .filter(|n| n.2 < SAME);
                // None where two bends meet in a point: a closed corner.
                let (i, from_its_end, _) = next.ok_or(Why::Closed)?;
                let piece = &mut rim[i];
                if from_its_end {
                    *piece = turned(piece);
                }
                let s = piece[0];
                let (p, q) = (local(s.a), local(s.z));
                if at == corner && q.1 < p.1 - 0.2 * apart(p, q) {
                    return Err(Why::Relief);
                }
                if from < 0.0 || q.1 >= from {
                    let t = if s.b == 0.0 {
                        (from - p.1) / (q.1 - p.1)
                    } else {
                        // Along an arc: halved until it is found.
                        let (mut lo, mut hi) = (0.0, 1.0);
                        for _ in 0..50 {
                            let m = (lo + hi) / 2.0;
                            if local(on_seg(&s, m)).1 < from {
                                lo = m;
                            } else {
                                hi = m;
                            }
                        }
                        hi
                    };
                    let steep = (q.1 - p.1) > 0.2 * apart(p, q);
                    if (from < 0.0 && s.b != 0.0) || (s.b == 0.0 && !steep) {
                        return Err(Why::Uneven);
                    }
                    let cut = on_seg(&s, t);
                    if from > 0.0 {
                        way.extend(along_seg(&s, t).into_iter().map(local));
                    }
                    piece[0] = Seg {
                        a: cut,
                        z: s.z,
                        b: ((1.0 - t) * s.b.atan()).tan(),
                    };
                    if apart(cut, s.z) < 1e-9 {
                        piece.remove(0);
                    }
                    taken.ends[which] = cut;
                    break;
                }
                way.extend(along_seg(&s, 1.0).into_iter().map(local));
                piece.remove(0);
                at = s.z;
            }
        }
        Ok(taken)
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

    /// All faces and folds of the side `first` is on, each after one it hangs on.
    fn side(&self, first: usize) -> Vec<usize> {
        let mut found = vec![first];
        let mut open = VecDeque::from([first]);
        while let Some(f) = open.pop_front() {
            if let Some(fold) = f.checked_sub(self.body.faces.len()) {
                for g in self.folds[fold].planes {
                    if !found.contains(&g) {
                        found.push(g);
                        open.push_back(g);
                    }
                }
                continue;
            }
            for (i, fold) in self.folds.iter().enumerate() {
                let i = i + self.body.faces.len();
                if fold.planes.contains(&f) && !found.contains(&i) {
                    found.push(i);
                    open.push_back(i);
                }
            }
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
        let many = self.body.faces.len();
        let fold = |f: usize| f.checked_sub(many).map(|i| &self.folds[i]);
        for f in faces.iter().filter(|f| **f < many) {
            for e in self.body.faces[*f].border.iter().flatten() {
                seen.entry(*e).or_default().push(*f);
            }
        }
        // Each face as a map of its own.
        let mut maps = vec![];
        for (i, f) in faces.iter().enumerate() {
            if let Some(b) = fold(*f) {
                maps.push(Map::Round(RoundMap {
                    origin: b.origin,
                    axis: b.axis,
                    x: b.middle,
                    y: cross(b.axis, b.middle),
                    middle: 0.0,
                    along: (f64::INFINITY, f64::NEG_INFINITY),
                    round: (-b.half, b.half),
                    up: b.out == away,
                }));
                continue;
            }
            maps.push(match self.rounds.get(f) {
                None if i == 0 => Map::Flat(View { ..*view }),
                None => {
                    let n = self.out(*f, [0.0; 3]).ok_or(Why::Curved)?;
                    Map::Flat(View::facing(flip(n, away)).ok_or(Why::Curved)?)
                }
                Some(r) => Map::Round(self.round_map(*f, r, r.out == away)?),
            });
        }
        let mut out: Vec<Piece> = vec![];
        for (i, f) in faces.iter().enumerate() {
            let map = &maps[i];
            if fold(*f).is_some() {
                // Drawn once the flat pieces beside it are.
                out.push(Piece {
                    bend: None,
                    rim: vec![],
                    joints: vec![],
                });
                continue;
            }
            let folded = |e: usize| {
                (faces.iter().filter_map(|g| fold(*g)))
                    .any(|b| (0..2).any(|k| b.planes[k] == *f && b.edges[k] == e))
            };
            let mut piece = Piece {
                bend: None,
                rim: vec![],
                joints: vec![],
            };
            for e in self.body.faces[*f].border.iter().flatten() {
                let edge = &self.body.edges[*e];
                let there = &seen[e];
                if folded(*e) {
                    continue;
                }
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
            if let (Map::Round(m), Some(r)) = (map, self.rounds.get(f)) {
                let axis = number(axes, r.origin, r.axis);
                piece.bend = Some(Bend {
                    radius: (radii.iter())
                        .position(|k| (k - r.inner).abs() < OFF)
                        .ok_or(Why::Uneven)?,
                    sharp: false,
                    axis,
                    up: m.up,
                    along: m.along,
                    round: m.round,
                });
            }
            out.push(piece);
        }
        for (i, f) in faces.iter().enumerate() {
            let (Some(b), Map::Round(m)) = (fold(*f), &maps[i]) else {
                continue;
            };
            let mut along = (f64::INFINITY, f64::NEG_INFINITY);
            let mut tips: Vec<[P; 2]> = vec![];
            for k in 0..2 {
                let on = place[&b.planes[k]];
                let edge = &self.body.edges[b.edges[k]];
                let (a, z) = edge.start.zip(edge.end).ok_or(Why::Curved)?;
                // Both edges run the same way.
                let (a, z) = if dot(sub(z, a), b.axis) < 0.0 {
                    (z, a)
                } else {
                    (a, z)
                };
                let there = &maps[on];
                let into: V3 = {
                    let [n, o] = [b.ends[k], b.ends[1 - k]];
                    let c = dot(n, o);
                    std::array::from_fn(|x| n[x] * c - o[x])
                };
                let (p, q) = (there.at(a), there.at(z));
                let far = there.at(std::array::from_fn(|x| a[x] + into[x]));
                let long = apart(p, far);
                let inward = ((far.0 - p.0) / long, (far.1 - p.1) / long);
                let taken = Sheet::take(&mut out[on].rim, p, q, inward, b.from)?;
                let start = dot(sub(a, b.origin), b.axis);
                let end = m.at(std::array::from_fn(|x| b.origin[x] + b.ends[k][x])).1;
                // Towards the edge it goes on round the bend.
                let bent = |(s, d): P| {
                    let part = if b.from > 1e-6 { d / b.from } else { 1.0 };
                    (start + s, end * (b.edge + (1.0 - b.edge) * part.min(1.0)))
                };
                let reach = |c: P| {
                    let d = (c.0 - p.0, c.1 - p.1);
                    let l = apart(p, q);
                    start + (d.0 * (q.0 - p.0) + d.1 * (q.1 - p.1)) / l
                };
                let here = taken.ends.map(|c| (reach(c), end));
                for way in &taken.rims {
                    let way: Vec<P> = way.iter().map(|p| bent(*p)).collect();
                    for p in &way {
                        along = (along.0.min(p.0), along.1.max(p.0));
                    }
                    out[i].rim.push(lines(&way));
                }
                along = (along.0.min(here[0].0), along.1.max(here[1].0));
                tips.push(if b.from < 0.0 {
                    here
                } else {
                    [0, 1].map(|w| bent(taken.rims[w][0]))
                });
                out[i].joints.push((on, here, taken.ends));
                out[on].joints.push((i, taken.ends, here));
            }
            for w in 0..2 {
                out[i].rim.push(lines(&[tips[0][w], tips[1][w]]));
            }
            out[i].bend = Some(Bend {
                radius: (radii.iter())
                    .position(|k| (k - b.inner).abs() < OFF)
                    .ok_or(Why::Uneven)?,
                sharp: b.sharp,
                axis: number(axes, b.origin, b.axis),
                up: m.up,
                along,
                round: m.round,
            });
        }
        // Each is laid against one that lies already.
        for piece in &mut out {
            piece.joints.sort_by_key(|j| j.0);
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

/// Which of the axes this one is.
fn number(axes: &mut Vec<(V3, V3)>, origin: V3, axis: V3) -> usize {
    let same = |(o, a): &(V3, V3)| {
        let d = off_axis(*o, origin, axis);
        dot(*a, axis).abs() > 1.0 - 1e-6 && dot(d, d).sqrt() < OFF
    };
    axes.iter().position(same).unwrap_or_else(|| {
        axes.push((origin, axis));
        axes.len() - 1
    })
}

/// Straight pieces from point to point.
fn lines(way: &[P]) -> Vec<Seg> {
    (way.windows(2))
        .filter(|w| apart(w[0], w[1]) > 1e-9)
        .map(|w| Seg {
            a: w[0],
            z: w[1],
            b: 0.0,
        })
        .collect()
}

/// A part of the way along a line or an arc, as a point.
fn on_seg(s: &Seg, t: f64) -> P {
    let (dx, dy) = (s.z.0 - s.a.0, s.z.1 - s.a.1);
    if s.b == 0.0 {
        return (s.a.0 + dx * t, s.a.1 + dy * t);
    }
    // The chord of the first part, turned from the whole one.
    let half = 2.0 * s.b.atan();
    let long = (half * t).sin() / half.sin();
    let (sin, cos) = (half * (t - 1.0)).sin_cos();
    (
        s.a.0 + (dx * cos - dy * sin) * long,
        s.a.1 + (dx * sin + dy * cos) * long,
    )
}

/// Points along the first part of a piece, without its beginning.
fn along_seg(s: &Seg, t: f64) -> Vec<P> {
    let n = if s.b == 0.0 {
        1
    } else {
        ((s.b.abs().atan() * 4.0 * t / 0.05).ceil() as usize).max(1)
    };
    (1..=n)
        .map(|i| on_seg(s, t * i as f64 / n as f64))
        .collect()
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
        for sharp in SHARP {
            match from_face(body, mesh, first, sharp) {
                Ok(b) => return Ok(b),
                Err((w, folded)) => {
                    if why == Why::None {
                        why = w;
                    }
                    if !folded {
                        break;
                    }
                }
            }
        }
    }
    Err(why)
}

/// Without a flat form also whether there are sharp edges in it: another radius for them may do.
fn from_face(body: &Body, mesh: &Solid, first: usize, sharp: f64) -> Result<Bent, (Why, bool)> {
    let not = |w: Why| (w, false);
    let n = mesh.out(first).ok_or(not(Why::None))?;
    let thickness = (mesh.thickness(first, n))
        .filter(|t| *t < THICK)
        .map(thousandth)
        .ok_or(not(Why::None))?;
    let sheet = Sheet::of(body, mesh, thickness, sharp * thickness).ok_or(not(Why::None))?;
    let edged = sheet.folds.iter().any(|f| f.sharp);
    laid_from(&sheet, first, thickness).map_err(|w| (w, edged))
}

fn laid_from(sheet: &Sheet, first: usize, thickness: f64) -> Result<Bent, Why> {
    let (body, mesh) = (sheet.body, sheet.mesh);
    let many = body.faces.len();
    let front = sheet.side(first);
    // Of each bend of a side: outwards, its inner radius, and whether that is only taken for it.
    let bends = |side: &[usize]| -> Vec<(bool, f64, bool)> {
        (side.iter())
            .filter_map(|f| match f.checked_sub(many) {
                Some(i) => Some(&sheet.folds[i]).map(|b| (b.out, b.inner, b.sharp)),
                None => sheet.rounds.get(f).map(|r| (r.out, r.inner, false)),
            })
            .collect()
    };
    if bends(&front).is_empty() {
        return Err(Why::None);
    }
    let n = sheet.out(first, [0.0; 3]).ok_or(Why::None)?;
    let view = View::facing(n).ok_or(Why::None)?;
    let other = sheet.opposite(first, &view, thickness).ok_or(Why::Uneven)?;
    let back = sheet.side(other);
    // Seen from the side most of it is bent towards.
    let up = |side: &[usize]| bends(side).iter().filter(|b| !b.0).count();
    let (front, back) = if up(&back) > up(&front) {
        (back, front)
    } else {
        (front, back)
    };
    let n = sheet.out(front[0], [0.0; 3]).ok_or(Why::None)?;
    let view = View::facing(n).ok_or(Why::None)?;
    let mut known: Vec<(f64, bool)> = vec![];
    for (_, r, sharp) in bends(&front) {
        match known.iter_mut().find(|k| (k.0 - r).abs() < OFF) {
            Some(k) => k.1 |= sharp,
            None => known.push((r, sharp)),
        }
    }
    known.sort_by(|a, b| a.0.total_cmp(&b.0));
    let radii: Vec<f64> = known.iter().map(|k| k.0).collect();
    let mut axes = vec![];
    let bent = Bent {
        thickness,
        sides: [
            sheet.pieces(&front, &view, false, &radii, &mut axes)?,
            sheet.pieces(&back, &view, true, &radii, &mut axes)?,
        ],
        radii: (known.iter())
            .map(|(r, sharp)| Radius {
                r: thousandth(*r),
                k: k_factor(*r, thickness),
                sharp: *sharp,
            })
            .collect(),
    };
    // With the fibre in the middle the flat form holds what the model does.
    let half = vec![0.5; radii.len()];
    let area =
        |s: &Shape| s.outer.area().abs() - s.holes.iter().map(|h| h.area().abs()).sum::<f64>();
    let [a, b] = [bent.side(0, &half)?.0, bent.side(1, &half)?.0];
    // Where the rim is rounded or slanted the two sides differ, and the model lies between them.
    let (lo, hi) = (area(&a).min(area(&b)), area(&a).max(area(&b)));
    let more: f64 = (front.iter().chain(&back))
        .filter_map(|f| f.checked_sub(many))
        .map(|i| sheet.folds[i].more)
        .sum::<f64>()
        / 2.0;
    let whole = (mesh.volume() - more) / thickness;
    let off = (whole - whole.clamp(lo, hi)).abs() / whole;
    let flat = bent.flat(&half, Mark::None)?;
    // Faces that touch neither side: pockets have some, and what was left out.
    let beyond = || {
        let on: Vec<usize> = (front.iter().chain(&back))
            .filter_map(|f| match f.checked_sub(many) {
                Some(i) => sheet.folds[i].face,
                None => Some(*f),
            })
            .collect();
        (0..many).any(|f| {
            !on.contains(&f)
                && !(body.faces[f].border.iter().flatten())
                    .flat_map(|e| &sheet.beside[*e])
                    .any(|g| on.contains(g))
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
    sharp: bool,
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
                    .collect::<Vec<Seg>>()
            })
            .filter(|r| !r.is_empty())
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
                    sharp: b.sharp,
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
            sharp: s.sharp,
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
