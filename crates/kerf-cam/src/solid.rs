//! The parts of an Onshape Part Studio and what can be cut of each, from Onshape's "body details"
//! (faces, edges, curves) and the triangles of its bodies.
//!
//! A part is flat when its two outermost faces are parallel and show the same outline. What is cut
//! are the edges of those faces; a pocket that does not go through is not, and of a countersink only
//! the hole. A bent sheet has a flat pattern of its own, asked for beside it. Of any other part a flat
//! face can be cut, or the outline it has from above, from the front or from the side.
//!
//! Onshape says of every edge where it starts, ends and has its middle, and how long it is. Each
//! curve built here is held against that. Where one does not match, the triangles take its place:
//! coarser, but never of a wrong shape.

use crate::Shape;
use crate::dxf::{ImportedPart, Seg, apart, join, nurbs, sort_into_parts};
use crate::geom::{Contour, Vertex, point_on, segment_nearest};
use crate::mesh::{Mesh, Triangles};
use crate::svg::bulge;
use kerf_i18n::pick;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, HashMap, HashSet};

pub(crate) type P = (f64, f64);
pub(crate) type V3 = [f64; 3];

/// Points nearer than this are one (mm).
const SAME: f64 = 0.01;
/// How far a curve may be from the points Onshape gives of it (mm).
const OFF: f64 = 0.03;
/// Largest deviation of line segments from an ellipse or spline (mm).
const CHORD: f64 = 0.02;
/// A face narrower than this is not offered (mm).
const NARROW: f64 = 5.0;
/// That many faces of a part, the largest first.
const FACES: usize = 40;
/// A part whose largest flat face shows less of it than this is cut by its outline instead.
const LARGE: f64 = 0.25;
/// Thicker is no sheet: far beyond what the torch cuts (mm).
const THICK: f64 = 40.0;

/// The answers of Onshape about one Part Studio, as they came.
#[derive(Debug, Deserialize)]
pub struct Studio {
    /// The list of parts, flat patterns included.
    pub parts: Value,
    /// "Body details" of all parts.
    pub bodies: Value,
    /// The same of the flat patterns, if there are any.
    #[serde(default)]
    pub flat: Value,
    /// "Tessellated faces" of all parts, if they came.
    #[serde(default)]
    pub mesh: Value,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    Flat,
    /// A bent sheet with its flat pattern.
    Bent,
    /// Anything else: the operator says what of it is cut.
    Solid,
}

/// What has to be known about a part.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Note {
    /// It has pockets, which are not cut.
    Pockets,
    /// Its rim is slanted or rounded; the cut is straight.
    Slanted,
    /// A curve of it could not be read, so it comes from the triangles.
    Unread,
    /// A bent sheet whose flat pattern did not come.
    NoPattern,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Side {
    Top,
    Bottom,
    Front,
    Back,
    Left,
    Right,
    Slanted,
}

