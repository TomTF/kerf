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
    pub fn union(&self, o: &BBox) -> BBox {
        BBox {
            min_x: self.min_x.min(o.min_x),
            min_y: self.min_y.min(o.min_y),
            max_x: self.max_x.max(o.max_x),
            max_y: self.max_y.max(o.max_y),
        }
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
            verts: p.iter_vertexes().map(|v| Vertex::new(v.x, v.y, v.bulge)).collect(),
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
            // Segment i→i+1 with bulge b becomes i+1→i with bulge −b, stored at i+1.
            let next = &self.verts[(i + 1) % n];
            let _ = next;
            let v = &self.verts[i];
            let prev_bulge = self.verts[(i + n - 1) % n].b;
            verts.push(Vertex::new(v.x, v.y, -prev_bulge));
        }
        Self { verts }
    }

    pub fn with_ccw(&self, ccw: bool) -> Self {
        if self.is_ccw() == ccw { self.clone() } else { self.reversed() }
    }

    pub fn bbox(&self) -> BBox {
        match self.to_pline().extents() {
            Some(e) => BBox { min_x: e.min_x, min_y: e.min_y, max_x: e.max_x, max_y: e.max_y },
            None => BBox { min_x: 0.0, min_y: 0.0, max_x: 0.0, max_y: 0.0 },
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
        self.to_pline().parallel_offset(d).iter().map(Contour::from_pline).collect()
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
        self.to_pline().winding_number(cavalier_contours::core::math::Vector2::new(x, y)) != 0
    }

    /// Starting at vertex `i`: the same contour with `i` first.
    pub fn starting_at(&self, i: usize) -> Self {
        let n = self.verts.len();
        Self { verts: (0..n).map(|k| self.verts[(i + k) % n]).collect() }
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
        let p = Vertex::new(c.0 + r * am.cos(), c.1 + r * am.sin(), (sweep * (1.0 - t) / 4.0).tan());
        let mut verts = vec![p];
        verts.extend((1..=n).map(|k| self.verts[(i + k) % n]));
        verts.last_mut().unwrap().b = (sweep * t / 4.0).tan();
        Self { verts }
    }
}

/// Centre and radius of the arc from `a` to `b` with `a.b` as bulge (≠ 0).
pub fn arc_center(a: Vertex, b: Vertex) -> ((f64, f64), f64) {
    let chord = (b.x - a.x).hypot(b.y - a.y);
    let sweep = 4.0 * a.b.atan();
    let r = chord / (2.0 * (sweep / 2.0).sin()).abs();
    // Midpoint, then along the chord's normal by the sagitta-complement.
    let (mx, my) = ((a.x + b.x) / 2.0, (a.y + b.y) / 2.0);
    let (ux, uy) = ((b.x - a.x) / chord, (b.y - a.y) / chord);
    // Distance from chord midpoint to centre, signed to the left for a CCW arc < 180°.
    let h = r * (sweep / 2.0).cos().abs() * if (sweep.abs() > PI) == (sweep > 0.0) { -1.0 } else { 1.0 };
    let (nx, ny) = (-uy, ux);
    let s = if sweep > 0.0 { 1.0 } else { -1.0 };
    ((mx + nx * h * s, my + ny * h * s), r)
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
        assert!((grown[0].area() - PI * 36.0).abs() < 1e-6, "{}", grown[0].area());
        assert!(Contour::circle(0.0, 0.0, 0.5).offset(1.0).is_empty());
        // Square grown by 1: rounded corners, area 100 + 4·10 + π.
        let s = square().offset(-1.0);
        assert!((s[0].area() - (140.0 + PI)).abs() < 1e-6);
    }

    #[test]
    fn arc_centre_and_tangents() {
        let c = Contour::circle(3.0, 4.0, 5.0);
        let ((cx, cy), r) = arc_center(c.verts[0], c.verts[1]);
        assert!((cx - 3.0).abs() < 1e-9 && (cy - 4.0).abs() < 1e-9 && (r - 5.0).abs() < 1e-9, "{cx} {cy} {r}");
        let (tx, ty) = start_tangent(&c, 0);
        assert!(tx.abs() < 1e-9 && (ty - 1.0).abs() < 1e-9, "CCW circle starts upwards at the right");
        let q = Contour { verts: vec![Vertex::new(0.0, 0.0, -0.4142135623730951), Vertex::new(1.0, 1.0, 0.0), Vertex::new(0.0, 1.0, 0.0)] };
        let ((cx, cy), _) = arc_center(q.verts[0], q.verts[1]);
        assert!((cx - 0.0).abs() < 1e-9 && (cy - 1.0).abs() < 1e-9, "CW quarter: {cx} {cy}");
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
