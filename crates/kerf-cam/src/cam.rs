//! Toolpaths: kerf compensation, cut direction, lead-ins and -outs, small holes, cut order.
//!
//! Directions follow the usual plasma rule (good side on the right of the travel): outer
//! contours clockwise, holes counter-clockwise. The scrap is then always on the left, so lead-ins
//! and -outs curve to the left.

use crate::geom::{
    BBox, Contour, MIN_SEGMENT, QUARTER, Vertex, arc_center, end_tangent, point_on,
    segment_nearest, start_tangent,
};
use crate::table::CutParams;
use crate::{Placement, Shape};
use cavalier_contours::core::math::Vector2;
use cavalier_contours::polyline::{PlineSource, Polyline};
use serde::{Deserialize, Serialize};

/// Pierce points stay this far from the part edge (mm): the pierce crater is about 3 mm wide.
const PIERCE_CLEAR: f64 = 2.5;
/// A start split inside a segment keeps at least this much of it on both sides (mm).
const MIN_PIECE: f64 = 0.05;
/// The compensated path may lose detail up to this size (mm): tiny arcs from the kerf offset of
/// flattened curves, points on a straight line. FluidNC's arc tolerance on the machine is 0.002.
const SIMPLIFY: f64 = 0.002;
/// Arcs of a larger radius (mm) are cut as lines: FluidNC's 32-bit floats keep too few digits
/// of their I/J for its own arc check.
const MAX_ARC_RADIUS: f64 = 1.0e4;
/// Lead-ins and -outs are checked at points this far apart (mm).
const LEAD_STEP: f64 = 0.2;
/// At most this many other start points are tried when the first one has no room for its leads.
const MAX_STARTS: usize = 64;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CamOptions {
    /// Radius of the lead-in arc (mm).
    pub lead_in: f64,
    /// Radius of the lead-out arc (mm); 0 = none.
    pub lead_out: f64,
    /// Holes below `hole_factor` × thickness count as small: slower, THC off, pierced in the middle.
    pub hole_factor: f64,
    /// Feed for small holes in percent of the cut feed.
    pub hole_feed_pct: f64,
    /// Small holes: cut this far past the start again (mm).
    pub overburn: f64,
    /// Switch travel of the floating head: work Z at the trigger (mm, from the probe test).
    pub probe_offset: f64,
    /// Rapid height between contours (work Z, mm).
    pub safe_z: f64,
    /// Feed from pierce to cut height (mm/min).
    pub plunge_feed: f64,
    pub probe_feed: f64,
}

