//! Surfaces by their formula, each over two parameters `u` and `v`. Seen from the side `u` to the
//! right and `v` up show, one looks at its outside.

use crate::curve::{CHORD, Frame, Path, add, closest, far, shares, sound, span, turn_of};
use kerf_cam::model::{V3, cross, dot, sub, unit};
use std::f64::consts::{FRAC_PI_2, TAU};

#[derive(Debug, Clone)]
pub enum Area {
    Plane(Frame),
    /// A cone too: `wider` by so much with each mm along the axis.
    Cylinder {
        f: Frame,
        r: f64,
        wider: f64,
    },
    Sphere {
        f: Frame,
        r: f64,
    },
    Torus {
        f: Frame,
        big: f64,
        small: f64,
    },
    /// A curve drawn along a way.
    Drawn {
        c: Path,
        way: V3,
    },
    /// A curve turned round an axis.
    Turned {
        c: Path,
        f: Frame,
    },
    Spline(Net),
    /// So far outside another one.
    Beside(Box<Area>, f64),
}

/// A net of points, row by row along `u`.
#[derive(Debug, Clone)]
pub struct Net {
    pub degree: [usize; 2],
    pub knots: [Vec<f64>; 2],
    pub points: Vec<Vec<V3>>,
    pub weights: Vec<Vec<f64>>,
}

impl Net {
    pub fn sound(&self) -> bool {
        let (rows, wide) = (self.points.len(), self.points.first().map_or(0, Vec::len));
        sound(self.degree[0], &self.knots[0], rows)
            && sound(self.degree[1], &self.knots[1], wide)
            && self.weights.len() == rows
            && self.points.iter().all(|r| r.len() == wide)
            && (self.weights.iter()).all(|r| r.len() == wide && r.iter().all(|w| *w > 0.0))
    }
    /// Flat after all.
    pub fn plane(&self) -> Option<Frame> {
        let o = self.points[0][0];
        let all = || self.points.iter().flatten().map(|p| sub(*p, o));
        let long = |a: &V3, b: &V3| dot(*a, *a).total_cmp(&dot(*b, *b));
        let x = all().max_by(long)?;
        let n = unit(all().map(|p| cross(x, p)).max_by(long)?)?;
        if all().any(|p| dot(p, n).abs() > 1e-5) {
            return None;
        }
        // Its outside, from a place where it does not end in a point.
        let [(a, b), (c, d)] = self.range();
        let (u, v) = ((a + b) / 2.0, (c + d) / 2.0);
        let (du, dv) = ((b - a) * 1e-3, (d - c) * 1e-3);
        let along = |p: V3, q: V3| sub(q, p);
        let up = cross(
            along(self.at(u - du, v), self.at(u + du, v)),
            along(self.at(u, v - dv), self.at(u, v + dv)),
        );
        let n = if dot(up, n) < 0.0 { n.map(|c| -c) } else { n };
        Frame::of(o, n, Some(x))
    }
    fn range(&self) -> [(f64, f64); 2] {
        let n = [self.points.len(), self.points[0].len()];
        [0, 1].map(|k| (self.knots[k][self.degree[k]], self.knots[k][n[k]]))
    }
    fn at(&self, u: f64, v: f64) -> V3 {
        let [(u0, u1), (v0, v1)] = self.range();
        let (u, v) = (u.clamp(u0, u1), v.clamp(v0, v1));
        let [p, q] = self.degree;
        let su = span(p, &self.knots[0], self.points.len(), u);
        let sv = span(q, &self.knots[1], self.points[0].len(), v);
        let (nu, nv) = (
            shares(p, &self.knots[0], su, u),
            shares(q, &self.knots[1], sv, v),
        );
        let (mut sum, mut all) = ([0.0; 3], 0.0);
        for (i, a) in nu.iter().enumerate() {
            for (j, b) in nv.iter().enumerate() {
                let (r, c) = (su - p + i, sv - q + j);
                let w = a * b * self.weights[r][c];
                sum = add(sum, self.points[r][c], w);
                all += w;
            }
        }
        sum.map(|c| c / all)
    }
}

