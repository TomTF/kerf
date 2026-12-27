//! Lines, arcs and circles through the points of an edge.

use crate::P2;
use crate::marks::{cross, dist2, sub};
use serde::Serialize;

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum Seg {
    Line {
        a: P2,
        b: P2,
    },
    /// From `a` to `b` around `c`.
    Arc {
        a: P2,
        b: P2,
        c: P2,
        r: f64,
        ccw: bool,
    },
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum Edge {
    Circle { c: P2, r: f64, off: f64 },
    Path { segs: Vec<Seg>, off: f64 },
}

/// How far points may lie off (mm), and over what length errors hang together.
const LOOSE: f64 = 0.15;
/// The same where a hand drew the line and its shake is not meant.
const CALM: f64 = 0.45;
const TIED: f64 = 4.0;
/// What one more line or arc costs.
const LINE: f64 = 12.0;
const ARC: f64 = 17.0;

/// Running sums over the points, for fits between any two of them.
struct Sums(Vec<[f64; 10]>);

impl Sums {
    fn new(p: &[P2]) -> Sums {
        let mut s = vec![[0.0; 10]];
        for q in p {
            let (x, y) = (q[0], q[1]);
            let z = x * x + y * y;
            let l = s[s.len() - 1];
            let add = [1.0, x, y, x * x, x * y, y * y, x * z, y * z, z, z * z];
            s.push(std::array::from_fn(|i| l[i] + add[i]));
        }
        Sums(s)
    }
    fn of(&self, i: usize, k: usize) -> [f64; 10] {
        std::array::from_fn(|c| self.0[k][c] - self.0[i][c])
    }
    /// Middle, direction and sum of squares off the line.
    fn line(&self, i: usize, k: usize) -> (P2, P2, f64) {
        let s = self.of(i, k);
        let n = s[0];
        let m = [s[1] / n, s[2] / n];
        let (xx, xy, yy) = (
            s[3] - n * m[0] * m[0],
            s[4] - n * m[0] * m[1],
            s[5] - n * m[1] * m[1],
        );
        let a = 0.5 * f64::atan2(2.0 * xy, xx - yy);
        let d = [a.cos(), a.sin()];
        let e = xx * d[1] * d[1] - 2.0 * xy * d[0] * d[1] + yy * d[0] * d[0];
        (m, d, e.max(0.0))
    }
    /// Centre, radius and sum of squares off the circle.
    fn circle(&self, i: usize, k: usize) -> Option<(P2, f64, f64)> {
        let s = self.of(i, k);
        let n = s[0];
        let (mx, my, mz) = (s[1] / n, s[2] / n, s[8] / n);
        let (xx, xy, yy) = (s[3] - n * mx * mx, s[4] - n * mx * my, s[5] - n * my * my);
        let (xz, yz, zz) = (s[6] - n * mx * mz, s[7] - n * my * mz, s[9] - n * mz * mz);
        let det = xx * yy - xy * xy;
        if det < 1e-9 {
            return None;
        }
        let a = (xz * yy - yz * xy) / det;
        let b = (yz * xx - xz * xy) / det;
        let c = [a / 2.0, b / 2.0];
        let r2 = mz - a * mx - b * my + c[0] * c[0] + c[1] * c[1];
        if r2 <= 0.0 {
            return None;
        }
        let e = (zz - a * xz - b * yz).max(0.0) / (4.0 * r2);
        Some((c, r2.sqrt(), e))
    }
}

pub fn edge(pts: &[P2]) -> Edge {
    fitted(pts, LOOSE)
}

/// The same with the shake of a hand taken out: fewer and longer lines and arcs.
pub fn calm(pts: &[P2]) -> Edge {
    let n = pts.len();
    let round: f64 = (0..n).map(|i| dist2(pts[i], pts[(i + 1) % n]).sqrt()).sum();
    // In something small less of it is shake.
    fitted(pts, (0.006 * round).clamp(LOOSE, CALM))
}

fn fitted(pts: &[P2], loose: f64) -> Edge {
    let n = pts.len();
    let mid = [
        pts.iter().map(|p| p[0]).sum::<f64>() / n as f64,
        pts.iter().map(|p| p[1]).sum::<f64>() / n as f64,
    ];
    let p: Vec<P2> = pts.iter().map(|q| sub(*q, mid)).collect();
    let all = Sums::new(&p);
    if let Some((c, r, e)) = all.circle(0, n) {
        let off = (e / n as f64).sqrt();
        let most = p
            .iter()
            .map(|q| (dist2(*q, c).sqrt() - r).abs())
            .fold(0f64, f64::max);
        if off < 0.2f64.max(0.012 * r).min(0.6) && most < 1f64.max(0.05 * r).min(2.0) {
            return Edge::Circle {
                c: [c[0] + mid[0], c[1] + mid[1]],
                r,
                off,
            };
        }
    }
    // A first round from anywhere, then again from a joint it found.
    let first = split(&p, loose);
    let from = first.first().map_or(0, |s| s.1);
    let mut q = p[from..].to_vec();
    q.extend_from_slice(&p[..from]);
    let runs = split(&q, loose);
    let sums = Sums::new(&q);
    let (segs, off) = join(&q, &sums, &runs);
    let back = |a: P2| [a[0] + mid[0], a[1] + mid[1]];
    Edge::Path {
        segs: segs
            .into_iter()
            .map(|s| match s {
                Seg::Line { a, b } => Seg::Line {
                    a: back(a),
                    b: back(b),
                },
                Seg::Arc { a, b, c, r, ccw } => Seg::Arc {
                    a: back(a),
                    b: back(b),
                    c: back(c),
                    r,
                    ccw,
                },
            })
            .collect(),
        off,
    }
}

/// Fewest and best lines and arcs through the points: from, to, arc.
fn split(p: &[P2], loose: f64) -> Vec<(usize, usize, bool)> {
    let n = p.len();
    let sums = Sums::new(p);
    let per = (n / 420).max(1);
    let mut node: Vec<usize> = (0..n).step_by(per).collect();
    node.push(n);
    let len: f64 = (0..n).map(|i| dist2(p[i], p[(i + 1) % n]).sqrt()).sum();
    let weight = len / n as f64 / TIED / (loose * loose);
    let m = node.len();
    let mut best = vec![(f64::MAX, 0usize, false); m];
    best[0].0 = 0.0;
    for k in 1..m {
        for i in 0..k {
            if node[k] - node[i] < 4 {
                continue;
            }
            let (_, _, e) = sums.line(node[i], node[k]);
            let c = best[i].0 + LINE + e * weight;
            if c < best[k].0 {
                best[k] = (c, i, false);
            }
            if node[k] - node[i] >= 8
                && let Some((c, r, e)) = sums.circle(node[i], node[k])
                && (0.8..3000.0).contains(&r)
            {
                let cost = best[i].0 + ARC + e * weight;
                if cost < best[k].0 && turn(&p[node[i]..node[k]], c) < 6.0 {
                    best[k] = (cost, i, true);
                }
            }
        }
    }
    let mut out = Vec::new();
    let mut k = m - 1;
    while k > 0 {
        let (_, i, arc) = best[k];
        out.push((node[i], node[k], arc));
        k = i;
    }
    out.reverse();
    out
}

/// How far round the centre the points go (radians).
fn turn(p: &[P2], c: P2) -> f64 {
    let q = [0, p.len() / 3, p.len() * 2 / 3, p.len() - 1].map(|i| sub(p[i], c));
    (0..3)
        .map(|i| cross(q[i], q[i + 1]).atan2(q[i][0] * q[i + 1][0] + q[i][1] * q[i + 1][1]))
        .sum::<f64>()
        .abs()
}

#[derive(Clone, Copy)]
enum Shape {
    Line(P2, P2),
    Circle(P2, f64, bool),
}

/// Lets the pieces meet: lines where they cross, a round corner so that it touches its sides.
fn join(p: &[P2], sums: &Sums, runs: &[(usize, usize, bool)]) -> (Vec<Seg>, f64) {
    let mut e = 0.0;
    let shapes: Vec<Shape> = runs
        .iter()
        .map(|&(i, k, arc)| {
            // The ends lie in the soft corner between two pieces: they do not count.
            let trim = ((k - i) / 10).min(6);
            let (i, k) = (i + trim, k - trim);
            if arc && let Some((c, r, s)) = sums.circle(i, k) {
                e += s;
                let (a, b) = (sub(p[i], c), sub(p[(i + k) / 2], c));
                return Shape::Circle(c, r, cross(a, b) > 0.0);
            }
            let (m, d, s) = sums.line(i, k);
            e += s;
            let way = sub(p[k - 1], p[i]);
            let d = if way[0] * d[0] + way[1] * d[1] < 0.0 {
                [-d[0], -d[1]]
            } else {
                d
            };
            Shape::Line(m, d)
        })
        .collect();
    let n = runs.len();
    let mut shapes = shapes;
    // Round corners between two lines touch both.
    for i in 0..n {
        if n < 3 {
            break;
        }
        let (a, c, b) = (shapes[(i + n - 1) % n], shapes[i], shapes[(i + 1) % n]);
        let (Shape::Line(pa, da), Shape::Circle(_, r, ccw), Shape::Line(pb, db)) = (a, c, b) else {
            continue;
        };
        let bend = cross(da, db).atan2(da[0] * db[0] + da[1] * db[1]);
        let (i0, k0, _) = runs[i];
        let swept = turn(
            &p[i0..k0],
            if let Shape::Circle(c, _, _) = c {
                c
            } else {
                [0.0; 2]
            },
        );
        if (bend > 0.0) != ccw && bend.abs() < 3.0
            || (bend.abs() - swept).abs() > 0.45
            || bend.abs() < 0.1
        {
            continue;
        }
        let side = if ccw { 1.0 } else { -1.0 };
        let shift = |q: P2, d: P2, r: f64| [q[0] - d[1] * side * r, q[1] + d[0] * side * r];
        if bend.abs() > 3.0 {
            // The round end of a slot: as wide as its sides are apart.
            let gap = cross(da, sub(pb, pa)).abs();
            let (m, _, _) = (shift(pa, da, gap / 2.0), 0, 0);
            if let Shape::Circle(c, _, _) = c {
                let t = (c[0] - m[0]) * da[0] + (c[1] - m[1]) * da[1];
                let c = [m[0] + da[0] * t, m[1] + da[1] * t];
                if (gap / 2.0 - r).abs() < 0.2 * r {
                    shapes[i] = Shape::Circle(c, gap / 2.0, ccw);
                }
            }
            continue;
        }
        // The radius that fits best with both sides touched.
        let fits = |r: f64| {
            let c = cross_at(shift(pa, da, r), da, shift(pb, db, r), db)?;
            let s: f64 = p[i0..k0]
                .iter()
                .map(|q| (dist2(*q, c).sqrt() - r).powi(2))
                .sum();
            Some((s, c))
        };
        let mut best = (f64::MAX, r, [0.0; 2]);
        for k in -40..=40 {
            let r = r * (1.0 + f64::from(k) * 0.01);
            if let Some((s, c)) = fits(r)
                && s < best.0
            {
                best = (s, r, c);
            }
        }
        // Only where it still lies on the points.
        if (best.0 / (k0 - i0) as f64).sqrt() < 0.4 {
            shapes[i] = Shape::Circle(best.2, best.1, ccw);
        }
    }
    let at: Vec<P2> = (0..n)
        .map(|i| {
            let near = p[runs[i].0 % p.len()];
            corner(shapes[(i + n - 1) % n], shapes[i], near)
        })
        .collect();
    let segs = (0..n)
        .map(|i| {
            let (a, b) = (at[i], at[(i + 1) % n]);
            match shapes[i] {
                Shape::Line(..) => Seg::Line { a, b },
                Shape::Circle(c, r, ccw) => {
                    let (i, k, _) = runs[i];
                    match through(a, b, p[(i + k) / 2], (c, r, ccw)) {
                        // A tiny curl is no shape, just a corner with a stray point.
                        Some((c, r, ccw)) if r > 2.0 || sweep(a, b, c, ccw) < 4.0 => {
                            Seg::Arc { a, b, c, r, ccw }
                        }
                        _ => Seg::Line { a, b },
                    }
                }
            }
        })
        .collect();
    (segs, (e / p.len() as f64).sqrt())
}

fn cross_at(a: P2, da: P2, b: P2, db: P2) -> Option<P2> {
    let d = cross(da, db);
    if d.abs() < 1e-3 {
        return None;
    }
    let t = cross(sub(b, a), db) / d;
    Some([a[0] + da[0] * t, a[1] + da[1] * t])
}

fn foot(p: P2, m: P2, d: P2) -> P2 {
    let t = (p[0] - m[0]) * d[0] + (p[1] - m[1]) * d[1];
    [m[0] + d[0] * t, m[1] + d[1] * t]
}

/// The circle of an arc whose ends are moved: through both of them, and past the points between.
/// `None` if that makes another arc of it: then it was too short to be one.
fn through(a: P2, b: P2, by: P2, was: (P2, f64, bool)) -> Option<(P2, f64, bool)> {
    let (c, r, ccw) = was;
    let off = |q: P2| (dist2(q, c).sqrt() - r).abs();
    if off(a).max(off(b)) < 0.01 {
        return Some(was);
    }
    let v = sub(by, c);
    let l = (v[0] * v[0] + v[1] * v[1]).sqrt().max(1e-9);
    let m = [c[0] + v[0] / l * r, c[1] + v[1] / l * r];
    let (u, w) = (sub(b, a), sub(m, a));
    let d = 2.0 * cross(u, w);
    if d.abs() < 1e-6 {
        return None;
    }
    let (uu, ww) = (u[0] * u[0] + u[1] * u[1], w[0] * w[0] + w[1] * w[1]);
    let x = [(w[1] * uu - u[1] * ww) / d, (u[0] * ww - w[0] * uu) / d];
    let new = (x[0] * x[0] + x[1] * x[1]).sqrt();
    let same = (d < 0.0) == ccw && (0.6..1.7).contains(&(new / r));
    same.then_some(([a[0] + x[0], a[1] + x[1]], new, ccw))
}

/// How far an arc goes round (radians).
fn sweep(a: P2, b: P2, c: P2, ccw: bool) -> f64 {
    let (u, v) = (sub(a, c), sub(b, c));
    let turn = cross(u, v).atan2(u[0] * v[0] + u[1] * v[1]);
    (if ccw { turn } else { -turn }).rem_euclid(std::f64::consts::TAU)
}

fn on_circle(p: P2, c: P2, r: f64) -> P2 {
    let v = sub(p, c);
    let l = (v[0] * v[0] + v[1] * v[1]).sqrt().max(1e-9);
    [c[0] + v[0] / l * r, c[1] + v[1] / l * r]
}

fn between(a: P2, b: P2) -> P2 {
    [(a[0] + b[0]) / 2.0, (a[1] + b[1]) / 2.0]
}

/// How far from the points two pieces may meet (mm). Two that run nearly the same way cross
/// anywhere: there it has to be close.
const FAR: f64 = 2.5;
const CLOSE: f64 = 0.8;

/// Where two pieces meet, near the place the points say.
fn corner(a: Shape, b: Shape, near: P2) -> P2 {
    match (a, b) {
        (Shape::Line(p, d), Shape::Line(q, e)) => {
            let far = if cross(d, e).abs() > 0.35 { FAR } else { CLOSE };
            cross_at(p, d, q, e)
                .filter(|x| dist2(*x, near) < far * far)
                .unwrap_or_else(|| between(foot(near, p, d), foot(near, q, e)))
        }
        (Shape::Line(m, d), Shape::Circle(c, r, _))
        | (Shape::Circle(c, r, _), Shape::Line(m, d)) => {
            let f = foot(c, m, d);
            let h = dist2(f, c).sqrt();
            let close = |x: P2| {
                if dist2(x, near) < FAR * FAR {
                    x
                } else {
                    between(foot(near, m, d), on_circle(near, c, r))
                }
            };
            if h >= r * 0.995 {
                return close(f);
            }
            let l = (r * r - h * h).sqrt();
            let (x, y) = (
                [f[0] + d[0] * l, f[1] + d[1] * l],
                [f[0] - d[0] * l, f[1] - d[1] * l],
            );
            close(if dist2(x, near) < dist2(y, near) {
                x
            } else {
                y
            })
        }
        (Shape::Circle(c, r, _), Shape::Circle(e, s, _)) => {
            between(on_circle(near, c, r), on_circle(near, e, s))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_moved_arc_goes_through_its_ends_the_same_way_round() {
        // A quarter around the origin, one end pushed 0.5 mm outwards.
        let (a, b, by) = ([10.0, 0.0], [0.0, 10.5], [7.1, 7.1]);
        let (c, r, ccw) = through(a, b, by, ([0.0; 2], 10.0, true)).unwrap();
        assert!(ccw);
        for q in [a, b] {
            assert!((dist2(q, c).sqrt() - r).abs() < 1e-9);
        }
        let (c, r, ccw) = through(b, a, by, ([0.0; 2], 10.0, false)).unwrap();
        assert!(!ccw && (dist2(a, c).sqrt() - r).abs() < 1e-9);
        // Ends nearly together: no arc any more, and never most of a circle.
        assert!(through([1.0, 0.0], [1.05, 0.0], [1.0, 0.1], ([0.0; 2], 1.0, true)).is_none());
    }

    #[test]
    fn nearly_parallel_lines_meet_where_the_points_are() {
        let (a, b) = (
            Shape::Line([0.0, 0.0], [1.0, 0.0]),
            Shape::Line([10.0, 0.3], [0.9988, 0.05]),
        );
        let near = [9.0, 0.1];
        assert!(dist2(corner(a, b, near), near).sqrt() < CLOSE);
    }
}