impl Default for CamOptions {
    fn default() -> Self {
        Self {
            lead_in: 4.0,
            lead_out: 2.0,
            hole_factor: 2.5,
            hole_feed_pct: 60.0,
            overburn: 1.5,
            probe_offset: 1.5,
            safe_z: 15.0,
            plunge_feed: 500.0,
            probe_feed: 1000.0,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PathKind {
    Outer,
    Hole,
    /// Small hole: reduced feed, THC off, lead-in from the middle, overburn.
    SmallHole,
}

/// One pierce and everything cut from it.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Toolpath {
    /// Index into the job's parts.
    pub part: usize,
    pub kind: PathKind,
    /// Pierce point; the lead-in starts here.
    pub pierce: (f64, f64),
    /// Lead-in from the pierce point (each vertex's bulge describes the segment that follows).
    pub lead_in: Vec<Vertex>,
    /// The compensated contour, starting where the lead-in ends, in cut direction.
    pub path: Contour,
    /// After the contour has closed: overburn and lead-out, starting at the contour start.
    pub lead_out: Vec<Vertex>,
    pub feed: f64,
    /// THC enabled on the contour (M62 after the lead-in).
    pub thc: bool,
}

impl Toolpath {
    /// Cut length including lead-in and -out (mm).
    pub fn length(&self) -> f64 {
        let mut len = self.path.length() + open_length(&self.lead_in, self.path.verts[0]);
        if let Some((end, rest)) = self.lead_out.split_last() {
            len += open_length(rest, *end);
        }
        len
    }

    /// Where the torch stands when this path ends.
    pub fn end(&self) -> (f64, f64) {
        self.lead_out
            .last()
            .map_or((self.path.verts[0].x, self.path.verts[0].y), |v| (v.x, v.y))
    }
}

/// Length of an open path given as vertices plus a final end point.
fn open_length(verts: &[Vertex], end: Vertex) -> f64 {
    let mut len = 0.0;
    for (i, a) in verts.iter().enumerate() {
        let b = verts.get(i + 1).copied().unwrap_or(end);
        len += segment_length(*a, b);
    }
    len
}

pub fn segment_length(a: Vertex, b: Vertex) -> f64 {
    let chord = (b.x - a.x).hypot(b.y - a.y);
    if a.b == 0.0 || chord == 0.0 {
        return chord;
    }
    let (_, r) = arc_center(a, b);
    r * (4.0 * a.b.atan()).abs()
}

/// Result of planning.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Plan {
    pub toolpaths: Vec<Toolpath>,
    /// Things the operator must know (e.g. a hole too small for the kerf).
    pub warnings: Vec<String>,
    /// Name of each part, by [`Toolpath::part`] ("Teil 3" when it has none).
    #[serde(default)]
    pub parts: Vec<String>,
}

/// Places a shape: rotation around its bounding-box origin, then the move.
pub fn placed(shape: &Shape, p: &Placement) -> Shape {
    // Rotate, then move so the rotated bounding box starts at (x, y).
    let outer = shape.outer.split_wide_arcs().transformed(p.rot, 0.0, 0.0);
    let b = outer.bbox();
    let (dx, dy) = (p.x - b.min_x, p.y - b.min_y);
    Shape {
        outer: outer.transformed(0.0, dx, dy),
        holes: shape
            .holes
            .iter()
            .map(|h| h.split_wide_arcs().transformed(p.rot, dx, dy))
            .collect(),
    }
}

/// A part's compensated paths: holes (with their index in the drawing) and the outline.
type PartPaths = (Vec<(usize, Contour)>, Option<Contour>);

pub fn plan(parts: &[Placement], cut: &CutParams, o: &CamOptions) -> Plan {
    let mut warnings = Vec::new();
    let names: Vec<String> = parts
        .iter()
        .enumerate()
        .map(|(i, p)| {
            if p.name.trim().is_empty() {
                format!("Teil {}", i + 1)
            } else {
                p.name.clone()
            }
        })
        .collect();
    let shapes: Vec<Shape> = parts.iter().map(|p| placed(&p.shape, p)).collect();
    // A part in another part's hole (cut from its slug) must be done before that hole drops. The
    // smallest hole around it decides: with parts nested three deep the middle one waits for the
    // inner one and the outer one for the middle one.
    let parent: Vec<Option<usize>> = (0..shapes.len())
        .map(|i| {
            let v = shapes[i].outer.verts.first()?;
            (0..shapes.len())
                .filter(|&j| j != i)
                .flat_map(|j| shapes[j].holes.iter().map(move |h| (j, h)))
                .filter(|(_, h)| h.contains(v.x, v.y))
                .min_by(|a, b| a.1.area().abs().total_cmp(&b.1.area().abs()))
                .map(|(j, _)| j)
        })
        .collect();
    // Compensated paths of every part first: the leads of one part are checked against the
    // paths of its neighbours.
    let mut paths: Vec<PartPaths> = Vec::new();
    for (i, s) in shapes.iter().enumerate() {
        let name = &names[i];
        let mut holes = Vec::new();
        for (k, h) in s.holes.iter().enumerate() {
            let size = hole_size(h);
            if size < cut.thickness && size > cut.kerf {
                warnings.push(format!(
                    "{name}: Loch {} ist kleiner als die Blechdicke und wird unsauber, besser bohren",
                    k + 1
                ));
            }
            match shrunk_hole(h, cut) {
                Some(c) => holes.push((k, c)),
                None => warnings.push(format!(
                    "{name}: Loch {} ist kleiner als die Fuge und wird nicht geschnitten",
                    k + 1
                )),
            }
        }
        let outer = outline(&s.outer, cut);
        if outer.is_none() {
            warnings.push(format!("{name}: Außenkontur nicht berechenbar"));
        }
        paths.push((holes, outer));
    }
    let obstacles: Vec<Option<Obstacle>> = paths
        .iter()
        .map(|(holes, outer)| outer.as_ref().map(|c| Obstacle::new(c, holes)))
        .collect();
    // A lead reaches at most a half circle of the larger lead radius away from its path.
    let reach = 2.0 * o.lead_in.max(o.lead_out) + cut.kerf;
    let neighbours = |i: usize| -> Others<'_> {
        let near = obstacles[i]
            .as_ref()
            .map(|me| {
                let zone = me.boxes[0].grown(reach);
                obstacles
                    .iter()
                    .enumerate()
                    .filter(|(j, _)| *j != i)
                    .filter_map(|(_, ob)| ob.as_ref())
                    .filter(|ob| ob.boxes[0].overlaps(&zone))
                    .collect()
            })
            .unwrap_or_default();
        Others {
            near,
            gap: cut.kerf / 2.0,
        }
    };
    // Per part: holes and the compensated outline (clockwise), start point still open.
    let mut prepared: Vec<(usize, Vec<Toolpath>, Contour)> = Vec::new();
    let mut others: Vec<Others> = (0..shapes.len()).map(|_| Others::default()).collect();
    for (i, (holes, outer)) in paths.into_iter().enumerate() {
        let Some(c) = outer else { continue };
        let near = neighbours(i);
        let mut tps = Vec::new();
        for (k, h) in holes {
            let (tp, clear) = hole_path(i, hole_size(&shapes[i].holes[k]), h, cut, o, &near);
            if !clear {
                warnings.push(format!(
                    "{}: Anschnitt von Loch {} berührt ein Nachbarteil, Teile weiter auseinanderlegen",
                    names[i],
                    k + 1
                ));
            }
            tps.push(tp);
        }
        others[i] = near;
        prepared.push((i, tps, c));
    }

    // Part order: nearest next, from the machine zero, but avoid rapids over parts already cut
    // (a part tipped up by the cut can catch the torch). The part just cut is left out of that
    // test: its outline starts on the side facing the next part.
    let mut order = Vec::new();
    let mut done: Vec<BBox> = Vec::new();
    let mut at = (0.0, 0.0);
    while !prepared.is_empty() {
        let cost = |(_, holes, c): &(usize, Vec<Toolpath>, Contour)| {
            let to = entry(holes, c, at);
            let over = done
                .iter()
                .rev()
                .skip(1)
                .filter(|b| crosses(at, to, b))
                .count();
            (to.0 - at.0).hypot(to.1 - at.1) + over as f64 * 1e6
        };
        let waits = |part: usize| prepared.iter().any(|q| parent[q.0] == Some(part));
        let k = (0..prepared.len())
            .filter(|&a| !waits(prepared[a].0))
            .min_by(|&a, &b| cost(&prepared[a]).total_cmp(&cost(&prepared[b])))
            .unwrap_or(0);
        let part = prepared.swap_remove(k);
        done.push(part.2.bbox());
        at = centre(&part.2);
        order.push(part);
    }

