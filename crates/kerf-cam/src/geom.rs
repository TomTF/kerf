//! Closed contours of lines and arcs, as vertex lists with bulge (like DXF polylines).
//!
//! A vertex's bulge describes the segment to the next vertex: 0 = line, otherwise
//! `tan(angle / 4)` of the arc, positive counter-clockwise. Offsetting uses `cavalier_contours`,
//! so arcs stay arcs.

use cavalier_contours::polyline::{PlineSource, PlineSourceMut, Polyline};
use serde::{Deserialize, Serialize};
use std::f64::consts::PI;

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Vertex {
    pub x: f64,
    pub y: f64,
    #[serde(default)]
    pub b: f64,
}

impl Vertex {
    pub const fn new(x: f64, y: f64, b: f64) -> Self {
        Self { x, y, b }
    }
}

/// A closed contour.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Contour {
    pub verts: Vec<Vertex>,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct BBox {
    pub min_x: f64,
    pub min_y: f64,
    pub max_x: f64,
    pub max_y: f64,
}

impl BBox {
    pub fn width(&self) -> f64 {
        self.max_x - self.min_x
    }
    pub fn height(&self) -> f64 {
        self.max_y - self.min_y
    }
    /// The box grown by `d` on every side.
    pub fn grown(&self, d: f64) -> BBox {
        BBox {
            min_x: self.min_x - d,
            min_y: self.min_y - d,
            max_x: self.max_x + d,
            max_y: self.max_y + d,
        }
    }
    pub fn overlaps(&self, o: &BBox) -> bool {
        self.min_x <= o.max_x
            && o.min_x <= self.max_x
            && self.min_y <= o.max_y
            && o.min_y <= self.max_y
    }
    pub fn holds(&self, p: (f64, f64)) -> bool {
        p.0 >= self.min_x && p.0 <= self.max_x && p.1 >= self.min_y && p.1 <= self.max_y
    }
}

impl Contour {
    /// Full circle around (cx, cy) as two half arcs, counter-clockwise, starting at the right.
    pub fn circle(cx: f64, cy: f64, r: f64) -> Self {
        Self {
            verts: vec![Vertex::new(cx + r, cy, 1.0), Vertex::new(cx - r, cy, 1.0)],
        }
    }

    pub fn from_pline(p: &Polyline<f64>) -> Self {
        Self {
            verts: p
                .iter_vertexes()
                .map(|v| Vertex::new(v.x, v.y, v.bulge))
                .collect(),
        }
    }

    pub fn to_pline(&self) -> Polyline<f64> {
        let mut p = Polyline::new_closed();
        for v in &self.verts {
            p.add(v.x, v.y, v.b);
        }
        p
    }

    /// Signed area: positive when counter-clockwise.
    pub fn area(&self) -> f64 {
        self.to_pline().area()
    }

    pub fn is_ccw(&self) -> bool {
        self.area() > 0.0
    }

    /// Same path, other direction.
    pub fn reversed(&self) -> Self {
        let n = self.verts.len();
        let mut verts = Vec::with_capacity(n);
        for i in (0..n).rev() {
            // Reversed, vertex i leads to i−1: that segment was (i−1 → i) with bulge b(i−1).
            let v = &self.verts[i];
            let prev_bulge = self.verts[(i + n - 1) % n].b;
            verts.push(Vertex::new(v.x, v.y, -prev_bulge));
        }
        Self { verts }
    }

    pub fn with_ccw(&self, ccw: bool) -> Self {
        if self.is_ccw() == ccw {
            self.clone()
        } else {
            self.reversed()
        }
    }

    pub fn bbox(&self) -> BBox {
        match self.to_pline().extents() {
            Some(e) => BBox {
                min_x: e.min_x,
                min_y: e.min_y,
                max_x: e.max_x,
                max_y: e.max_y,
            },
            None => BBox {
                min_x: 0.0,
                min_y: 0.0,
                max_x: 0.0,
                max_y: 0.0,
            },
        }
    }

    pub fn length(&self) -> f64 {
        self.to_pline().path_length()
    }