/// One thing that can be cut of a part.
#[derive(Debug, Clone, Serialize)]
pub struct Cut {
    /// `flat`, `face:` with Onshape's id, or `view:` with `top`, `front` or `side`.
    pub key: String,
    /// Where a face looks, or where an outline is seen from.
    pub side: Option<Side>,
    pub shape: Shape,
    /// Of the sheet it is for (mm), if the part says so.
    pub thickness: Option<f64>,
    /// Of an outline: how deep the whole part is behind it (mm).
    pub depth: Option<f64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct StudioPart {
    /// Onshape's id of the part, the same as long as the part is.
    pub id: String,
    pub name: String,
    pub kind: Kind,
    /// Faces first, the largest at the top, then outlines.
    pub cuts: Vec<Cut>,
    /// The key of the one to begin with.
    pub proposed: Option<String>,
    pub notes: Vec<Note>,
    pub mesh: Option<Triangles>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Why {
    /// Not two equal parallel faces.
    NotFlat,
    /// A curve Kerf does not know or that did not match.
    Unreadable,
}

pub(crate) fn sub(a: V3, b: V3) -> V3 {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
pub(crate) fn dot(a: V3, b: V3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
pub(crate) fn cross(a: V3, b: V3) -> V3 {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}
pub(crate) fn unit(a: V3) -> Option<V3> {
    let l = dot(a, a).sqrt();
    (l > 1e-12).then(|| a.map(|c| c / l))
}

pub(crate) fn number(v: &Value) -> Option<f64> {
    v.as_f64().filter(|c| c.is_finite())
}
/// Three numbers by name or in a row; a flat point has two.
pub(crate) fn vector(v: &Value) -> Option<V3> {
    if let Some(a) = v.as_array() {
        let z = a.get(2).map_or(Some(0.0), number)?;
        return Some([number(a.first()?)?, number(a.get(1)?)?, z]);
    }
    Some([number(&v["x"])?, number(&v["y"])?, number(&v["z"])?])
}
/// A point: Onshape counts in metres.
pub(crate) fn point(v: &Value) -> Option<V3> {
    vector(v).map(|p| p.map(|c| c * 1000.0))
}
fn length(v: &Value) -> Option<f64> {
    v.as_f64()
        .filter(|l| l.is_finite() && *l >= 0.0)
        .map(|l| l * 1000.0)
}
pub(crate) fn is(v: &Value, name: &str) -> bool {
    v.as_str().is_some_and(|s| s.eq_ignore_ascii_case(name))
}
pub(crate) fn list(v: &Value) -> &[Value] {
    v.as_array().map_or(&[], Vec::as_slice)
}

/// The view a face is drawn in: `n` towards the eye, `u` to the right, `v` up. As in Onshape's own
/// views from above, from the front and from the right.
pub(crate) struct View {
    pub(crate) n: V3,
    u: V3,
    v: V3,
}

impl View {
    fn onto(n: V3) -> Option<View> {
        let away = if n[2].abs() > 1e-6 {
            n[2] < 0.0
        } else if n[1].abs() > 1e-6 {
            n[1] > 0.0
        } else {
            n[0] < 0.0
        };
        View::facing(if away { n.map(|c| -c) } else { n })
    }
    /// With `n` towards the eye, whichever way that is.
    pub(crate) fn facing(n: V3) -> Option<View> {
        let n = unit(n)?;
        let u = if n[2].abs() > 1.0 - 1e-9 {
            [1.0, 0.0, 0.0]
        } else {
            unit(cross([0.0, 0.0, 1.0], n))?
        };
        Some(View {
            n,
            u,
            v: cross(n, u),
        })
    }
    pub(crate) fn at(&self, p: V3) -> P {
        (dot(p, self.u), dot(p, self.v))
    }
    pub(crate) fn height(&self, p: V3) -> f64 {
        dot(p, self.n)
    }
}

pub(crate) struct Edge<'a> {
    curve: &'a Value,
    start: Option<V3>,
    end: Option<V3>,
    mid: Option<V3>,
    quarter: Option<V3>,
    length: Option<f64>,
}

impl<'a> Edge<'a> {
    pub(crate) fn of(e: &'a Value) -> Self {
        let g = &e["geometry"];
        Edge {
            curve: &e["curve"],
            start: point(&g["startPoint"]),
            end: point(&g["endPoint"]),
            mid: point(&g["midPoint"]),
            quarter: point(&g["quarterPoint"]),
            length: length(&g["length"]),
        }
    }

    fn known(&self) -> impl Iterator<Item = V3> {
        [self.start, self.quarter, self.mid, self.end]
            .into_iter()
            .flatten()
    }

    /// How far the edge reaches along the direction of the view, both ways.
    fn heights(&self, view: &View) -> Option<(f64, f64)> {
        let mut out: Option<(f64, f64)> = None;
        for h in self.known().map(|p| view.height(p)) {
            out = Some(out.map_or((h, h), |(lo, hi)| (lo.min(h), hi.max(h))));
        }
        out
    }

    /// The circle it lies on, seen face on.
    fn round(&self, view: &View) -> Option<(P, f64)> {
        let c = self.curve;
        let face_on = dot(unit(vector(&c["normal"])?)?, view.n).abs() > 1.0 - 1e-9;
        (is(&c["type"], "CIRCLE") && face_on)
            .then(|| Some((view.at(point(&c["origin"])?), length(&c["radius"])?)))?
    }

    /// A whole circle seen face on: its middle and radius.
    fn full_circle(&self, view: &View) -> Option<(P, f64)> {
        let (a, z) = self.start.zip(self.end)?;
        self.round(view)
            .filter(|_| dot(sub(a, z), sub(a, z)) < 1e-12)
    }

    /// The edge as drawn in the view, checked against what is known of it.
    pub(crate) fn drawn(&self, view: &View) -> Option<Vec<Seg>> {
        let kind = &self.curve["type"];
        let ends = self
            .start
            .zip(self.end)
            .map(|(a, z)| (view.at(a), view.at(z)));
        let whole = ends.is_none_or(|(a, z)| apart(a, z) < 1e-6);
        let ways = if is(kind, "LINE") {
            let (a, z) = ends?;
            vec![vec![Seg { a, z, b: 0.0 }]]
        } else if is(kind, "CIRCLE") {
            vec![self.circle(view, ends.filter(|_| !whole))?]
        } else if is(kind, "ELLIPSE") {
            self.ellipse(view, ends.filter(|_| !whole))?
        } else if is(kind, "BCURVE") {
            self.spline(view, ends.filter(|_| !whole))?
        } else {
            return None;
        };
        ways.into_iter()
            .find(|w| self.fits(w, view, is(kind, "LINE")))
    }

    fn fits(&self, way: &[Seg], view: &View, line: bool) -> bool {
        let long: f64 = way.iter().map(seg_length).sum();
        let right_length = self
            .length
            .is_none_or(|l| (l - long).abs() < OFF + 0.002 * l);
        let on_it = |p: V3| {
            let p = view.at(p);
            way.iter()
                .any(|s| segment_nearest(vertex(s.a, s.b), vertex(s.z, 0.0), p).1 < OFF)
        };
        // Of a curve at least the middle or the length has to be known.
        (line || self.length.is_some() || self.mid.is_some())
            && right_length
            && self.known().all(on_it)
    }

    fn circle(&self, view: &View, ends: Option<(P, P)>) -> Option<Vec<Seg>> {
        let c = view.at(point(&self.curve["origin"])?);
        let r = length(&self.curve["radius"]).filter(|r| *r > 1e-6)?;
        let Some((a, z)) = ends else {
            let (l, m) = ((c.0 - r, c.1), (c.0 + r, c.1));
            return Some(vec![Seg { a: l, z: m, b: 1.0 }, Seg { a: m, z: l, b: 1.0 }]);
        };
        let mid = view.at(self.mid?);
        // Three points on the circle that is named: then the arc through them is the edge.
        let on = |p: P| (apart(p, c) - r).abs() < OFF;
        if ![a, mid, z].into_iter().all(on) {
            return None;
        }
        // In two halves, so none sweeps more than a half circle.
        let half = |a: P, z: P| {
            let (dx, dy) = (z.0 - a.0, z.1 - a.1);
            // The middle of a half: from the centre through the middle of its chord, on the side
            // the arc is; for a sweep of up to a half circle that is away from the centre.
            let m = (a.0 + dx / 2.0 - c.0, a.1 + dy / 2.0 - c.1);
            let l = m.0.hypot(m.1);
            (l > 1e-9).then_some((c.0 + m.0 / l * r, c.1 + m.1 / l * r))
        };
        match (half(a, mid), half(mid, z)) {
            (Some(p), Some(q)) => Some(vec![
                Seg {
                    a,
                    z: mid,
                    b: bulge(a, p, mid),
                },
                Seg {
                    a: mid,
                    z,
                    b: bulge(mid, q, z),
                },
            ]),
            _ => None,
        }
    }

    fn ellipse(&self, view: &View, ends: Option<(P, P)>) -> Option<Vec<Vec<Seg>>> {
        let c = view.at(point(&self.curve["origin"])?);
        let ra = length(&self.curve["majorRadius"]).filter(|r| *r > 1e-6)?;
        let rb = length(&self.curve["minorRadius"]).filter(|r| *r > 1e-6)?;
        let ax = unit(vector(&self.curve["majorAxis"])?)?;
        let ax = (dot(ax, view.u), dot(ax, view.v));
        let at = |t: f64| {
            let (x, y) = (ra * t.cos(), rb * t.sin());
            (c.0 + x * ax.0 - y * ax.1, c.1 + x * ax.1 + y * ax.0)
        };
        let turn = std::f64::consts::TAU;
        let angle = |p: P| {
            let (dx, dy) = (p.0 - c.0, p.1 - c.1);
            ((dy * ax.0 - dx * ax.1) / rb).atan2((dx * ax.0 + dy * ax.1) / ra)
        };
        let step = 2.0 * (1.0 - CHORD / ra.max(rb)).clamp(0.9, 1.0).acos();
        let way = |from: f64, sweep: f64| {
            let n = ((sweep.abs() / step.max(1e-3)).ceil() as usize).clamp(4, 4000);
            (0..=n)
                .map(|k| at(from + sweep * k as f64 / n as f64))
                .collect::<Vec<_>>()
        };
        Some(match ends {
            None => vec![chain(&way(0.0, turn))],
            Some((a, z)) => {
                let (s, e) = (angle(a), angle(z));
                let on = (e - s).rem_euclid(turn);
                [on, on - turn]
                    .iter()
                    .map(|sweep| chain(&pinned(way(s, *sweep), a, z)))
                    .collect()
            }
        })
    }

    /// The ways the edge can take along its spline: Onshape does not say whether weighted control
    /// points come multiplied with their weights, nor which part of a closed spline is meant.
    fn spline(&self, view: &View, ends: Option<(P, P)>) -> Option<Vec<Vec<Seg>>> {
        let c = self.curve;
        let p = usize::try_from(c["degree"].as_u64()?).ok()?;
        let numbers = |v: &Value| -> Option<Vec<f64>> {
            list(v)
                .iter()
                .map(|x| x.as_f64().filter(|x| x.is_finite()))
                .collect()
        };
        let (knots, flat) = (numbers(&c["knots"])?, numbers(&c["controlPoints"])?);
        let rational = c["isRational"].as_bool().unwrap_or(false);
        let size = if rational { 4 } else { 3 };
        let n = flat.len() / size;
        if !(1..=9).contains(&p)
            || flat.len() % size != 0
            || n <= p
            || knots.len() != n + p + 1
            || knots.windows(2).any(|k| k[1] < k[0])
        {
            return None;
        }
        let weights: Vec<f64> = if rational {
            flat.chunks(4).map(|c| c[3]).collect()
        } else {
            vec![]
        };
        if weights.iter().any(|w| *w <= 0.0) {
            return None;
        }
        let mut out = vec![];
        for times_weight in [false, true] {
            if times_weight && !rational {
                break;
            }
            let ctrl: Vec<P> = flat
                .chunks(size)
                .map(|c| {
                    let k = if times_weight { 1000.0 / c[3] } else { 1000.0 };
                    view.at([c[0] * k, c[1] * k, c[2] * k])
                })
                .collect();
            let pts = nurbs(p, &knots, &weights, &ctrl, CHORD);
            let Some((a, z)) = ends else {
                out.push(chain(&pts));
                continue;
            };
            let (Some(s), Some(e)) = (place(&pts, a), place(&pts, z)) else {
                continue;
            };
            let (lo, hi) = if s <= e { (s, e) } else { (e, s) };
            let inner = pts[lo.0 + 1..=hi.0].to_vec();
            let turn_if = |mut v: Vec<P>, back: bool| {
                if back {
                    v.reverse();
                }
                v
            };
            out.push(chain(&around(turn_if(inner, s > e), a, z)));
            // Over the seam of a closed spline.
            if apart(pts[0], pts[pts.len() - 1]) < SAME {
                let mut outer = pts[hi.0 + 1..].to_vec();
                outer.extend_from_slice(&pts[1..=lo.0]);
                out.push(chain(&around(turn_if(outer, s <= e), a, z)));
            }
        }
        Some(out)
    }
}

fn vertex(p: P, b: f64) -> Vertex {
    Vertex::new(p.0, p.1, b)
}

fn seg_length(s: &Seg) -> f64 {
    let c = apart(s.a, s.z);
    if s.b.abs() < 1e-9 {
        return c;
    }
    let half = 2.0 * s.b.abs().atan();
    c / (2.0 * half.sin()) * 2.0 * half
}

/// Lines from point to point.
fn chain(pts: &[P]) -> Vec<Seg> {
    pts.windows(2)
        .filter(|w| apart(w[0], w[1]) > 1e-9)
        .map(|w| Seg {
            a: w[0],
            z: w[1],
            b: 0.0,
        })
        .collect()
}

/// The first and last point exactly where the edge starts and ends.
fn pinned(mut pts: Vec<P>, a: P, z: P) -> Vec<P> {
    let n = pts.len();
    pts[0] = a;
    pts[n - 1] = z;
    pts
}

fn around(inner: Vec<P>, a: P, z: P) -> Vec<P> {
    let mut v = vec![a];
    v.extend(inner);
    v.push(z);
    v
}

/// Where on the line of points `p` lies: the segment and how far along it.
fn place(pts: &[P], p: P) -> Option<(usize, f64)> {
    let mut best: Option<(f64, usize, f64)> = None;
    for (i, w) in pts.windows(2).enumerate() {
        let d = (w[1].0 - w[0].0, w[1].1 - w[0].1);
        let l2 = d.0 * d.0 + d.1 * d.1;
        if l2 == 0.0 {
            continue;
        }
        let t = (((p.0 - w[0].0) * d.0 + (p.1 - w[0].1) * d.1) / l2).clamp(0.0, 1.0);
        let off = apart(p, (w[0].0 + d.0 * t, w[0].1 + d.1 * t));
        if best.is_none_or(|b| off < b.0) {
            best = Some((off, i, t));
        }
    }
    best.filter(|b| b.0 < OFF).map(|b| (b.1, b.2))
}

/// Planar faces that lie in one plane.
struct Level<'a> {
    height: f64,
    faces: Vec<&'a Value>,
}

impl Level<'_> {
    /// The edges round the faces; one between two of them is none (a bend line, a split face).
    fn border<'e>(&self, edges: &'e HashMap<&str, Edge<'e>>) -> Option<Vec<&'e Edge<'e>>> {
        let mut seen: BTreeMap<&str, usize> = BTreeMap::new();
        for f in &self.faces {
            for l in list(&f["loops"]) {
                for c in list(&l["coedges"]) {
                    *seen.entry(c["edgeId"].as_str()?).or_default() += 1;
                }
            }
        }
        seen.into_iter()
            .filter(|(_, n)| *n == 1)
            .map(|(id, _)| edges.get(id))
            .collect()
    }