    // Inside a part all holes first (nearest first), the outline last, so the part does not drop
    // or move before its holes are cut. The outline starts at the point nearest the next part,
    // so the rapid away from it does not cross the part.
    let mut out = Vec::new();
    let mut at = (0.0, 0.0);
    let entries: Vec<(f64, f64)> = order
        .iter()
        .enumerate()
        .map(|(n, (_, holes, c))| {
            let from = if n == 0 {
                (0.0, 0.0)
            } else {
                centre(&order[n - 1].2)
            };
            entry(holes, c, from)
        })
        .collect();
    for (n, (i, mut holes, c)) in order.into_iter().enumerate() {
        while !holes.is_empty() {
            let k = nearest(&holes, at, |h| h.pierce);
            let h = holes.swap_remove(k);
            at = h.end();
            out.push(h);
        }
        // The last part has no next one: its outline starts at the box corner nearest to where
        // the torch is, which faces away from the part (the torch may still be in a hole).
        let towards = entries
            .get(n + 1)
            .copied()
            .unwrap_or_else(|| nearest_corner(&c.bbox(), at));
        let (tp, clear) = outer_path(i, &c, towards, cut, o, &others[i]);
        if !clear {
            warnings.push(format!(
                "{}: Anschnitt berührt ein Nachbarteil, Teile weiter auseinanderlegen",
                names[i]
            ));
        }
        at = tp.end();
        out.push(tp);
    }
    Plan {
        toolpaths: out,
        warnings,
        parts: names,
    }
}

fn nearest_corner(b: &BBox, p: (f64, f64)) -> (f64, f64) {
    let x = if p.0 - b.min_x < b.max_x - p.0 {
        b.min_x
    } else {
        b.max_x
    };
    let y = if p.1 - b.min_y < b.max_y - p.1 {
        b.min_y
    } else {
        b.max_y
    };
    (x, y)
}

/// Where the torch first goes on a part, coming from `from`: the nearest hole, else the
/// nearest outline vertex.
fn entry(holes: &[Toolpath], outline: &Contour, from: (f64, f64)) -> (f64, f64) {
    let d = |p: (f64, f64)| (p.0 - from.0).hypot(p.1 - from.1);
    let hole = holes
        .iter()
        .map(|h| h.pierce)
        .min_by(|a, b| d(*a).total_cmp(&d(*b)));
    hole.unwrap_or_else(|| {
        outline
            .verts
            .iter()
            .map(|v| (v.x, v.y))
            .min_by(|a, b| d(*a).total_cmp(&d(*b)))
            .unwrap_or(from)
    })
}

/// The straight move a→b passes through the box (shrunk by 1 mm, so grazing does not count).
fn crosses(a: (f64, f64), b: (f64, f64), bx: &BBox) -> bool {
    let (x0, y0, x1, y1) = (
        bx.min_x + 1.0,
        bx.min_y + 1.0,
        bx.max_x - 1.0,
        bx.max_y - 1.0,
    );
    if x0 >= x1 || y0 >= y1 {
        return false;
    }
    // Liang–Barsky clipping.
    let (dx, dy) = (b.0 - a.0, b.1 - a.1);
    let (mut t0, mut t1) = (0.0f64, 1.0f64);
    for (p, q) in [
        (-dx, a.0 - x0),
        (dx, x1 - a.0),
        (-dy, a.1 - y0),
        (dy, y1 - a.1),
    ] {
        if p == 0.0 {
            if q < 0.0 {
                return false;
            }
        } else {
            let t = q / p;
            if p < 0.0 {
                t0 = t0.max(t);
            } else {
                t1 = t1.min(t);
            }
            if t0 > t1 {
                return false;
            }
        }
    }
    true
}

fn centre(c: &Contour) -> (f64, f64) {
    let b = c.bbox();
    ((b.min_x + b.max_x) / 2.0, (b.min_y + b.max_y) / 2.0)
}

fn nearest<T>(items: &[T], at: (f64, f64), pos: impl Fn(&T) -> (f64, f64)) -> usize {
    let d = |t: &T| {
        let p = pos(t);
        (p.0 - at.0).hypot(p.1 - at.1)
    };
    (0..items.len())
        .min_by(|&a, &b| d(&items[a]).total_cmp(&d(&items[b])))
        .unwrap_or(0)
}

/// Lead-in arc of radius `r` and sweep `deg` ending at `p` with travel direction `t`, scrap on the
/// left. 90° is the usual quarter arc; 180° pierces on the normal, `2r` away from the path.
fn arc_lead_in(p: Vertex, t: (f64, f64), r: f64, deg: f64) -> Vec<Vertex> {
    let n = (-t.1, t.0);
    let c = (p.x + n.0 * r, p.y + n.1 * r);
    // From the centre, p lies at −n·r; the start is that turned back by the sweep.
    let (s, co) = (-deg.to_radians()).sin_cos();
    let (vx, vy) = (-n.0 * r, -n.1 * r);
    vec![Vertex::new(
        c.0 + vx * co - vy * s,
        c.1 + vx * s + vy * co,
        (deg.to_radians() / 4.0).tan(),
    )]
}

/// Straight lead-in of length `r` along the normal, from the scrap side.
fn straight_lead_in(p: Vertex, t: (f64, f64), r: f64) -> Vec<Vertex> {
    vec![Vertex::new(p.x - t.1 * r, p.y + t.0 * r, 0.0)]
}