    /// Parallel offset; positive = to the left of the travel direction (inward when CCW).
    /// Empty when the contour vanishes (e.g. a hole smaller than the kerf).
    pub fn offset(&self, d: f64) -> Vec<Contour> {
        if d == 0.0 {
            return vec![self.clone()];
        }
        self.to_pline()
            .parallel_offset(d)
            .iter()
            .map(Contour::from_pline)
            .collect()
    }

    /// Rotates by `deg` around the origin, then moves by (dx, dy).
    pub fn transformed(&self, deg: f64, dx: f64, dy: f64) -> Self {
        let (s, c) = (deg * PI / 180.0).sin_cos();
        Self {
            verts: self
                .verts
                .iter()
                .map(|v| Vertex::new(v.x * c - v.y * s + dx, v.x * s + v.y * c + dy, v.b))
                .collect(),
        }
    }

    /// Diameter if this is a circle (two half arcs, or one vertex with a full bulge pair).
    pub fn circle_diameter(&self) -> Option<f64> {
        if self.verts.len() == 2 && self.verts.iter().all(|v| (v.b.abs() - 1.0).abs() < 1e-9) {
            let (a, b) = (self.verts[0], self.verts[1]);
            return Some((a.x - b.x).hypot(a.y - b.y));
        }
        None
    }

    /// Point-in-contour test (winding number, for nesting holes into outers).
    pub fn contains(&self, x: f64, y: f64) -> bool {
        self.to_pline()
            .winding_number(cavalier_contours::core::math::Vector2::new(x, y))
            != 0
    }

    /// Starting at vertex `i`: the same contour with `i` first.
    pub fn starting_at(&self, i: usize) -> Self {
        let n = self.verts.len();
        Self {
            verts: (0..n).map(|k| self.verts[(i + k) % n]).collect(),
        }
    }

    /// The point of the contour nearest to `p`: segment index, parameter 0..1 along it (as
    /// [`Contour::starting_inside`] takes it) and the distance.
    pub fn nearest_point(&self, p: (f64, f64)) -> (usize, f64, f64) {
        let n = self.verts.len();
        let mut best = (0, 0.0, f64::INFINITY);
        for i in 0..n {
            let (t, dist) = segment_nearest(self.verts[i], self.verts[(i + 1) % n], p);
            if dist < best.2 {
                best = (i, t, dist);
            }
        }
        best
    }

    /// Splits segment `i` at parameter `t` (0..1) and returns the contour starting there.
    pub fn starting_inside(&self, i: usize, t: f64) -> Self {
        let n = self.verts.len();
        let a = self.verts[i];
        let b = self.verts[(i + 1) % n];
        if a.b == 0.0 {
            let p = Vertex::new(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, 0.0);
            let mut verts = vec![p];
            verts.extend((1..=n).map(|k| self.verts[(i + k) % n]));
            verts.last_mut().unwrap().b = 0.0;
            // The last vertex is `a` again with its segment ending at p: a line.
            return Self { verts };
        }
        // Arc: split the sweep.
        let sweep = 4.0 * a.b.atan();
        let (c, r) = arc_center(a, b);
        let a0 = (a.y - c.1).atan2(a.x - c.0);
        let am = a0 + sweep * t;
        let p = Vertex::new(
            c.0 + r * am.cos(),
            c.1 + r * am.sin(),
            (sweep * (1.0 - t) / 4.0).tan(),
        );
        let mut verts = vec![p];
        verts.extend((1..=n).map(|k| self.verts[(i + k) % n]));
        verts.last_mut().unwrap().b = (sweep * t / 4.0).tan();
        Self { verts }
    }
}

/// Shorter segments are dropped from a simplified contour (mm). Two points at least this far
/// apart differ by 0.001 or more in X or Y, so they stay apart in the program's 3 decimals.
pub const MIN_SEGMENT: f64 = 0.0015;

