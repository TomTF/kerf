//! The triangles Onshape makes of its bodies ("tessellated faces"): for the pictures, for the
//! outline of a part that has no flat side, and to measure how thick a part is behind a face.

use crate::Shape;
use crate::geom::{Contour, Vertex};
use crate::solid::{P, V3, View, cross, dot, list, point, sub, unit};
use i_overlay::core::fill_rule::FillRule;
use i_overlay::float::simplify::SimplifyShape;
use serde::Serialize;
use serde_json::Value;

/// A chord this close to a known circle is a piece of it (mm). The triangles are asked for with
/// half of that (kerf-onshape).
const ON_CIRCLE: f64 = 0.1;
/// Two thicknesses this close are one (mm).
const SAME: f64 = 0.02;

struct Tri {
    p: [V3; 3],
    /// Away from the material.
    n: V3,
    face: usize,
}

pub(crate) struct Mesh {
    tris: Vec<Tri>,
    faces: Vec<String>,
}

/// For the pictures: nine numbers a triangle (mm), and which of `faces` each belongs to.
#[derive(Debug, Clone, Serialize)]
pub struct Triangles {
    pub points: Vec<f64>,
    pub face: Vec<usize>,
    /// Onshape's ids, as in the cuts.
    pub faces: Vec<String>,
}

impl Mesh {
    /// `shared`: the points of all bodies, for an answer that only numbers them.
    pub fn of(body: &Value, shared: &[Value]) -> Option<Mesh> {
        let own = list(&body["facetPoints"]);
        let pool = if own.is_empty() { shared } else { own };
        let (mut tris, mut faces) = (vec![], vec![]);
        for f in list(&body["faces"]) {
            let face = faces.len();
            faces.push(f["id"].as_str().unwrap_or_default().to_owned());
            for t in list(&f["facets"]) {
                let mut p: Vec<V3> = list(&t["vertices"]).iter().filter_map(point).collect();
                if p.is_empty() {
                    p = (list(&t["indices"]).iter())
                        .filter_map(|i| point(pool.get(usize::try_from(i.as_u64()?).ok()?)?))
                        .collect();
                }
                let Ok(mut p) = <[V3; 3]>::try_from(p) else {
                    continue;
                };
                let Some(turn) = unit(cross(sub(p[1], p[0]), sub(p[2], p[0]))) else {
                    continue;
                };
                // Onshape says which side is out; without that the way round does.
                let out = point(&t["normal"]).is_none_or(|n| dot(n, turn) >= 0.0);
                let n = if out { turn } else { turn.map(|c| -c) };
                // Counter-clockwise from outside, for the pictures.
                if !out {
                    p.swap(1, 2);
                }
                tris.push(Tri { p, n, face });
            }
        }
        (!tris.is_empty()).then_some(Mesh { tris, faces })
    }

    pub fn triangles(&self) -> Triangles {
        let round = |c: f64| (c * 1000.0).round() / 1000.0;
        Triangles {
            points: (self.tris.iter())
                .flat_map(|t| t.p.into_iter().flatten().map(round))
                .collect(),
            face: self.tris.iter().map(|t| t.face).collect(),
            faces: self.faces.clone(),
        }
    }

    pub fn face(&self, id: &str) -> Option<usize> {
        self.faces.iter().position(|f| f == id)
    }

    /// The side of a face that is out.
    pub fn out(&self, face: usize) -> Option<V3> {
        self.tris.iter().find(|t| t.face == face).map(|t| t.n)
    }

    /// How far the body reaches along the view.
    pub fn depth(&self, view: &View) -> f64 {
        let (lo, hi) = (self.tris.iter())
            .flat_map(|t| t.p)
            .map(|p| view.height(p))
            .fold((f64::INFINITY, f64::NEG_INFINITY), |(lo, hi), h| {
                (lo.min(h), hi.max(h))
            });
        hi - lo
    }

    /// The outermost rim seen in the view, of the body or of one face, with the holes one can look
    /// through. Rims on one of the `circles` become arcs again.
    pub fn outline(&self, view: &View, face: Option<usize>, circles: &[(P, f64)]) -> Option<Shape> {
        let flat: Vec<Vec<[f64; 2]>> = (self.tris.iter())
            .filter(|t| face.is_none_or(|f| f == t.face))
            .filter_map(|t| {
                let [a, b, c] = t.p.map(|p| view.at(p));
                let twice = (b.0 - a.0) * (c.1 - a.1) - (b.1 - a.1) * (c.0 - a.0);
                let (b, c) = if twice < 0.0 { (c, b) } else { (b, c) };
                (twice.abs() > 1e-9).then(|| vec![a.into(), b.into(), c.into()])
            })
            .collect();
        let area = |r: &Vec<[f64; 2]>| {
            let n = r.len();
            (0..n)
                .map(|i| r[i][0] * r[(i + 1) % n][1] - r[(i + 1) % n][0] * r[i][1])
                .sum::<f64>()
                / 2.0
        };
        let whole = flat
            .simplify_shape(FillRule::NonZero)
            .into_iter()
            .filter(|s| !s.is_empty())
            .max_by(|a, b| area(&a[0]).abs().total_cmp(&area(&b[0]).abs()))?;
        let mut rims = whole
            .iter()
            .map(|r| rounded(r, circles).simplified(0.002).with_ccw(true));
        let outer = rims.next()?;
        // Between two faces the triangles can leave a crack.
        let holes = rims
            .filter(|h| h.area().abs() > 0.02 * h.length())
            .collect();
        (outer.area().abs() > 1e-6).then_some(Shape { outer, holes })
    }