/// One of the two parameters: from where to where it goes, whether it is back at its start then,
/// and how far one may go at a time.
#[derive(Debug, Clone)]
pub struct Span {
    /// None: for ever.
    pub range: Option<(f64, f64)>,
    pub round: bool,
    pub step: f64,
    /// Where it may have a crease.
    pub stops: Vec<f64>,
}

impl Span {
    fn turn(step: f64) -> Span {
        Span {
            range: Some((0.0, TAU)),
            round: true,
            step,
            stops: vec![],
        }
    }
    /// Straight along it.
    fn straight(range: Option<(f64, f64)>) -> Span {
        Span {
            range,
            round: false,
            step: f64::INFINITY,
            stops: vec![],
        }
    }
    pub fn period(&self) -> Option<f64> {
        self.range.filter(|_| self.round).map(|(lo, hi)| hi - lo)
    }
}

/// How far a curve can be followed at a time, from how much it bends between `lo` and `hi`.
fn step_of(at: impl Fn(f64) -> V3, lo: f64, hi: f64) -> f64 {
    const N: usize = 24;
    let h = (hi - lo) / N as f64;
    let p: Vec<V3> = (0..=N).map(|i| at(lo + h * i as f64)).collect();
    let bend = (p.windows(3))
        .map(|w| far(w[1], add(w[0], sub(w[2], w[0]), 0.5)) * 2.0 / (h * h))
        .fold(0.0, f64::max);
    let step = (8.0 * CHORD / bend.max(1e-12)).sqrt();
    step.clamp((hi - lo) / 100.0, hi - lo)
}

impl Area {
    pub fn at(&self, u: f64, v: f64) -> V3 {
        match self {
            Area::Plane(f) => f.at(u, v, 0.0),
            Area::Cylinder { f, r, wider } => {
                let r = r + wider * v;
                f.at(r * u.cos(), r * u.sin(), v)
            }
            Area::Sphere { f, r } => {
                let c = r * v.cos();
                f.at(c * u.cos(), c * u.sin(), r * v.sin())
            }
            Area::Torus { f, big, small } => {
                let c = big + small * v.cos();
                f.at(c * u.cos(), c * u.sin(), small * v.sin())
            }
            Area::Drawn { c, way } => add(c.around(u), *way, v),
            Area::Turned { c, f } => {
                let [x, y, z] = f.of_point(c.around(v));
                let (s, k) = u.sin_cos();
                f.at(x * k - y * s, x * s + y * k, z)
            }
            Area::Spline(n) => {
                // Beyond the end of a closed one it begins anew.
                let [a, b] = n.range();
                let back = |t: f64, (lo, hi): (f64, f64)| if t > hi { lo + (t - hi) } else { t };
                n.at(back(u, a), back(v, b))
            }
            Area::Beside(a, d) => {
                let p = a.at(u, v);
                a.outside(u, v).map_or(p, |n| add(p, n, *d))
            }
        }
    }

    /// Away from it at a place.
    fn outside(&self, u: f64, v: f64) -> Option<V3> {
        let h = 1e-4;
        let along = |a: V3, b: V3| sub(b, a);
        let du = along(self.at(u - h, v), self.at(u + h, v));
        let dv = along(self.at(u, v - h), self.at(u, v + h));
        unit(cross(du, dv).map(|c| c * 1e6))
    }