impl Contour {
    /// The same path with detail below `tol` (mm) taken out: arcs that bulge less than `tol` become
    /// lines (between two lines: their meeting point), and points within `tol` of the straight
    /// line past them go. The kerf offset of a flattened curve puts a tiny arc at every point;
    /// these would double the program without changing the cut.
    pub fn simplified(&self, tol: f64) -> Self {
        let mut v = self.verts.clone();
        let mut i = 0;
        while i < v.len() && v.len() > 3 {
            let n = v.len();
            let (a, b) = (v[i], v[(i + 1) % n]);
            let chord = (b.x - a.x).hypot(b.y - a.y);
            if a.b == 0.0 || a.b.abs() * chord / 2.0 >= tol {
                i += 1;
                continue;
            }
            let (prev, next) = (v[(i + n - 1) % n], v[(i + 2) % n]);
            let mitre = (prev.b == 0.0 && b.b == 0.0)
                .then(|| meeting_point(prev, a, b, next))
                .flatten()
                .filter(|m| {
                    let mid = point_on(a, b, 0.5);
                    (m.0 - mid.0).hypot(m.1 - mid.1) < tol
                        && (m.0 - a.x) * (a.x - prev.x) + (m.1 - a.y) * (a.y - prev.y) >= 0.0
                        && (next.x - b.x) * (b.x - m.0) + (next.y - b.y) * (b.y - m.1) >= 0.0
                });
            match mitre {
                Some(m) => {
                    v[i] = Vertex::new(m.0, m.1, 0.0);
                    let j = (i + 1) % n;
                    v.remove(j);
                    if j < i {
                        i -= 1;
                    }
                }
                None => v[i].b = 0.0,
            }
        }
        let out = drop_collinear(&v, tol);
        let out = if out.len() >= 3 || out.len() == v.len() {
            out
        } else {
            v
        };
        Self { verts: out }.without_short_segments(MIN_SEGMENT)
    }

    /// The same path without segments shorter than `min`. The neighbour that takes over the
    /// short one's length is a line if there is one, else the flatter arc: moving the end of a
    /// nearly full arc would change its radius a lot.
    pub fn without_short_segments(&self, min: f64) -> Self {
        let mut out = self.verts.clone();
        let mut i = 0;
        while i < out.len() && out.len() > 2 {
            let n = out.len();
            let (a, b) = (out[i], out[(i + 1) % n]);
            if (b.x - a.x).hypot(b.y - a.y) >= min {
                i += 1;
                continue;
            }
            let (before, after) = (out[(i + n - 1) % n].b, b.b);
            // Two segments still close if one of them is an arc.
            if n == 3 && before == 0.0 && after == 0.0 {
                break;
            }
            if before == 0.0 || (after != 0.0 && before.abs() <= after.abs()) {
                // The segment before ends where the short one did.
                out.remove(i);
            } else {
                // The segment after starts where the short one did.
                out[i].b = after;
                out.remove((i + 1) % n);
                if (i + 1) % n == 0 {
                    i = i.saturating_sub(1);
                }
            }
        }
        Self { verts: out }
    }

    /// Arcs with a radius above `max_r` as lines within `tol`: FluidNC computes arcs in 32-bit
    /// floats, too coarse for I/J of many metres.
    pub fn huge_arcs_as_lines(&self, max_r: f64, tol: f64) -> Self {
        let n = self.verts.len();
        let mut out = Vec::with_capacity(n);
        for i in 0..n {
            let (a, b) = (self.verts[i], self.verts[(i + 1) % n]);
            let r = if a.b == 0.0 || (b.x - a.x).hypot(b.y - a.y) == 0.0 {
                0.0
            } else {
                arc_center(a, b).1
            };
            if r <= max_r {
                out.push(a);
                continue;
            }
            // A chord of length l bulges l²/8r: pieces of √(8·r·tol) stay within tol.
            let sweep = 4.0 * a.b.atan();
            let pieces = (sweep.abs() * r / (8.0 * r * tol).sqrt()).ceil().max(1.0) as usize;
            out.push(Vertex::new(a.x, a.y, 0.0));
            out.extend((1..pieces).map(|k| {
                let p = point_on(a, b, k as f64 / pieces as f64);
                Vertex::new(p.0, p.1, 0.0)
            }));
        }
        Self { verts: out }
    }