    /// Looks into the body from places on the triangles `of`: for each its weight and what lies
    /// on the way, nearest first, with whether it leaves the body there straight.
    fn look(&self, of: impl Fn(&Tri) -> bool, n: V3) -> Vec<(f64, Vec<(f64, bool)>)> {
        let mut own: Vec<(&Tri, f64)> = (self.tris.iter())
            .filter(|t| of(t))
            .map(|t| {
                let c = cross(sub(t.p[1], t.p[0]), sub(t.p[2], t.p[0]));
                (t, dot(c, c).sqrt())
            })
            .collect();
        own.sort_by(|a, b| b.1.total_cmp(&a.1));
        own.truncate(24);
        // Within each triangle its middle and three places towards the corners.
        let places = [
            [1.0 / 3.0; 3],
            [0.7, 0.2, 0.1],
            [0.1, 0.7, 0.2],
            [0.2, 0.1, 0.7],
        ];
        let inward = n.map(|c| -c);
        let from = |t: &Tri, w: [f64; 3]| {
            let at: V3 = std::array::from_fn(|i| (0..3).map(|k| t.p[k][i] * w[k]).sum::<f64>());
            let mut on_the_way: Vec<(f64, bool)> = (self.tris.iter())
                .filter_map(|o| Some((hit(at, inward, &o.p)?, dot(o.n, n) < -0.9999)))
                .filter(|(d, _)| *d > 0.01)
                .collect();
            on_the_way.sort_by(|a, b| a.0.total_cmp(&b.0));
            on_the_way.dedup_by(|b, a| b.0 - a.0 < SAME);
            on_the_way
        };
        (own.into_iter())
            .flat_map(|(t, weight)| places.map(|w| (weight, from(t, w))))
            .collect()
    }

    /// How thick the part is behind a flat face with `n` out: where most of it has a parallel face
    /// opposite, at the same distance.
    pub fn thickness(&self, face: usize, n: V3) -> Option<f64> {
        let (mut found, mut all): (Vec<(f64, f64)>, f64) = (vec![], 0.0);
        for (weight, way) in self.look(|t| t.face == face, n) {
            all += weight;
            let Some((d, _)) = way.first().filter(|w| w.1) else {
                continue;
            };
            match found.iter_mut().find(|(f, _)| (*f - d).abs() < SAME) {
                Some(f) => f.1 += weight,
                None => found.push((*d, weight)),
            }
        }
        let (d, weight) = found.into_iter().max_by(|a, b| a.1.total_cmp(&b.1))?;
        (weight > all / 2.0).then_some(d)
    }

    /// Whether there is room inside, seen along the view: a tube, not a sheet.
    pub fn hollow(&self, view: &View) -> bool {
        let looked = self.look(|t| dot(t.n, view.n) > 0.9999, view.n);
        let sum = |many: usize| -> f64 {
            (looked.iter())
                .filter(|(_, way)| way.len() > many)
                .map(|l| l.0)
                .sum()
        };
        // A hole drilled in from the side is no such room.
        sum(1) > sum(0) / 4.0
    }
}

/// How far along `d` from `at` the triangle is hit.
fn hit(at: V3, d: V3, p: &[V3; 3]) -> Option<f64> {
    let (e, f) = (sub(p[1], p[0]), sub(p[2], p[0]));
    let h = cross(d, f);
    let det = dot(e, h);
    if det.abs() < 1e-12 {
        return None;
    }
    let s = sub(at, p[0]);
    let u = dot(s, h) / det;
    let q = cross(s, e);
    let v = dot(d, q) / det;
    (u >= -1e-9 && v >= -1e-9 && u + v <= 1.0 + 1e-9).then(|| dot(f, q) / det)
}

/// The rim with its chords on known circles as arcs: cut smoothly, and a round hole is seen as one.
fn rounded(rim: &[[f64; 2]], circles: &[(P, f64)]) -> Contour {
    let n = rim.len();
    let on = |i: usize| -> Option<usize> {
        let (a, b) = (rim[i], rim[(i + 1) % n]);
        circles.iter().position(|(c, r)| {
            let far = |p: [f64; 2]| (p[0] - c.0).hypot(p[1] - c.1);
            let mid = [(a[0] + b[0]) / 2.0, (a[1] + b[1]) / 2.0];
            (far(a) - r).abs() < SAME && (far(b) - r).abs() < SAME && r - far(mid) < ON_CIRCLE
        })
    };
    let which: Vec<Option<usize>> = (0..n).map(on).collect();
    if let Some(k) = which[0].filter(|_| n > 5 && which.iter().all(|w| *w == which[0])) {
        let ((x, y), r) = circles[k];
        return Contour::circle(x, y, r);
    }
    // Begin where one piece ends and another starts.
    let first = (0..n)
        .find(|&i| which[i].is_none() || which[i] != which[(i + n - 1) % n])
        .unwrap_or(0);
    let mut verts = vec![];
    let mut i = 0;
    while i < n {
        let at = |i: usize| rim[(first + i) % n];
        let Some(k) = which[(first + i) % n] else {
            verts.push(Vertex::new(at(i)[0], at(i)[1], 0.0));
            i += 1;
            continue;
        };
        let c = circles[k].0;
        let turn = |a: [f64; 2], b: [f64; 2]| {
            let (p, q) = ((a[0] - c.0, a[1] - c.1), (b[0] - c.0, b[1] - c.1));
            (p.0 * q.1 - p.1 * q.0).atan2(p.0 * q.0 + p.1 * q.1)
        };
        // As far as it stays on the circle, in arcs of less than a half circle.
        let (from, mut sweep) = (i, 0.0);
        while i < n && which[(first + i) % n] == Some(k) && f64::abs(sweep) < 2.5 {
            sweep += turn(at(i), at(i + 1));
            i += 1;
        }
        verts.push(Vertex::new(at(from)[0], at(from)[1], (sweep / 4.0).tan()));
    }
    Contour { verts }
}