    /// What the faces show in the view.
    fn regions(&self, edges: &HashMap<&str, Edge>, view: &View) -> Result<Vec<ImportedPart>, Why> {
        let border = self.border(edges).ok_or(Why::Unreadable)?;
        let pieces: Vec<Vec<Seg>> = border
            .iter()
            .map(|e| e.drawn(view).filter(|p| !p.is_empty()))
            .collect::<Option<_>>()
            .ok_or(Why::Unreadable)?;
        let (contours, open) = join(pieces, SAME);
        if !open.is_empty() || contours.is_empty() {
            return Err(Why::Unreadable);
        }
        Ok(sort_into_parts(contours))
    }

    /// An outermost face: its one outline with the holes, where they are in the view.
    fn outline(&self, edges: &HashMap<&str, Edge>, view: &View) -> Result<Shape, Why> {
        let mut parts = self.regions(edges, view)?;
        match (parts.pop(), parts.is_empty()) {
            (Some(p), true) => Ok(in_place(&p)),
            _ => Err(Why::NotFlat),
        }
    }
}

fn in_place(p: &ImportedPart) -> Shape {
    Shape {
        outer: p.shape.outer.transformed(0.0, p.x, p.y),
        holes: (p.shape.holes.iter())
            .map(|h| h.transformed(0.0, p.x, p.y))
            .collect(),
    }
}