    pub fn spans(&self) -> [Span; 2] {
        match self {
            Area::Plane(_) => [Span::straight(None), Span::straight(None)],
            Area::Cylinder { r, wider, .. } => {
                // A cone ends at its tip.
                let tip = (wider.abs() > 1e-9).then(|| -r / wider);
                let v = tip.map(|t| {
                    if *wider > 0.0 {
                        (t, f64::INFINITY)
                    } else {
                        (f64::NEG_INFINITY, t)
                    }
                });
                [Span::turn(turn_of(*r)), Span::straight(v)]
            }
            Area::Sphere { r, .. } => {
                let v = Span {
                    range: Some((-FRAC_PI_2, FRAC_PI_2)),
                    round: false,
                    step: turn_of(*r),
                    stops: vec![],
                };
                [Span::turn(turn_of(*r)), v]
            }
            Area::Torus { big, small, .. } => [
                Span::turn(turn_of(big + small.abs())),
                Span::turn(turn_of(*small)),
            ],
            Area::Drawn { c, .. } => [Self::along(c), Span::straight(None)],
            Area::Turned { c, f } => {
                let out = |t: f64| {
                    let [x, y, _] = f.of_point(c.around(t));
                    x.hypot(y)
                };
                let (lo, hi) = c.range().unwrap_or((-1e3, 1e3));
                let r = (0..=16).map(|i| out(lo + (hi - lo) * f64::from(i) / 16.0));
                let r = r.fold(0.0, f64::max);
                [Span::turn(turn_of(r)), Self::along(c)]
            }
            Area::Spline(n) => {
                let r = n.range();
                let place = |k: usize, t: f64, s: f64| {
                    let (a, b) = r[1 - k];
                    let s = a + (b - a) * s;
                    if k == 0 { n.at(t, s) } else { n.at(s, t) }
                };
                [0, 1].map(|k| {
                    let (lo, hi) = r[k];
                    let lines = [0.0, 0.25, 0.5, 0.75, 1.0];
                    let step = lines.map(|s| step_of(|t| place(k, t, s), lo, hi));
                    let closed = |s: f64| far(place(k, lo, s), place(k, hi, s)) < 1e-6;
                    let mut stops = n.knots[k].clone();
                    stops.dedup();
                    Span {
                        range: Some((lo, hi)),
                        round: lines.into_iter().all(closed),
                        step: step.into_iter().fold(f64::INFINITY, f64::min),
                        stops,
                    }
                })
            }
            Area::Beside(a, _) => a.spans(),
        }
    }

    fn along(c: &Path) -> Span {
        let Some((lo, hi)) = c.range() else {
            return Span::straight(None);
        };
        let stops = match c {
            Path::Spline(s) => {
                let mut k = s.knots.clone();
                k.dedup();
                k
            }
            _ => vec![],
        };
        let step = match c {
            Path::Ellipse { a, b, .. } => turn_of(a.max(*b)),
            _ => step_of(|t| c.at(t), lo, hi),
        };
        Span {
            range: Some((lo, hi)),
            round: c.period().is_some(),
            step,
            stops,
        }
    }

    /// The parameters of a point on it, and whether all `u` are the same there (a pole, a tip).
    /// `near`: those of the point before, to begin the search from.
    pub fn place(&self, p: V3, near: Option<[f64; 2]>) -> ([f64; 2], bool) {
        let round = |f: &Frame| {
            let [x, y, z] = f.of_point(p);
            (y.atan2(x).rem_euclid(TAU), x.hypot(y), z)
        };
        match self {
            Area::Plane(f) => {
                let [x, y, _] = f.of_point(p);
                ([x, y], false)
            }
            Area::Cylinder { f, .. } => {
                let (u, out, z) = round(f);
                ([u, z], out < 1e-6)
            }
            Area::Sphere { f, .. } => {
                let (u, out, z) = round(f);
                ([u, z.atan2(out)], out < 1e-6)
            }
            Area::Torus { f, big, .. } => {
                let (u, out, z) = round(f);
                ([u, z.atan2(out - big).rem_euclid(TAU)], false)
            }
            Area::Drawn { c, way } => {
                // Where the curve, seen along the way, passes the point.
                let Some(f) = Frame::of([0.0; 3], *way, None) else {
                    return ([0.0; 2], false);
                };
                let flat = |q: V3| {
                    let [x, y, _] = f.of_point(q);
                    (x, y)
                };
                let (x, y) = flat(p);
                let off = |t: f64| {
                    let q = flat(c.at(t));
                    (q.0 - x).hypot(q.1 - y)
                };
                let u = Self::search(c, off, p, near.map(|n| n[0]));
                ([u, dot(sub(p, c.at(u)), *way) / dot(*way, *way)], false)
            }
            Area::Turned { c, f } => {
                let (turn, out, z) = round(f);
                let off = |t: f64| {
                    let [x, y, h] = f.of_point(c.at(t));
                    (x.hypot(y) - out).hypot(h - z)
                };
                let v = Self::search(c, off, p, near.map(|n| n[1]));
                let [x, y, _] = f.of_point(c.at(v));
                ([(turn - y.atan2(x)).rem_euclid(TAU), v], out < 1e-6)
            }
            Area::Spline(n) => {
                let r = n.range();
                let off = |q: [f64; 2]| far(n.at(q[0], q[1]), p);
                // From the place before it is not far; else from the nearest of a grid.
                let best = near.map(|q| descend(off, q, &r)).filter(|q| off(*q) < 1e-3);
                let best = best.unwrap_or_else(|| {
                    let k = |i: usize, n: usize, (lo, hi): (f64, f64)| {
                        lo + (hi - lo) * i as f64 / n as f64
                    };
                    let (a, b) = (
                        (n.points.len() * 3).clamp(12, 60),
                        (n.points[0].len() * 3).clamp(12, 60),
                    );
                    let grid = (0..=a)
                        .flat_map(|i| (0..=b).map(move |j| (i, j)))
                        .map(|(i, j)| [k(i, a, r[0]), k(j, b, r[1])]);
                    let mut grid: Vec<(f64, [f64; 2])> = grid.map(|q| (off(q), q)).collect();
                    grid.sort_by(|a, b| a.0.total_cmp(&b.0));
                    (grid.into_iter().take(3))
                        .map(|q| descend(off, q.1, &r))
                        .min_by(|a, b| off(*a).total_cmp(&off(*b)))
                        .unwrap_or([r[0].0, r[1].0])
                });
                // At a tip the whole side of the net is one point.
                let (lo, hi) = r[0];
                let tip = far(n.at(lo, best[1]), p) < 1e-6
                    && far(n.at((lo + hi) / 2.0, best[1]), p) < 1e-6;
                (best, tip)
            }
            Area::Beside(a, _) => {
                // Straight below it on the other.
                let r = a.spans().map(|s| s.range.unwrap_or((-1e6, 1e6)));
                let off = |q: [f64; 2]| far(self.at(q[0], q[1]), p);
                let (first, tip) = a.place(p, near);
                (descend(off, first, &r), tip)
            }
        }
    }