/// Points along an open lead (`verts`, then `end`), about [`LEAD_STEP`] apart.
fn lead_points(verts: &[Vertex], end: Vertex) -> Vec<(f64, f64)> {
    let mut out = Vec::new();
    for (i, a) in verts.iter().enumerate() {
        let b = verts.get(i + 1).copied().unwrap_or(end);
        let k = ((segment_length(*a, b) / LEAD_STEP).ceil() as usize).max(1);
        out.extend((0..=k).map(|j| point_on(*a, b, j as f64 / k as f64)));
    }
    out
}

/// Points along the lead-in (to the path start) and the lead-out of `path`.
fn all_lead_points(path: &Contour, lead_in: &[Vertex], lead_out: &[Vertex]) -> Vec<(f64, f64)> {
    let mut pts = lead_points(lead_in, path.verts[0]);
    if let Some((end, rest)) = lead_out.split_last() {
        pts.extend(lead_points(rest, *end));
    }
    pts
}

/// The leads of `path` stay in the scrap: off the path's area (`inside` false: outlines) or in
/// it (holes), the pierce at least `clear` from the path, and off the neighbouring parts.
/// Points at the joint are skipped for the own path.
fn leads_clear(
    path: &Contour,
    lead_in: &[Vertex],
    lead_out: &[Vertex],
    inside: bool,
    clear: f64,
    others: &Others,
) -> bool {
    let pts = all_lead_points(path, lead_in, lead_out);
    own_scrap(path, &pts, inside)
        && path.nearest_point((lead_in[0].x, lead_in[0].y)).2 >= clear
        && others.clear(&pts)
}

fn own_scrap(path: &Contour, pts: &[(f64, f64)], inside: bool) -> bool {
    let p = path.verts[0];
    pts.iter()
        .filter(|q| (q.0 - p.x).hypot(q.1 - p.y) > MIN_PIECE)
        .all(|q| path.contains(q.0, q.1) == inside)
}

/// A part's compensated paths (outline first, then holes), as an obstacle for the leads of its
/// neighbours.
struct Obstacle {
    plines: Vec<Polyline<f64>>,
    boxes: Vec<BBox>,
    /// Every segment with a box around it, to skip far ones cheaply.
    segments: Vec<(BBox, Vertex, Vertex)>,
}

impl Obstacle {
    fn new(outline: &Contour, holes: &[(usize, Contour)]) -> Self {
        let paths: Vec<&Contour> = std::iter::once(outline)
            .chain(holes.iter().map(|h| &h.1))
            .collect();
        let mut segments = Vec::new();
        for c in &paths {
            let n = c.verts.len();
            for i in 0..n {
                let (a, b) = (c.verts[i], c.verts[(i + 1) % n]);
                // An arc up to 180° stays within its sagitta of the chord.
                let chord = (b.x - a.x).hypot(b.y - a.y);
                let bulge = if a.b.abs() <= 1.0 {
                    a.b.abs() * chord / 2.0
                } else {
                    chord * (1.0 + a.b * a.b) / (2.0 * a.b.abs())
                };
                let bx = BBox {
                    min_x: a.x.min(b.x),
                    min_y: a.y.min(b.y),
                    max_x: a.x.max(b.x),
                    max_y: a.y.max(b.y),
                };
                segments.push((bx.grown(bulge), a, b));
            }
        }
        Self {
            plines: paths.iter().map(|c| c.to_pline()).collect(),
            boxes: paths.iter().map(|c| c.bbox()).collect(),
            segments,
        }
    }

    /// Inside the outline path and outside every hole path: the part or its kerf.
    fn covers(&self, p: (f64, f64)) -> bool {
        let wn = |k: usize| self.plines[k].winding_number(Vector2::new(p.0, p.1)) != 0;
        wn(0) && !(1..self.plines.len()).any(|k| self.boxes[k].holds(p) && wn(k))
    }

    /// Distance to the nearest path, or infinite when none is within `reach`.
    fn distance(&self, p: (f64, f64), reach: f64) -> f64 {
        self.segments
            .iter()
            .filter(|(b, _, _)| b.grown(reach).holds(p))
            .map(|(_, a, b)| segment_nearest(*a, *b, p).1)
            .fold(f64::INFINITY, f64::min)
    }
}

/// The parts near one part. Its leads must not reach into them and must stay half a kerf off
/// their paths, so the lead's own kerf does not touch their edge.
#[derive(Default)]
struct Others<'a> {
    near: Vec<&'a Obstacle>,
    gap: f64,
}

impl Others<'_> {
    fn clear(&self, pts: &[(f64, f64)]) -> bool {
        self.margin(pts, self.gap) >= self.gap
    }

    /// Smallest distance of `pts` from the neighbours' paths, negative inside a neighbour.
    /// Distances beyond the gap count as infinite; stops early once below `stop`.
    fn margin(&self, pts: &[(f64, f64)], stop: f64) -> f64 {
        let mut worst = f64::INFINITY;
        let Some(first) = pts.first() else {
            return worst;
        };
        let mut lb = BBox {
            min_x: first.0,
            min_y: first.1,
            max_x: first.0,
            max_y: first.1,
        };
        for p in pts {
            lb.min_x = lb.min_x.min(p.0);
            lb.min_y = lb.min_y.min(p.1);
            lb.max_x = lb.max_x.max(p.0);
            lb.max_y = lb.max_y.max(p.1);
        }
        let lb = lb.grown(self.gap);
        for ob in self.near.iter().filter(|ob| ob.boxes[0].overlaps(&lb)) {
            let zone = ob.boxes[0].grown(self.gap);
            for &p in pts.iter().filter(|p| zone.holds(**p)) {
                let d = ob.distance(p, self.gap);
                let m = if ob.covers(p) { -d } else { d };
                worst = worst.min(m);
                if worst < stop {
                    return worst;
                }
            }
        }
        worst
    }
}