/// Middle and size of an outline's box.
fn box_of(c: &Contour) -> (P, P) {
    let b = c.bbox();
    (
        ((b.min_x + b.max_x) / 2.0, (b.min_y + b.max_y) / 2.0),
        (b.width(), b.height()),
    )
}

fn same_outline(a: &Contour, b: &Contour) -> bool {
    let ((m, s), (n, t)) = (box_of(a), box_of(b));
    apart(m, n) < 2.0 * OFF
        && apart(s, t) < 2.0 * OFF
        && (a.area().abs() - b.area().abs()).abs() < OFF * (1.0 + a.length())
}

/// Points just inside a contour, one beside the middle of each segment.
fn just_inside(c: &Contour) -> Vec<P> {
    let n = c.verts.len();
    let side = if c.is_ccw() { 1.0 } else { -1.0 };
    (0..n)
        .filter_map(|i| {
            let (a, b) = (c.verts[i], c.verts[(i + 1) % n]);
            let (p, q) = (point_on(a, b, 0.49), point_on(a, b, 0.51));
            let l = apart(p, q);
            let m = point_on(a, b, 0.5);
            let step = 0.05 * side / l;
            (l > 1e-9).then_some((m.0 - (q.1 - p.1) * step, m.1 + (q.0 - p.0) * step))
        })
        .collect()
}