    fn search(c: &Path, off: impl Fn(f64) -> f64, p: V3, near: Option<f64>) -> f64 {
        let Some((lo, hi)) = c.range() else {
            let t = c.place(p);
            return closest(&off, t - 1e4, t + 1e4);
        };
        let step = (hi - lo) / 200.0;
        let from = |t: f64| closest(&off, (t - step).max(lo), (t + step).min(hi));
        let near = near.map(|n| if n > hi { n - (hi - lo) } else { n });
        if let Some(t) = near.map(from).filter(|t| off(*t) < 1e-6) {
            return t;
        }
        let best = (0..=200).map(|i| lo + step * f64::from(i));
        from(
            best.min_by(|a, b| off(*a).total_cmp(&off(*b)))
                .unwrap_or(lo),
        )
    }
}

/// From a place on to where `off` is lowest nearby (Gauss-Newton is not worth its derivatives
/// here: along both parameters by turns, and across, with smaller and smaller steps).
fn descend(off: impl Fn([f64; 2]) -> f64, from: [f64; 2], r: &[(f64, f64); 2]) -> [f64; 2] {
    let wide = r.map(|(lo, hi)| (hi - lo).min(1e3));
    let hold = |q: [f64; 2]| [0, 1].map(|k: usize| q[k].clamp(r[k].0, r[k].1));
    let mut at = hold(from);
    let mut d = off(at);
    let mut step = 1.0 / 16.0;
    while step > 1e-12 && d > 1e-9 {
        let ways = [
            [1.0, 0.0],
            [-1.0, 0.0],
            [0.0, 1.0],
            [0.0, -1.0],
            [0.7, 0.7],
            [-0.7, 0.7],
            [0.7, -0.7],
            [-0.7, -0.7],
        ];
        let tries = ways.map(|w| {
            let q = hold([at[0] + w[0] * step * wide[0], at[1] + w[1] * step * wide[1]]);
            (off(q), q)
        });
        let best = tries.into_iter().min_by(|a, b| a.0.total_cmp(&b.0));
        match best.filter(|b| b.0 < d) {
            Some((e, q)) => (d, at) = (e, q),
            None => step /= 2.0,
        }
    }
    at
}
