//! The triangles of a body: for the pictures, for the outline of a part that has no flat side, and
//! to measure how thick a part is behind a face.

use crate::Shape;
use crate::geom::{Contour, Vertex};
use crate::model::{Body, V3, cross, dot, sub, turn, unit};
use crate::solid::{P, View};
use crate::work::each;
use base64::{Engine, prelude::BASE64_STANDARD};
use i_overlay::core::fill_rule::FillRule;
use i_overlay::float::simplify::SimplifyShape;
use serde::Serialize;
use std::collections::HashMap;

/// A chord this close to a known circle is a piece of it (mm). The triangles are asked for with
/// half of that (kerf-onshape).
const ON_CIRCLE: f64 = 0.1;
/// Corners seen from one side are the same this near (mm).
const GRID: f64 = 1e-5;
/// With more edges than this an outline is put together from this many pieces.
const MANY: usize = 6000;
const PIECES: usize = 32;
/// Two thicknesses this close are one (mm).
const SAME: f64 = 0.02;

/// For the pictures, as packed numbers: with a large model plain ones would take the UI long to
/// read.
#[derive(Debug, Clone, Serialize)]
pub struct Triangles {
    /// Three `f32` a corner (mm), little-endian, base64. No two faces share one.
    pub points: String,
    /// Three `u32` a triangle: its corners. Base64 as well.
    pub corners: String,
    /// How many triangles there are up to the end of each face.
    pub ends: Vec<usize>,
    /// The ids of the faces, as in the cuts.
    pub faces: Vec<String>,
}

/// The triangles of a body, ready to look at from many sides.
pub(crate) struct Solid<'a> {
    body: &'a Body,
    tris: Vec<[V3; 3]>,
    /// Away from the material.
    out: Vec<V3>,
    face: &'a [usize],
    tree: Tree,
}

impl<'a> Solid<'a> {
    pub fn of(body: &'a Body) -> Option<Self> {
        let m = body.mesh.as_ref()?;
        let tris: Vec<[V3; 3]> = (0..m.tris.len()).map(|t| m.corners(t)).collect();
        Some(Solid {
            body,
            out: (tris.iter())
                .map(|t| unit(turn(t)).unwrap_or_default())
                .collect(),
            tree: Tree::of(&tris),
            tris,
            face: &m.face,
        })
    }

    pub fn triangles(&self) -> Triangles {
        let m = self.body.mesh.as_ref();
        let pack = |bytes: Vec<u8>| BASE64_STANDARD.encode(bytes);
        let points = m.map_or(&[][..], |m| &m.points);
        let tris = m.map_or(&[][..], |m| &m.tris);
        Triangles {
            points: pack(
                (points.iter().flatten())
                    .flat_map(|c| (*c as f32).to_le_bytes())
                    .collect(),
            ),
            corners: pack(
                (tris.iter().flatten())
                    .flat_map(|i| (*i as u32).to_le_bytes())
                    .collect(),
            ),
            ends: (0..self.body.faces.len())
                .map(|f| self.face.partition_point(|g| *g <= f))
                .collect(),
            faces: self.body.faces.iter().map(|f| f.id.clone()).collect(),
        }
    }

    fn of_face(&self, face: usize) -> std::ops::Range<usize> {
        self.face.partition_point(|f| *f < face)..self.face.partition_point(|f| *f <= face)
    }

    /// The side of a face that is out.
    pub fn out(&self, face: usize) -> Option<V3> {
        self.of_face(face).next().map(|t| self.out[t])
    }

    /// Whether a cylinder is round outwards, like a shaft and not like a hole.
    pub fn round_out(&self, face: usize, origin: V3, axis: V3) -> Option<bool> {
        let t = self.of_face(face).next()?;
        let to = sub(self.tris[t][0], origin);
        let along = dot(to, axis);
        let from_axis: V3 = std::array::from_fn(|i| to[i] - axis[i] * along);
        Some(dot(self.out[t], from_axis) > 0.0)
    }

    /// From a point on the rim of a face into it.
    pub fn way_into(&self, face: usize, from: V3) -> Option<V3> {
        self.of_face(face)
            .map(|t| {
                let p = &self.tris[t];
                let at: V3 = std::array::from_fn(|i| (p[0][i] + p[1][i] + p[2][i]) / 3.0);
                (beside(from, p), sub(at, from))
            })
            .min_by(|a, b| a.0.total_cmp(&b.0))
            .map(|n| n.1)
    }

    pub fn volume(&self) -> f64 {
        // From a corner of the body, not from far away.
        let o = self.tris.first().map_or([0.0; 3], |t| t[0]);
        (self.tris.iter())
            .map(|t| {
                let [a, b, c] = t.map(|p| sub(p, o));
                dot(a, cross(b, c)) / 6.0
            })
            .sum()
    }

    /// How far the body reaches along the view.
    pub fn depth(&self, view: &View) -> f64 {
        let (lo, hi) = (self.tris.iter().flatten())
            .map(|p| view.height(*p))
            .fold((f64::INFINITY, f64::NEG_INFINITY), |(lo, hi), h| {
                (lo.min(h), hi.max(h))
            });
        hi - lo
    }