/// Lead-out arc from `p` (arriving with direction `t`) to the left.
fn arc_lead_out(p: Vertex, t: (f64, f64), r: f64) -> Vec<Vertex> {
    let n = (-t.1, t.0);
    let c = (p.x + n.0 * r, p.y + n.1 * r);
    vec![
        Vertex::new(p.x, p.y, QUARTER),
        Vertex::new(c.0 + t.0 * r, c.1 + t.1 * r, 0.0),
    ]
}

/// The outline grown by half the kerf, clockwise.
fn outline(outer: &Contour, cut: &CutParams) -> Option<Contour> {
    let grown = outer.with_ccw(true).offset(-cut.kerf / 2.0);
    let c = grown
        .into_iter()
        .max_by(|a, b| a.area().abs().total_cmp(&b.area().abs()))?;
    Some(
        c.simplified(SIMPLIFY)
            .huge_arcs_as_lines(MAX_ARC_RADIUS, SIMPLIFY)
            .reversed(),
    )
}

/// Cut path of the outline `cw`, starting near `towards` so the rapid away from the part does
/// not cross it. Corners come first (the lead-in mark disappears best there); a round part, or a
/// side much nearer than any corner, starts on the segment itself. A start whose lead-in or
/// lead-out would reach into the part (a narrow waist, a notch) gives way to the next one.
fn outer_path(
    part: usize,
    cw: &Contour,
    towards: (f64, f64),
    cut: &CutParams,
    o: &CamOptions,
    others: &Others,
) -> (Toolpath, bool) {
    let starts = outer_starts(cw, towards);
    let clear = PIERCE_CLEAR - cut.kerf / 2.0;
    let leads = |path: &Contour, r_in: f64, r_out: f64, straight: bool| {
        let p = path.verts[0];
        let t = start_tangent(path, 0);
        let lead_in = if straight {
            straight_lead_in(p, t, r_in)
        } else {
            arc_lead_in(p, t, r_in, 90.0)
        };
        let last = path.verts.len() - 1;
        let lead_out = if r_out > 0.0 {
            arc_lead_out(p, end_tangent(path, last), r_out)
        } else {
            vec![]
        };
        (lead_in, lead_out)
    };
    // Full leads anywhere, then half-size arcs, then straight leads down to the shortest that
    // keeps the pierce clearance.
    let tries = [
        (o.lead_in, o.lead_out, false),
        (o.lead_in / 2.0, o.lead_out / 2.0, false),
        (o.lead_in, 0.0, true),
        (clear.max(o.lead_in / 2.0), 0.0, true),
        (clear, 0.0, true),
    ];
    // A start on a neighbour's kerf has no clear lead at all.
    let open: Vec<&Contour> = starts
        .iter()
        .filter(|c| others.clear(&[(c.verts[0].x, c.verts[0].y)]))
        .collect();
    let found = tries.iter().find_map(|&(r_in, r_out, straight)| {
        open.iter().find_map(|path| {
            let (lead_in, lead_out) = leads(path, r_in, r_out, straight);
            leads_clear(path, &lead_in, &lead_out, false, clear.min(r_in), others)
                .then(|| ((*path).clone(), lead_in, lead_out))
        })
    });
    let (path, lead_in, lead_out, apart) = match found {
        Some((path, i, out)) => (path, i, out, true),
        None => {
            // No start has room. The first start with full arcs, if that only risks the part
            // itself (a notch everywhere); else the shortest straight lead that stays farthest
            // from the neighbours, preferably in the own scrap.
            let (i, out) = leads(&starts[0], o.lead_in, o.lead_out, false);
            if others.clear(&all_lead_points(&starts[0], &i, &out)) {
                (starts[0].clone(), i, out, true)
            } else {
                let (_, m, path, i) = starts
                    .iter()
                    .map(|path| {
                        let (i, _) = leads(path, clear, 0.0, true);
                        let pts = all_lead_points(path, &i, &[]);
                        let own = own_scrap(path, &pts, false);
                        (own, others.margin(&pts, f64::NEG_INFINITY), path, i)
                    })
                    .max_by(|a, b| a.0.cmp(&b.0).then(a.1.total_cmp(&b.1)))
                    .expect("an outline has a start");
                (path.clone(), i, vec![], m >= others.gap)
            }
        }
    };
    let tp = Toolpath {
        part,
        kind: PathKind::Outer,
        pierce: (lead_in[0].x, lead_in[0].y),
        lead_in,
        path,
        lead_out,
        feed: cut.feed,
        thc: true,
    };
    (tp, apart)
}