    /// Arcs over 180° in two halves. The offset library takes arcs up to 180°, and the ends of a
    /// nearly full arc are so close that rounding can turn it into a full circle or a dot.
    pub fn split_wide_arcs(&self) -> Self {
        let n = self.verts.len();
        let mut out = Vec::with_capacity(n);
        for i in 0..n {
            let (a, b) = (self.verts[i], self.verts[(i + 1) % n]);
            if a.b.abs() <= 1.0 || (b.x - a.x).hypot(b.y - a.y) == 0.0 {
                out.push(a);
                continue;
            }
            let half = (a.b.atan() / 2.0).tan();
            let m = point_on(a, b, 0.5);
            out.push(Vertex::new(a.x, a.y, half));
            out.push(Vertex::new(m.0, m.1, half));
        }
        Self { verts: out }
    }
}

/// A contour many points are held against: what [`Contour::contains`] works out each time is here
/// once.
pub struct Inside {
    line: Polyline<f64>,
    bbox: BBox,
}

impl Inside {
    pub fn of(c: &Contour) -> Self {
        Self {
            line: c.to_pline(),
            bbox: c.bbox(),
        }
    }
    pub fn holds(&self, p: (f64, f64)) -> bool {
        self.bbox.holds(p)
            && self
                .line
                .winding_number(cavalier_contours::core::math::Vector2::new(p.0, p.1))
                != 0
    }
}

/// The point of the segment from `a` to `b` (line or arc by `a`'s bulge) nearest to `p`: its
/// parameter 0..1 along the segment and the distance.
pub fn segment_nearest(a: Vertex, b: Vertex, p: (f64, f64)) -> (f64, f64) {
    let (t, q) = if a.b == 0.0 {
        let (dx, dy) = (b.x - a.x, b.y - a.y);
        let len2 = dx * dx + dy * dy;
        let t = if len2 == 0.0 {
            0.0
        } else {
            (((p.0 - a.x) * dx + (p.1 - a.y) * dy) / len2).clamp(0.0, 1.0)
        };
        (t, (a.x + dx * t, a.y + dy * t))
    } else {
        let sweep = 4.0 * a.b.atan();
        let (c, r) = arc_center(a, b);
        let a0 = (a.y - c.1).atan2(a.x - c.0);
        // Angle of p from the arc start, in the arc's direction, 0..2π.
        let mut d = ((p.1 - c.1).atan2(p.0 - c.0) - a0) * sweep.signum();
        d = d.rem_euclid(2.0 * PI);
        let t = if d <= sweep.abs() {
            d / sweep.abs()
        } else if d - sweep.abs() < 2.0 * PI - d {
            1.0
        } else {
            0.0
        };
        let am = a0 + sweep * t;
        (t, (c.0 + r * am.cos(), c.1 + r * am.sin()))
    };
    (t, (q.0 - p.0).hypot(q.1 - p.1))
}

/// Where the line p→a, carried on, meets the line b→q; `None` when they are parallel.
fn meeting_point(p: Vertex, a: Vertex, b: Vertex, q: Vertex) -> Option<(f64, f64)> {
    let (d1, d2) = ((a.x - p.x, a.y - p.y), (q.x - b.x, q.y - b.y));
    let den = d1.0 * d2.1 - d1.1 * d2.0;
    if den.abs() < 1e-12 {
        return None;
    }
    let t = ((b.x - a.x) * d2.1 - (b.y - a.y) * d2.0) / den;
    Some((a.x + d1.0 * t, a.y + d1.1 * t))
}

fn line_dist(p: (f64, f64), a: (f64, f64), b: (f64, f64)) -> f64 {
    let (dx, dy) = (b.0 - a.0, b.1 - a.1);
    let l2 = dx * dx + dy * dy;
    let t = if l2 == 0.0 {
        0.0
    } else {
        (((p.0 - a.0) * dx + (p.1 - a.1) * dy) / l2).clamp(0.0, 1.0)
    };
    (p.0 - a.0 - dx * t).hypot(p.1 - a.1 - dy * t)
}