    /// The outermost rim seen in the view, of the body or of one face, with the holes one can look
    /// through. Rims on one of the `circles` become arcs again.
    pub fn outline(&self, view: &View, face: Option<usize>, circles: &[(P, f64)]) -> Option<Shape> {
        let which = face.map_or(0..self.tris.len(), |f| self.of_face(f));
        // On a grid, so a corner two triangles share is the same for both.
        let seen: Vec<(i128, [Cell; 3])> = (which.into_iter())
            .map(|t| {
                let p @ [a, b, c] = self.tris[t].map(|p| {
                    let (x, y) = view.at(p);
                    ((x / GRID).round() as i64, (y / GRID).round() as i64)
                });
                let way = |a: i64, b: i64| i128::from(a) - i128::from(b);
                let twice = way(b.0, a.0) * way(c.1, a.1) - way(b.1, a.1) * way(c.0, a.0);
                (twice, p)
            })
            .filter(|(twice, _)| *twice != 0)
            .collect();
        // Of a closed body the half that looks here covers all of it.
        let sum: i128 = seen.iter().map(|t| t.0).sum();
        let all: i128 = seen.iter().map(|t| t.0.abs()).sum();
        let closed = face.is_none() && sum.abs() < all / 10_000;
        let covers: Vec<[Cell; 3]> = (seen.into_iter())
            .filter(|(twice, _)| !closed || *twice > 0)
            .map(|(twice, [a, b, c])| if twice < 0 { [a, c, b] } else { [a, b, c] })
            .collect();
        let whole = together(&covers)?;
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
    fn look(&self, of: impl Iterator<Item = usize>, n: V3) -> Vec<(f64, Vec<(f64, bool)>)> {
        let mut own: Vec<(usize, f64)> = of
            .map(|t| {
                let c = turn(&self.tris[t]);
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
        let from = |t: usize, w: [f64; 3]| {
            let p = &self.tris[t];
            let at: V3 = std::array::from_fn(|i| (0..3).map(|k| p[k][i] * w[k]).sum::<f64>());
            let mut on_the_way = vec![];
            self.tree.along(at, inward, &mut |o| {
                if let Some(d) = hit(at, inward, &self.tris[o]).filter(|d| *d > 0.01) {
                    on_the_way.push((d, dot(self.out[o], n) < -0.9999));
                }
            });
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
        for (weight, way) in self.look(self.of_face(face), n) {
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
        let up = (0..self.tris.len()).filter(|t| dot(self.out[*t], view.n) > 0.9999);
        let looked = self.look(up, view.n);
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

/// How far a point is from the rim of a triangle.
fn beside(p: V3, tri: &[V3; 3]) -> f64 {
    (0..3)
        .map(|i| {
            let (a, d) = (tri[i], sub(tri[(i + 1) % 3], tri[i]));
            let t = (dot(sub(p, a), d) / dot(d, d).max(1e-12)).clamp(0.0, 1.0);
            let off: V3 = std::array::from_fn(|k| p[k] - a[k] - d[k] * t);
            dot(off, off).sqrt()
        })
        .fold(f64::INFINITY, f64::min)
}

/// Boxes round the triangles, halved again and again, so a ray meets few of them.
struct Tree {
    /// Lowest and highest corner; a leaf holds the triangles `from..to` of `order`, any other
    /// box the two after it: the next one and the one at `to`.
    boxes: Vec<(V3, V3, Node)>,
    order: Vec<usize>,
}
enum Node {
    Leaf(usize, usize),
    Two(usize),
}

impl Tree {
    fn of(tris: &[[V3; 3]]) -> Tree {
        let mut t = Tree {
            boxes: vec![],
            order: (0..tris.len()).collect(),
        };
        if !tris.is_empty() {
            t.split(tris, 0, tris.len());
        }
        t
    }

    fn split(&mut self, tris: &[[V3; 3]], from: usize, to: usize) {
        let (mut lo, mut hi) = ([f64::INFINITY; 3], [f64::NEG_INFINITY; 3]);
        for p in self.order[from..to].iter().flat_map(|t| &tris[*t]) {
            for k in 0..3 {
                lo[k] = lo[k].min(p[k]);
                hi[k] = hi[k].max(p[k]);
            }
        }
        let me = self.boxes.len();
        self.boxes.push((lo, hi, Node::Leaf(from, to)));
        if to - from <= 8 {
            return;
        }
        let wide = |k: usize| hi[k] - lo[k];
        let k = (0..3).fold(0, |a, b| if wide(b) > wide(a) { b } else { a });
        let middle = |t: &usize| tris[*t].iter().map(|p| p[k]).sum::<f64>();
        let half = (to - from) / 2;
        self.order[from..to].select_nth_unstable_by(half, |a, b| middle(a).total_cmp(&middle(b)));
        self.split(tris, from, from + half);
        self.boxes[me].2 = Node::Two(self.boxes.len());
        self.split(tris, from + half, to);
    }

    /// The triangles whose box the ray meets.
    fn along(&self, at: V3, d: V3, found: &mut impl FnMut(usize)) {
        let mut open = if self.boxes.is_empty() {
            vec![]
        } else {
            vec![0]
        };
        while let Some(i) = open.pop() {
            let (lo, hi, node) = &self.boxes[i];
            let (mut near, mut far) = (0.0f64, f64::INFINITY);
            for k in 0..3 {
                // A little wider, so nothing on its rim is missed.
                let (l, h) = (lo[k] - 1e-6 - at[k], hi[k] + 1e-6 - at[k]);
                if d[k].abs() < 1e-12 {
                    if l > 0.0 || h < 0.0 {
                        far = -1.0;
                    }
                    continue;
                }
                let (a, b) = (l / d[k], h / d[k]);
                near = near.max(a.min(b));
                far = far.min(a.max(b));
            }
            if near > far {
                continue;
            }
            match node {
                Node::Leaf(from, to) => self.order[*from..*to].iter().for_each(|t| found(*t)),
                Node::Two(other) => open.extend([i + 1, *other]),
            }
        }
    }
}

type Rings = Vec<Vec<[f64; 2]>>;

/// What the triangles cover, all of them counter-clockwise: the outline of the largest piece and
/// the holes in it.
fn together(tris: &[[Cell; 3]]) -> Option<Rings> {
    let area = |r: &Vec<[f64; 2]>| {
        let n = r.len();
        let twice = |i: usize| r[i][0] * r[(i + 1) % n][1] - r[(i + 1) % n][0] * r[i][1];
        (0..n).map(twice).sum::<f64>().abs() / 2.0
    };
    // The largest, and how much lies beside it.
    let largest = |rims: Rings| {
        let all = rims.simplify_shape(FillRule::NonZero);
        let sum: f64 = all.iter().filter_map(|s| s.first()).map(area).sum();
        let whole = (all.into_iter())
            .filter(|s| !s.is_empty())
            .max_by(|a, b| area(&a[0]).total_cmp(&area(&b[0])))?;
        let beside = sum - area(&whole[0]);
        Some((whole, beside))
    };
    let at_once = rims(tris);
    if at_once.iter().map(Vec::len).sum::<usize>() < MANY {
        return Some(largest(at_once)?.0);
    }
    // Each edge is held against all it crosses, and seen from the side a large body has thousands
    // behind each other. So a few at a time, and then what they cover.
    let some: Vec<&[[Cell; 3]]> = tris.chunks(tris.len().div_ceil(PIECES)).collect();
    let pieces = each(&some, |t| rims(t).simplify_shape(FillRule::NonZero));
    let on_grid = |p: [f64; 2]| p.map(|c| (c / GRID).round() * GRID);
    let pieces = (pieces.into_iter().flatten().flatten())
        .map(|r| r.into_iter().map(on_grid).collect())
        .collect();
    let (whole, beside) = largest(pieces)?;
    // A body hangs together: if this does not, a crack between two pieces is to blame.
    if beside < 1e-6 * area(&whole[0]) {
        return Some(whole);
    }
    Some(largest(at_once)?.0)
}

/// A place on a grid of [`GRID`].
type Cell = (i64, i64);

/// What lies round the triangles, all of them counter-clockwise. Where two meet, one goes along the
/// edge one way and the other back: that says nothing about what they cover together, and what is
/// left has as many turns round each place as there are triangles over it. Of a large body that is
/// a few hundred edges instead of a hundred thousand triangles over each other.
fn rims(tris: &[[Cell; 3]]) -> Rings {
    let mut edges: HashMap<(Cell, Cell), i32> = HashMap::new();
    for &[a, b, c] in tris {
        for (a, b) in [(a, b), (b, c), (c, a)] {
            if a < b {
                *edges.entry((a, b)).or_default() += 1;
            } else {
                *edges.entry((b, a)).or_default() -= 1;
            }
        }
    }
    // Sorted, so the same body gives the same outline each time.
    let mut left: Vec<(Cell, Cell)> = (edges.into_iter())
        .flat_map(|((a, b), n)| {
            let e = if n > 0 { (a, b) } else { (b, a) };
            std::iter::repeat_n(e, n.unsigned_abs() as usize)
        })
        .collect();
    left.sort_unstable();
    let mut on: HashMap<Cell, Vec<Cell>> = HashMap::new();
    for (a, b) in &left {
        on.entry(*a).or_default().push(*b);
    }
    // As many edges end in a corner as begin there, so each way leads back to its start.
    let mut out = vec![];
    for (start, _) in left {
        let mut ring = vec![];
        let mut at = start;
        while let Some(next) = on.get_mut(&at).and_then(Vec::pop) {
            ring.push([at.0 as f64 * GRID, at.1 as f64 * GRID]);
            at = next;
            if at == start {
                break;
            }
        }
        if ring.len() > 2 {
            out.push(ring);
        }
    }
    out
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