/// Start points of the outline `cw` to try, best first: the preferred one (see [`outer_path`]),
/// then other outward corners and the middles of segments, nearest to `towards` first.
fn outer_starts(cw: &Contour, towards: (f64, f64)) -> Vec<Contour> {
    let n = cw.verts.len();
    let d = |p: (f64, f64)| (p.0 - towards.0).hypot(p.1 - towards.1);
    let dv = |i: usize| d((cw.verts[i].x, cw.verts[i].y));
    // Only corners that point outwards (or smooth joints): at an inner corner the lead-in arc
    // would lie in the part. Clockwise, an outward corner turns right.
    let outward = |i: usize| {
        let a = end_tangent(cw, (i + n - 1) % n);
        let b = start_tangent(cw, i);
        a.0 * b.1 - a.1 * b.0 <= 1e-9
    };
    let mut corners: Vec<usize> = (0..n).filter(|&i| outward(i)).collect();
    corners.sort_by(|&a, &b| dv(a).total_cmp(&dv(b)));
    let (seg, t, dist) = cw.nearest_point(towards);
    let seg_len = segment_length(cw.verts[seg], cw.verts[(seg + 1) % n]);
    let inside = t * seg_len > MIN_PIECE && (1.0 - t) * seg_len > MIN_PIECE;
    let first = match corners.first() {
        Some(&s) => {
            let gain = dv(s) - dist;
            let on_arc = cw.verts[seg].b != 0.0;
            if inside && ((on_arc && gain > 5.0) || gain > 100.0) {
                cw.starting_inside(seg, t)
            } else {
                cw.starting_at(s)
            }
        }
        None if inside => cw.starting_inside(seg, t),
        // No outward corner and the nearest point is one: the middle of the longest segment.
        None => cw.starting_inside(longest(cw, false), 0.5),
    };
    let mut middles: Vec<usize> = (0..n)
        .filter(|&i| segment_length(cw.verts[i], cw.verts[(i + 1) % n]) > 4.0 * MIN_PIECE)
        .collect();
    middles.sort_by(|&a, &b| {
        let m = |i: usize| d(point_on(cw.verts[i], cw.verts[(i + 1) % n], 0.5));
        m(a).total_cmp(&m(b))
    });
    let mut out = vec![first];
    out.extend(corners.iter().take(MAX_STARTS).map(|&s| cw.starting_at(s)));
    out.extend(
        middles
            .iter()
            .take(MAX_STARTS)
            .map(|&i| cw.starting_inside(i, 0.5)),
    );
    out
}

/// Smallest width of a hole as drawn: the diameter of a round one.
fn hole_size(h: &Contour) -> f64 {
    h.circle_diameter().unwrap_or_else(|| {
        let b = h.bbox();
        b.width().min(b.height())
    })
}

/// The cut path of a hole: shrunk by half the kerf, counter-clockwise. `None` when the hole is
/// smaller than the kerf.
fn shrunk_hole(hole: &Contour, cut: &CutParams) -> Option<Contour> {
    let shrunk = hole.with_ccw(true).offset(cut.kerf / 2.0);
    let c = shrunk
        .into_iter()
        .max_by(|a, b| a.area().abs().total_cmp(&b.area().abs()))?;
    (!c.verts.is_empty()).then(|| {
        c.simplified(SIMPLIFY)
            .huge_arcs_as_lines(MAX_ARC_RADIUS, SIMPLIFY)
    })
}

/// The toolpath of a hole of drawn size `size` along its cut path `c`, and whether its leads
/// keep off the neighbouring parts.
fn hole_path(
    part: usize,
    size: f64,
    c: Contour,
    cut: &CutParams,
    o: &CamOptions,
    others: &Others,
) -> (Toolpath, bool) {
    let b = c.bbox();
    let room = b.width().min(b.height()) / 2.0;
    if size >= o.hole_factor * cut.thickness
        && let Some(tp) = hole_with_lead_in(part, &c, room, cut, o, others)
    {
        return (tp, true);
    }
    // Small hole: pierce in the middle, straight in to the nearest vertex, round once and a bit
    // further. Also a hole too tight for a lead-in that keeps the pierce off the wall.
    let mid = ((b.min_x + b.max_x) / 2.0, (b.min_y + b.max_y) / 2.0);
    let start = (0..c.verts.len())
        .min_by(|&i, &j| {
            let d = |v: &Vertex| (v.x - mid.0).hypot(v.y - mid.1);
            d(&c.verts[i]).total_cmp(&d(&c.verts[j]))
        })
        .unwrap_or(0);
    let path = c.starting_at(start);
    let lead_in = vec![Vertex::new(mid.0, mid.1, 0.0)];
    let lead_out = overburn(&path, o.overburn);
    let apart = others.clear(&all_lead_points(&path, &lead_in, &lead_out));
    let tp = Toolpath {
        part,
        kind: PathKind::SmallHole,
        pierce: mid,
        lead_in,
        path,
        lead_out,
        feed: cut.feed * o.hole_feed_pct / 100.0,
        thc: false,
    };
    (tp, apart)
}

/// A larger hole: never started at a sharp corner (the lead-in would cut into the part), but in
/// the middle of the longest straight side, or on a round hole; other starts only when a
/// neighbouring part in the hole is in the way. The lead-in is the largest quarter arc that stays
/// in the hole and keeps the pierce [`PIERCE_CLEAR`] off the finished edge, else a half arc that
/// pierces further in. `None` when neither fits.
fn hole_with_lead_in(
    part: usize,
    c: &Contour,
    room: f64,
    cut: &CutParams,
    o: &CamOptions,
    others: &Others,
) -> Option<Toolpath> {
    let clear = PIERCE_CLEAR - cut.kerf / 2.0;
    let r_max = o.lead_in.min(room);
    let open = hole_starts(c)
        .into_iter()
        .filter(|c| others.clear(&[(c.verts[0].x, c.verts[0].y)]));
    open.into_iter().find_map(|path| {
        let p = path.verts[0];
        let t = start_tangent(&path, 0);
        let te = end_tangent(&path, path.verts.len() - 1);
        let lead_in = [90.0, 180.0].iter().find_map(|&deg| {
            let mut r = r_max;
            while r >= 0.25 {
                let lead = arc_lead_in(p, t, r, deg);
                if leads_clear(&path, &lead, &[], true, clear, others) {
                    return Some(lead);
                }
                r *= 0.9;
            }
            None
        })?;
        let mut r_out = o.lead_out.min(room * 0.25);
        let lead_out = loop {
            if r_out < 0.1 {
                break vec![];
            }
            let lead = arc_lead_out(p, te, r_out);
            if leads_clear(&path, &lead_in, &lead, true, clear, others) {
                break lead;
            }
            r_out /= 2.0;
        };
        Some(Toolpath {
            part,
            kind: PathKind::Hole,
            pierce: (lead_in[0].x, lead_in[0].y),
            lead_in,
            path,
            lead_out,
            feed: cut.feed,
            thc: true,
        })
    })
}