/// What a body gives.
struct Flat {
    shape: Shape,
    thickness: Option<f64>,
    /// It has pockets, which are not cut.
    pockets: bool,
    /// Its rim is slanted or rounded; the cut is straight.
    slanted: bool,
}

fn edges_of(body: &Value) -> HashMap<&str, Edge<'_>> {
    (list(&body["edges"]).iter())
        .filter_map(|e| Some((e["id"].as_str()?, Edge::of(e))))
        .collect()
}

fn to_corner(s: &Shape) -> Shape {
    let b = s.outer.bbox();
    let move_it = |c: &Contour| c.with_ccw(true).transformed(0.0, -b.min_x, -b.min_y);
    Shape {
        outer: move_it(&s.outer),
        holes: s.holes.iter().map(move_it).collect(),
    }
}

fn flatten(body: &Value, mesh: Option<&Mesh>) -> Result<Flat, Why> {
    let edges = edges_of(body);
    let planes: Vec<(V3, V3, f64, &Value)> = list(&body["faces"])
        .iter()
        .filter(|f| is(&f["surface"]["type"], "PLANE"))
        .filter_map(|f| {
            let s = &f["surface"];
            Some((
                unit(vector(&s["normal"])?)?,
                point(&s["origin"])?,
                f["area"].as_f64().unwrap_or(0.0),
                f,
            ))
        })
        .collect();
    let parallel = |a: V3, b: V3| dot(a, b).abs() > 1.0 - 1e-9;
    // The direction with the most flat area is the one the part is cut in; of a cube from above.
    let area_along = |n: V3| -> f64 {
        (planes.iter())
            .filter(|q| parallel(n, q.0))
            .map(|q| q.2)
            .sum()
    };
    let most = planes.iter().map(|p| area_along(p.0)).fold(0.0, f64::max);
    let n = planes
        .iter()
        .map(|p| p.0)
        .filter(|n| area_along(*n) >= most * (1.0 - 1e-6))
        .max_by(|a, b| a[2].abs().total_cmp(&b[2].abs()))
        .ok_or(Why::NotFlat)?;
    let view = View::onto(n).ok_or(Why::NotFlat)?;
    let mut levels: Vec<Level> = vec![];
    for (normal, origin, _, face) in &planes {
        if !parallel(*normal, view.n) {
            continue;
        }
        let height = view.height(*origin);
        match levels.iter_mut().find(|l| (l.height - height).abs() < SAME) {
            Some(l) => l.faces.push(face),
            None => levels.push(Level {
                height,
                faces: vec![face],
            }),
        }
    }
    levels.sort_by(|a, b| a.height.total_cmp(&b.height));
    // Nothing reaches beyond the two outermost faces.
    let (mut lo, mut hi) = (f64::INFINITY, f64::NEG_INFINITY);
    for (a, b) in edges.values().filter_map(|e| e.heights(&view)) {
        (lo, hi) = (lo.min(a), hi.max(b));
    }
    let (Some(bottom), Some(top)) = (levels.first(), levels.last()) else {
        return Err(Why::NotFlat);
    };
    if lo < bottom.height - OFF || hi > top.height + OFF {
        return Err(Why::NotFlat);
    }
    let over = top.outline(&edges, &view)?;
    if levels.len() == 1 {
        // A mere surface.
        return Ok(Flat {
            shape: to_corner(&over),
            thickness: None,
            pockets: false,
            slanted: false,
        });
    }
    let under = bottom.outline(&edges, &view)?;
    let thickness = top.height - bottom.height;
    // The wider of the two is cut, and nothing may reach beyond it. With one rim slanted the
    // outlines differ by little; more than that is another shape.
    let slanted = !same_outline(&over.outer, &under.outer);
    let ((_, s), (_, t)) = (box_of(&over.outer), box_of(&under.outer));
    if slanted
        && ((s.0 - t.0).abs() > 2.0 * thickness + OFF || (s.1 - t.1).abs() > 2.0 * thickness + OFF)
    {
        return Err(Why::NotFlat);
    }
    // The floors between the two faces.
    let mut floors: Vec<Shape> = vec![];
    for l in &levels[1..levels.len() - 1] {
        floors.extend(l.regions(&edges, &view)?.iter().map(in_place));
    }
    let (outer, narrow) = if under.outer.area().abs() > over.outer.area().abs() {
        (under.outer, over.outer)
    } else {
        (over.outer, under.outer)
    };
    let limit = outer.bbox().grown(2.0 * OFF);
    // A rim with a step in it is no slant: a shaft, a lid with a rebate. Nor is a bar a sheet.
    let stepped = |f: &Shape| (just_inside(&f.outer).iter()).any(|p| !narrow.contains(p.0, p.1));
    if (slanted && floors.iter().any(stepped))
        || thickness > limit.width().max(limit.height()).min(THICK)
        || mesh.is_some_and(|m| m.hollow(&view))
    {
        return Err(Why::NotFlat);
    }
    if (edges.values()).any(|e| e.known().any(|p| !limit.holds(view.at(p)))) {
        return Err(Why::NotFlat);
    }
    // Round edges a hole narrows to on its way.
    let rounds: Vec<(P, f64)> = (edges.values())
        .filter_map(|e| e.full_circle(&view))
        .collect();
    let mut below = under.holes;
    let mut pockets = false;
    let mut holes = vec![];
    for h in over.holes {
        let m = box_of(&h).0;
        let Some(k) = (0..below.len()).find(|&k| apart(m, box_of(&below[k]).0) < 2.0 * OFF) else {
            pockets = true;
            continue;
        };
        let other = below.swap_remove(k);
        // Of a countersink the narrow end goes through.
        let mut through = if other.area().abs() < h.area().abs() {
            other
        } else {
            h
        };
        let covers = |f: &Shape, p: P| {
            f.outer.contains(p.0, p.1) && !f.holes.iter().any(|h| h.contains(p.0, p.1))
        };
        // Pockets from both sides at one place are no hole.
        if (just_inside(&through).iter()).any(|p| floors.iter().any(|f| covers(f, *p))) {
            pockets = true;
            continue;
        }
        if let Some(d) = through.circle_diameter() {
            let narrow = (rounds.iter())
                .filter(|(c, _)| apart(*c, m) < 2.0 * OFF)
                .map(|(_, r)| *r)
                .fold(d / 2.0, f64::min);
            if narrow < d / 2.0 - OFF {
                through = Contour::circle(m.0, m.1, narrow);
            }
        }
        holes.push(through);
    }
    Ok(Flat {
        shape: to_corner(&Shape { outer, holes }),
        thickness: Some(thickness),
        pockets: pockets || !below.is_empty(),
        slanted,
    })
}