/// Douglas–Peucker on every run of straight segments; arc ends stay.
fn drop_collinear(v: &[Vertex], tol: f64) -> Vec<Vertex> {
    let n = v.len();
    if n <= 3 {
        return v.to_vec();
    }
    // A point may go when both its segments are lines.
    let free = |i: usize| v[i].b == 0.0 && v[(i + n - 1) % n].b == 0.0;
    let mut keep: Vec<bool> = (0..n).map(|i| !free(i)).collect();
    let mut anchors: Vec<usize> = (0..n).filter(|&i| keep[i]).collect();
    if anchors.is_empty() {
        // All lines: the first point and the one farthest from it.
        let far = (1..n)
            .max_by(|&i, &j| {
                let d = |k: usize| (v[k].x - v[0].x).hypot(v[k].y - v[0].y);
                d(i).total_cmp(&d(j))
            })
            .unwrap_or(1);
        anchors = vec![0, far];
        keep[0] = true;
        keep[far] = true;
    }
    for (k, &lo) in anchors.iter().enumerate() {
        let hi = anchors[(k + 1) % anchors.len()];
        let len = (hi + n - lo) % n;
        let len = if len == 0 { n } else { len };
        let idx: Vec<usize> = (0..=len).map(|s| (lo + s) % n).collect();
        simplify_run(v, &idx, tol, &mut keep);
    }
    (0..n).filter(|&i| keep[i]).map(|i| v[i]).collect()
}

fn simplify_run(v: &[Vertex], idx: &[usize], tol: f64, keep: &mut [bool]) {
    if idx.len() < 3 {
        return;
    }
    let (a, b) = (v[idx[0]], v[idx[idx.len() - 1]]);
    let (far, d) = idx[1..idx.len() - 1]
        .iter()
        .enumerate()
        .map(|(k, &i)| (k + 1, line_dist((v[i].x, v[i].y), (a.x, a.y), (b.x, b.y))))
        .fold((0, -1.0), |m, x| if x.1 > m.1 { x } else { m });
    if d > tol {
        keep[idx[far]] = true;
        simplify_run(v, &idx[..=far], tol, keep);
        simplify_run(v, &idx[far..], tol, keep);
    }
}