/// Start points of a hole to try, best first (see [`hole_with_lead_in`]), then the middles of
/// the other segments, longest first, and the smooth joints.
fn hole_starts(c: &Contour) -> Vec<Contour> {
    let n = c.verts.len();
    let first = if c.verts.iter().any(|v| v.b == 0.0) {
        c.starting_inside(longest(c, true), 0.5)
    } else {
        let low = (0..n)
            .min_by(|&i, &j| c.verts[i].y.total_cmp(&c.verts[j].y))
            .unwrap_or(0);
        c.starting_at(low)
    };
    let len = |i: usize| segment_length(c.verts[i], c.verts[(i + 1) % n]);
    let mut segs: Vec<usize> = (0..n).filter(|&i| len(i) > 4.0 * MIN_PIECE).collect();
    segs.sort_by(|&a, &b| len(b).total_cmp(&len(a)));
    let smooth = |i: usize| {
        let a = end_tangent(c, (i + n - 1) % n);
        let b = start_tangent(c, i);
        a.0 * b.0 + a.1 * b.1 > 1.0 - 1e-6
    };
    let mut out = vec![first];
    out.extend(
        segs.iter()
            .take(MAX_STARTS)
            .map(|&i| c.starting_inside(i, 0.5)),
    );
    out.extend(
        (0..n)
            .filter(|&i| smooth(i))
            .take(MAX_STARTS)
            .map(|i| c.starting_at(i)),
    );
    out
}

/// Index of the longest segment (only straight ones with `lines`).
fn longest(c: &Contour, lines: bool) -> usize {
    let n = c.verts.len();
    (0..n)
        .filter(|&i| !lines || c.verts[i].b == 0.0)
        .max_by(|&i, &j| {
            let l = |k: usize| segment_length(c.verts[k], c.verts[(k + 1) % n]);
            l(i).total_cmp(&l(j))
        })
        .unwrap_or(0)
}

/// The first `len` mm of the closed `path`, as an open path from its start (start vertex first).
fn overburn(path: &Contour, mut len: f64) -> Vec<Vertex> {
    let mut out = Vec::new();
    let n = path.verts.len();
    for i in 0..n {
        if len < MIN_SEGMENT {
            break;
        }
        let a = path.verts[i];
        let b = path.verts[(i + 1) % n];
        let seg = segment_length(a, b);
        if seg <= len {
            out.push(a);
            len -= seg;
            if i == n - 1 || len < MIN_SEGMENT {
                out.push(Vertex::new(b.x, b.y, 0.0));
            }
            continue;
        }
        let t = len / seg;
        let part = path.starting_inside(i, t);
        // starting_inside puts the split point first; the segment a→split is the last one.
        let split = part.verts[0];
        let first = *part.verts.last().unwrap();
        out.push(Vertex::new(a.x, a.y, first.b));
        out.push(Vertex::new(split.x, split.y, 0.0));
        len = 0.0;
    }
    out
}