fn thousandth(t: f64) -> f64 {
    (t * 1000.0).round() / 1000.0
}

fn side_of(n: V3) -> Side {
    let k = (0..3).max_by(|&a, &b| n[a].abs().total_cmp(&n[b].abs()));
    match k {
        Some(k) if n[k].abs() > 0.9999 => match (k, n[k] > 0.0) {
            (0, true) => Side::Right,
            (0, false) => Side::Left,
            (1, true) => Side::Back,
            (1, false) => Side::Front,
            (_, true) => Side::Top,
            (_, false) => Side::Bottom,
        },
        _ => Side::Slanted,
    }
}

/// The flat faces of a body that are large enough to cut, each seen from outside.
fn faces(body: &Value, mesh: Option<&Mesh>) -> Vec<Cut> {
    let edges = edges_of(body);
    let mut out: Vec<(f64, Cut)> = vec![];
    let mut planes: Vec<&Value> = (list(&body["faces"]).iter())
        .filter(|f| is(&f["surface"]["type"], "PLANE"))
        .collect();
    let area = |f: &Value| number(&f["area"]).unwrap_or(0.0);
    planes.sort_by(|a, b| area(b).total_cmp(&area(a)));
    for f in planes.into_iter().take(FACES) {
        let Some(id) = f["id"].as_str() else { continue };
        let at = mesh.and_then(|m| Some((m, m.face(id)?)));
        let said = vector(&f["surface"]["normal"]).and_then(unit).map(|n| {
            if f["orientation"] == false {
                n.map(|c| -c)
            } else {
                n
            }
        });
        // The triangles say for sure which side is out; the surface says exactly how it lies.
        let out_side = at.and_then(|(m, k)| m.out(k));
        let n = match (said, out_side) {
            (Some(n), Some(o)) if dot(n, o) < 0.0 => n.map(|c| -c),
            (Some(n), _) => n,
            (None, Some(o)) => o,
            (None, None) => continue,
        };
        let Some(view) = View::facing(n) else {
            continue;
        };
        let level = Level {
            height: 0.0,
            faces: vec![f],
        };
        let shape = level.outline(&edges, &view).ok().or_else(|| {
            let (m, k) = at?;
            m.outline(&view, Some(k), &rounds(&edges, &view))
        });
        let Some(shape) = shape.map(|s| to_corner(&s)) else {
            continue;
        };
        let b = shape.outer.bbox();
        if b.width().min(b.height()) < NARROW {
            continue;
        }
        out.push((
            shape.outer.area().abs(),
            Cut {
                key: format!("face:{id}"),
                side: Some(side_of(view.n)),
                shape,
                thickness: at.and_then(|(m, k)| m.thickness(k, view.n)).map(thousandth),
                depth: None,
            },
        ));
    }
    // Of two alike the one that lies on top.
    let rank = |c: &Cut| u8::from(c.side != Some(Side::Top));
    out.sort_by(|a, b| {
        let same = (a.0 - b.0).abs() < 1e-6 * a.0;
        if same {
            rank(&a.1).cmp(&rank(&b.1))
        } else {
            b.0.total_cmp(&a.0)
        }
    });
    out.into_iter().map(|o| o.1).collect()
}