/// The point at parameter `t` (0..1) along the segment from `a` to `b` (line or arc by `a.b`).
pub fn point_on(a: Vertex, b: Vertex, t: f64) -> (f64, f64) {
    if a.b == 0.0 || (b.x - a.x).hypot(b.y - a.y) == 0.0 {
        return (a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
    }
    let ((cx, cy), r) = arc_center(a, b);
    let a0 = (a.y - cy).atan2(a.x - cx) + 4.0 * a.b.atan() * t;
    (cx + r * a0.cos(), cy + r * a0.sin())
}

/// Bulge of a quarter arc, counter-clockwise.
pub const QUARTER: f64 = 0.414_213_562_373_095_1;

/// Centre and radius of the arc from `a` to `b` with `a.b` as bulge (≠ 0).
pub fn arc_center(a: Vertex, b: Vertex) -> ((f64, f64), f64) {
    let chord = (b.x - a.x).hypot(b.y - a.y);
    let sweep = 4.0 * a.b.atan();
    let r = chord / (2.0 * (sweep / 2.0).sin()).abs();
    // Midpoint, then along the chord's normal by the sagitta-complement.
    let (mx, my) = ((a.x + b.x) / 2.0, (a.y + b.y) / 2.0);
    let (ux, uy) = ((b.x - a.x) / chord, (b.y - a.y) / chord);
    // The centre lies left of the chord for a counter-clockwise arc under 180° and for a
    // clockwise one over 180°, else right.
    let left = (sweep > 0.0) != (sweep.abs() > PI);
    let h = r * (sweep / 2.0).cos().abs() * if left { 1.0 } else { -1.0 };
    let (nx, ny) = (-uy, ux);
    ((mx + nx * h, my + ny * h), r)
}

/// Unit tangent of the travel direction at the start of segment `i`.
pub fn start_tangent(c: &Contour, i: usize) -> (f64, f64) {
    let n = c.verts.len();
    let a = c.verts[i];
    let b = c.verts[(i + 1) % n];
    let (dx, dy) = (b.x - a.x, b.y - a.y);
    let len = dx.hypot(dy);
    let (ux, uy) = (dx / len, dy / len);
    if a.b == 0.0 {
        return (ux, uy);
    }
    // Arc: the chord direction turned back by half the sweep.
    let half = 2.0 * a.b.atan();
    let (s, co) = (-half).sin_cos();
    (ux * co - uy * s, ux * s + uy * co)
}

/// Unit tangent at the end of segment `i` (arriving at vertex i+1).
pub fn end_tangent(c: &Contour, i: usize) -> (f64, f64) {
    let n = c.verts.len();
    let a = c.verts[i];
    let b = c.verts[(i + 1) % n];
    let (dx, dy) = (b.x - a.x, b.y - a.y);
    let len = dx.hypot(dy);
    let (ux, uy) = (dx / len, dy / len);
    if a.b == 0.0 {
        return (ux, uy);
    }
    let half = 2.0 * a.b.atan();
    let (s, co) = half.sin_cos();
    (ux * co - uy * s, ux * s + uy * co)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nearest_point_on_lines_and_arcs() {
        let c = Contour::circle(0.0, 0.0, 10.0);
        let (i, t, d) = c.nearest_point((0.0, -30.0));
        let s = c.starting_inside(i, t);
        assert!((d - 20.0).abs() < 1e-9);
        assert!(
            s.verts[0].x.abs() < 1e-9 && (s.verts[0].y + 10.0).abs() < 1e-9,
            "{:?}",
            s.verts[0]
        );
        assert!((s.area() - c.area()).abs() < 1e-9);
        let (_, _, d) = square().nearest_point((5.0, -3.0));
        assert!((d - 3.0).abs() < 1e-9);
    }

    #[test]
    fn arc_centres_on_both_sides() {
        let q = (PI / 8.0).tan(); // quarter arc
        let close =
            |c: (f64, f64), x: f64, y: f64| (c.0 - x).abs() < 1e-9 && (c.1 - y).abs() < 1e-9;
        // Around the origin from (1,0) to (0,1): counter-clockwise quarter.
        let (c, r) = arc_center(Vertex::new(1.0, 0.0, q), Vertex::new(0.0, 1.0, 0.0));
        assert!(close(c, 0.0, 0.0) && (r - 1.0).abs() < 1e-9, "{c:?}");
        // Back from (0,1) to (1,0): clockwise quarter, same centre.
        let (c, _) = arc_center(Vertex::new(0.0, 1.0, -q), Vertex::new(1.0, 0.0, 0.0));
        assert!(close(c, 0.0, 0.0), "{c:?}");
        // Three quarters clockwise from (1,0) to (0,1) around the origin.
        let (c, _) = arc_center(
            Vertex::new(1.0, 0.0, -(3.0 * PI / 8.0).tan()),
            Vertex::new(0.0, 1.0, 0.0),
        );
        assert!(close(c, 0.0, 0.0), "{c:?}");
        // Three quarters counter-clockwise from (0,1) to (1,0).
        let (c, _) = arc_center(
            Vertex::new(0.0, 1.0, (3.0 * PI / 8.0).tan()),
            Vertex::new(1.0, 0.0, 0.0),
        );
        assert!(close(c, 0.0, 0.0), "{c:?}");
    }

    fn square() -> Contour {
        Contour {
            verts: vec![
                Vertex::new(0.0, 0.0, 0.0),
                Vertex::new(10.0, 0.0, 0.0),
                Vertex::new(10.0, 10.0, 0.0),
                Vertex::new(0.0, 10.0, 0.0),
            ],
        }
    }

    #[test]
    fn orientation_and_reverse() {
        let s = square();
        assert!(s.is_ccw());
        assert!((s.area() - 100.0).abs() < 1e-9);
        let r = s.reversed();
        assert!(!r.is_ccw());
        let c = Contour::circle(0.0, 0.0, 5.0);
        assert!((c.area() - PI * 25.0).abs() < 1e-6);
        assert!((c.reversed().area() + PI * 25.0).abs() < 1e-6);
    }

    #[test]
    fn offset_keeps_arcs() {
        let c = Contour::circle(0.0, 0.0, 5.0);
        let grown = c.offset(-1.0);
        assert_eq!(grown.len(), 1);
        assert!(
            (grown[0].area() - PI * 36.0).abs() < 1e-6,
            "{}",
            grown[0].area()
        );
        assert!(Contour::circle(0.0, 0.0, 0.5).offset(1.0).is_empty());
        // Square grown by 1: rounded corners, area 100 + 4·10 + π.
        let s = square().offset(-1.0);
        assert!((s[0].area() - (140.0 + PI)).abs() < 1e-6);
    }

    #[test]
    fn arc_centre_and_tangents() {
        let c = Contour::circle(3.0, 4.0, 5.0);
        let ((cx, cy), r) = arc_center(c.verts[0], c.verts[1]);
        assert!(
            (cx - 3.0).abs() < 1e-9 && (cy - 4.0).abs() < 1e-9 && (r - 5.0).abs() < 1e-9,
            "{cx} {cy} {r}"
        );
        let (tx, ty) = start_tangent(&c, 0);
        assert!(
            tx.abs() < 1e-9 && (ty - 1.0).abs() < 1e-9,
            "CCW circle starts upwards at the right"
        );
        let q = Contour {
            verts: vec![
                Vertex::new(0.0, 0.0, -0.4142135623730951),
                Vertex::new(1.0, 1.0, 0.0),
                Vertex::new(0.0, 1.0, 0.0),
            ],
        };
        // Clockwise from (0,0) to (1,1): the centre is (1,0), right of the chord.
        let ((cx, cy), _) = arc_center(q.verts[0], q.verts[1]);
        assert!(
            (cx - 1.0).abs() < 1e-9 && cy.abs() < 1e-9,
            "CW quarter: {cx} {cy}"
        );
    }

    #[test]
    fn simplified_drops_tiny_arcs_and_straight_points() {
        // A flattened curve grown by 0.7: a tiny arc at every point.
        let pts: Vec<Vertex> = (0..60)
            .map(|i| {
                let a = 2.0 * PI * f64::from(i) / 60.0;
                Vertex::new(30.0 * a.cos(), 30.0 * a.sin(), 0.0)
            })
            .collect();
        let grown = Contour { verts: pts }.offset(-0.7).remove(0);
        let s = grown.simplified(0.002);
        assert!(s.verts.len() < grown.verts.len(), "{}", s.verts.len());
        assert!((s.area() - grown.area()).abs() / grown.area() < 1e-4);
        // A point on a straight side goes; corners and real arcs stay.
        let c = Contour {
            verts: vec![
                Vertex::new(0.0, 0.0, 0.0),
                Vertex::new(5.0, 0.0005, 0.0),
                Vertex::new(10.0, 0.0, 1.0),
                Vertex::new(10.0, 10.0, 0.0),
                Vertex::new(0.0, 10.0, 0.0),
            ],
        };
        let s = c.simplified(0.002);
        assert_eq!(s.verts.len(), 4);
        assert_eq!(s.verts[1].b, 1.0);
        // A small circle stays a circle.
        let tiny = Contour::circle(0.0, 0.0, 0.0005);
        assert_eq!(tiny.simplified(0.002), tiny);
        // Halfway along a line.
        assert!((point_on(c.verts[0], c.verts[2], 0.5).0 - 5.0).abs() < 1e-12);
    }

    #[test]
    fn split_inside_a_segment() {
        let s = square().starting_inside(0, 0.5);
        assert_eq!(s.verts[0], Vertex::new(5.0, 0.0, 0.0));
        assert!((s.area() - 100.0).abs() < 1e-9);
        let c = Contour::circle(0.0, 0.0, 5.0).starting_inside(0, 0.5);
        assert!((c.verts[0].x).abs() < 1e-9 && (c.verts[0].y - 5.0).abs() < 1e-9);
        assert!((c.area() - PI * 25.0).abs() < 1e-6);
    }
}