/// Seconds for the whole plan: cutting, rapids, probing and piercing (rough, for the header).
pub fn estimate_seconds(plan: &Plan, cut: &CutParams, o: &CamOptions) -> f64 {
    const RAPID: f64 = 5000.0;
    let mut t = 0.0;
    let mut at = (0.0, 0.0);
    for tp in &plan.toolpaths {
        t += (tp.pierce.0 - at.0).hypot(tp.pierce.1 - at.1) / RAPID * 60.0;
        // Down from safe height to the sheet, probe, up to pierce height, pierce, down.
        t += o.safe_z / o.probe_feed * 60.0 + cut.pierce_delay + 1.0;
        t += tp.length() / tp.feed * 60.0;
        at = tp.end();
    }
    t
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::table::builtin;
    use crate::templates::Template;
    use std::f64::consts::PI;

    fn steel3() -> CutParams {
        builtin()
            .into_iter()
            .find(|c| c.material == "Baustahl" && c.thickness == 3.0)
            .unwrap()
    }

    fn part(t: Template, x: f64, y: f64) -> Placement {
        Placement {
            shape: t.shape().unwrap(),
            x,
            y,
            rot: 0.0,
            name: String::new(),
        }
    }

    fn square(x: f64, y: f64, a: f64) -> Contour {
        Contour {
            verts: vec![
                Vertex::new(x, y, 0.0),
                Vertex::new(x + a, y, 0.0),
                Vertex::new(x + a, y + a, 0.0),
                Vertex::new(x, y + a, 0.0),
            ],
        }
    }

    #[test]
    fn square_hole_starts_on_a_side_with_the_pierce_in_the_hole() {
        let cut = steel3();
        let o = CamOptions::default();
        let shape = Shape {
            outer: square(0.0, 0.0, 100.0),
            holes: vec![square(40.0, 40.0, 20.0)],
        };
        let p = plan(
            &[Placement {
                shape,
                x: 10.0,
                y: 10.0,
                rot: 0.0,
                name: String::new(),
            }],
            &cut,
            &o,
        );
        let hole = p
            .toolpaths
            .iter()
            .find(|t| t.kind == PathKind::Hole)
            .unwrap();
        let (px, py) = hole.pierce;
        // Hole wall at 50..70; the pierce well inside it, not near a corner.
        let wall = (px - 50.0).min(70.0 - px).min(py - 50.0).min(70.0 - py);
        assert!(
            wall >= PIERCE_CLEAR,
            "pierce {px},{py} only {wall} from the wall"
        );
        let s = hole.path.verts[0];
        let corner = [(50.0, 50.0), (70.0, 50.0), (70.0, 70.0), (50.0, 70.0)]
            .iter()
            .map(|c| (s.x - c.0).hypot(s.y - c.1))
            .fold(f64::INFINITY, f64::min);
        assert!(corner > 5.0, "hole starts near a corner: {s:?}");
        let end = *hole.lead_out.last().unwrap();
        assert!(end.x > 50.0 && end.x < 70.0 && end.y > 50.0 && end.y < 70.0);
    }

    #[test]
    fn outline_never_starts_at_an_inner_corner() {
        let cut = steel3();
        let o = CamOptions::default();
        // L-shape; the inner corner at (40, 40) is nearest to a point in the notch.
        let l = Contour {
            verts: vec![
                Vertex::new(0.0, 0.0, 0.0),
                Vertex::new(100.0, 0.0, 0.0),
                Vertex::new(100.0, 40.0, 0.0),
                Vertex::new(40.0, 40.0, 0.0),
                Vertex::new(40.0, 100.0, 0.0),
                Vertex::new(0.0, 100.0, 0.0),
            ],
        };
        let cw = outline(&l, &cut).unwrap();
        let (tp, _) = outer_path(0, &cw, (60.0, 60.0), &cut, &o, &Others::default());
        let (px, py) = tp.pierce;
        assert!(!l.contains(px, py), "pierce {px},{py} lies in the part");
        let s = tp.path.verts[0];
        assert!(
            (s.x - 40.7).hypot(s.y - 40.7) > 1.0,
            "starts at the inner corner"
        );
    }

    #[test]
    fn holes_first_then_outline_with_kerf_outside() {
        let cut = steel3();
        let p = plan(
            &[part(
                Template::Ring {
                    d: 100.0,
                    d_in: 40.0,
                },
                10.0,
                10.0,
            )],
            &cut,
            &CamOptions::default(),
        );
        assert!(p.warnings.is_empty());
        assert_eq!(p.toolpaths.len(), 2);
        let (hole, outer) = (&p.toolpaths[0], &p.toolpaths[1]);
        assert_eq!(hole.kind, PathKind::Hole);
        assert!(
            hole.path.is_ccw() && !outer.path.is_ccw(),
            "holes CCW, outline CW"
        );
        let k = cut.kerf / 2.0;
        // Hole shrinks by half the kerf, outline grows by it.
        assert!((hole.path.area().abs() - PI * (20.0 - k).powi(2)).abs() < 1e-6);
        assert!((outer.path.area().abs() - PI * (50.0 + k).powi(2)).abs() < 1e-6);
        // The lead-in of the outline starts outside the part, the hole's inside the hole.
        let centre = (60.0, 60.0);
        let dist = |q: (f64, f64)| (q.0 - centre.0).hypot(q.1 - centre.1);
        assert!(dist(outer.pierce) > 50.0 + k);
        assert!(dist(hole.pierce) < 20.0 - k);
    }

    #[test]
    fn small_holes_pierce_in_the_middle_without_thc() {
        let cut = steel3();
        // 6 mm hole in 3 mm sheet: below 2.5 × thickness.
        let f = Template::HolePlate {
            w: 60.0,
            h: 40.0,
            r: 0.0,
            hole_d: 6.0,
            inset: 10.0,
            nx: 2,
            ny: 1,
        };
        let p = plan(&[part(f, 0.0, 0.0)], &cut, &CamOptions::default());
        let small: Vec<_> = p
            .toolpaths
            .iter()
            .filter(|t| t.kind == PathKind::SmallHole)
            .collect();
        assert_eq!(small.len(), 2);
        for s in small {
            assert!(!s.thc && s.feed < cut.feed);
            assert!((s.pierce.1 - 20.0).abs() < 1e-9, "pierced in the middle");
            assert!(s.lead_out.len() >= 2, "overburn");
        }
    }

    #[test]
    fn warns_about_holes_smaller_than_the_kerf() {
        let cut = steel3();
        let f = Template::HolePlate {
            w: 60.0,
            h: 40.0,
            r: 0.0,
            hole_d: 1.0,
            inset: 10.0,
            nx: 1,
            ny: 1,
        };
        let p = plan(&[part(f, 0.0, 0.0)], &cut, &CamOptions::default());
        assert_eq!(p.warnings.len(), 1);
        assert_eq!(p.toolpaths.len(), 1);
    }

    #[test]
    fn lead_in_ends_tangent() {
        let cut = steel3();
        let p = plan(
            &[part(
                Template::Rect {
                    w: 50.0,
                    h: 30.0,
                    r: 0.0,
                },
                0.0,
                0.0,
            )],
            &cut,
            &CamOptions::default(),
        );
        let o = &p.toolpaths[0];
        let li = o.lead_in[0];
        let start = o.path.verts[0];
        // Quarter arc from the pierce point: chord = r·√2.
        assert!(((li.x - start.x).hypot(li.y - start.y) - 4.0 * 2f64.sqrt()).abs() < 1e-9);
        let est = estimate_seconds(&p, &cut, &CamOptions::default());
        assert!(est > 2.0 && est < 20.0, "{est}");
    }

    #[test]
    fn overburn_walks_along_the_path() {
        let c = Contour::circle(0.0, 0.0, 10.0).reversed().with_ccw(true);
        let ob = overburn(&c, 5.0);
        assert_eq!(ob.len(), 2);
        let len = segment_length(ob[0], ob[1]);
        assert!((len - 5.0).abs() < 1e-9, "{len}");
    }
}