fn rounds(edges: &HashMap<&str, Edge>, view: &View) -> Vec<(P, f64)> {
    let mut out: Vec<(P, f64)> = vec![];
    for (c, r) in edges.values().filter_map(|e| e.round(view)) {
        if !(out.iter()).any(|(d, s)| apart(c, *d) < 1e-4 && (r - s).abs() < 1e-4) {
            out.push((c, r));
        }
    }
    out
}

/// The outline of the whole body from three sides.
fn views(body: &Value, mesh: &Mesh) -> Vec<Cut> {
    let edges = edges_of(body);
    let from = [
        ("top", Side::Top, [0.0, 0.0, 1.0]),
        ("front", Side::Front, [0.0, -1.0, 0.0]),
        ("side", Side::Right, [1.0, 0.0, 0.0]),
    ];
    (from.into_iter())
        .filter_map(|(key, side, n)| {
            let view = View::facing(n)?;
            Some(Cut {
                key: format!("view:{key}"),
                side: Some(side),
                shape: to_corner(&mesh.outline(&view, None, &rounds(&edges, &view))?),
                thickness: None,
                depth: Some(thousandth(mesh.depth(&view))),
            })
        })
        .collect()
}

fn area(c: &Cut) -> f64 {
    c.shape.outer.area().abs()
}

/// The largest face, or the largest outline if no face shows much of the part.
fn proposal(faces: &[Cut], views: &[Cut]) -> Option<String> {
    let view = views.iter().max_by(|a, b| area(a).total_cmp(&area(b)));
    match (faces.first(), view) {
        (Some(f), Some(v)) if area(f) < LARGE * area(v) => Some(v),
        (Some(f), _) => Some(f),
        (None, v) => v,
    }
    .map(|c| c.key.clone())
}

/// The parts of a Part Studio in the order Onshape lists them.
pub fn import(studio: &Studio) -> Vec<StudioPart> {
    let of_part: HashMap<&str, &Value> = list(&studio.parts)
        .iter()
        .filter_map(|p| Some((p["partId"].as_str()?, p)))
        .collect();
    let name_of = |id: &str, body: &Value| {
        of_part
            .get(id)
            .and_then(|p| p["name"].as_str())
            .or(body["properties"]["name"].as_str())
            .filter(|n| !n.trim().is_empty())
            .unwrap_or(pick("Teil", "Part"))
            .trim()
            .to_owned()
    };
    let patterns: HashMap<&str, &Value> = list(&studio.flat["bodies"])
        .iter()
        .chain(list(&studio.bodies["bodies"]))
        .filter_map(|b| {
            let p = of_part.get(b["id"].as_str()?)?;
            if p["isFlattenedBody"] != true {
                return None;
            }
            Some((p["unflattenedPartId"].as_str()?, b))
        })
        .collect();
    let sheets: HashSet<&str> = (of_part.values())
        .filter(|p| p["isFlattenedBody"] == true)
        .filter_map(|p| p["unflattenedPartId"].as_str())
        .collect();
    // The list alone, or with the parts beside it.
    let bodies = match &studio.mesh {
        Value::Array(a) => a.as_slice(),
        m => list(&m["bodies"]),
    };
    let shared = list(&studio.mesh["facetPoints"]);
    let meshes: HashMap<&str, &Value> = (bodies.iter())
        .filter_map(|b| Some((b["id"].as_str()?, b)))
        .collect();
    let mut parts = vec![];
    for body in list(&studio.bodies["bodies"]) {
        let Some(id) = body["id"].as_str() else {
            continue;
        };
        if !is(&body["type"], "SOLID")
            || of_part
                .get(id)
                .is_some_and(|p| p["isFlattenedBody"] == true)
        {
            continue;
        }
        let mesh = meshes.get(id).and_then(|b| Mesh::of(b, shared));
        let pattern = patterns.get(id);
        let lacks = pattern.is_none() && sheets.contains(id);
        let mut notes = vec![];
        let flat = match pattern {
            Some(b) => flatten(b, None),
            None if lacks => Err(Why::NotFlat),
            None => flatten(body, mesh.as_ref()),
        };
        let (kind, cuts, proposed) = match flat {
            Ok(f) => {
                if f.pockets {
                    notes.push(Note::Pockets);
                }
                if f.slanted {
                    notes.push(Note::Slanted);
                }
                let cut = Cut {
                    key: "flat".into(),
                    side: None,
                    shape: f.shape,
                    thickness: f.thickness.map(thousandth),
                    depth: None,
                };
                let kind = if pattern.is_some() {
                    Kind::Bent
                } else {
                    Kind::Flat
                };
                (kind, vec![cut], Some("flat".into()))
            }
            Err(why) => {
                if lacks || (pattern.is_some() && why == Why::Unreadable) {
                    notes.push(Note::NoPattern);
                } else if why == Why::Unreadable {
                    notes.push(Note::Unread);
                }
                let mut cuts = faces(body, mesh.as_ref());
                let seen = mesh.as_ref().map(|m| views(body, m)).unwrap_or_default();
                let first = proposal(&cuts, &seen);
                cuts.extend(seen);
                (Kind::Solid, cuts, first)
            }
        };
        parts.push(StudioPart {
            id: id.to_owned(),
            name: name_of(id, body),
            kind,
            cuts,
            proposed,
            notes,
            mesh: mesh.map(|m| m.triangles()),
        });
    }
    parts
}
