//! Curves in space by their formula: where they are at a parameter, and which parameter a point on
//! them has.

use kerf_cam::model::{Curve, V3, cross, dot, sub, unit};
use std::f64::consts::TAU;

/// How far a chord may lie beside its curve (mm), and how far one goes round at most.
pub const CHORD: f64 = 0.03;
pub const TURN: f64 = 0.3;

pub fn add(a: V3, b: V3, k: f64) -> V3 {
    std::array::from_fn(|i| a[i] + b[i] * k)
}
pub fn between(a: V3, b: V3, k: f64) -> V3 {
    std::array::from_fn(|i| a[i] + (b[i] - a[i]) * k)
}
pub fn far(a: V3, b: V3) -> f64 {
    let d = sub(a, b);
    dot(d, d).sqrt()
}

/// The angle one goes round a circle at a time.
pub fn turn_of(r: f64) -> f64 {
    let r = r.abs().max(1e-6);
    let turn = 2.0 * (1.0 - CHORD / r).max(-1.0).acos();
    // However large it is said to be, no more than this many pieces.
    turn.clamp(TAU / 2000.0, TURN)
}

/// A place with three directions square to each other.
#[derive(Debug, Clone, Copy)]
pub struct Frame {
    pub o: V3,
    pub x: V3,
    pub y: V3,
    pub z: V3,
}

impl Frame {
    /// `x` is only roughly given: what of it is square to `z` counts.
    pub fn of(o: V3, z: V3, x: Option<V3>) -> Option<Frame> {
        let z = unit(z)?;
        let square = |v: V3| unit(add(v, z, -dot(v, z)));
        let x = x.and_then(square);
        let x = x.or_else(|| square([1.0, 0.0, 0.0]).filter(|_| z[0].abs() < 0.9));
        let x = x.or_else(|| square([0.0, 1.0, 0.0]))?;
        Some(Frame {
            o,
            x,
            y: cross(z, x),
            z,
        })
    }
    pub fn at(&self, x: f64, y: f64, z: f64) -> V3 {
        std::array::from_fn(|i| self.o[i] + self.x[i] * x + self.y[i] * y + self.z[i] * z)
    }
    /// The three numbers of a point in it.
    pub fn of_point(&self, p: V3) -> V3 {
        let d = sub(p, self.o);
        [dot(d, self.x), dot(d, self.y), dot(d, self.z)]
    }
}

/// A spline with its weights, all 1 where it has none.
#[derive(Debug, Clone)]
pub struct Spline {
    pub degree: usize,
    pub knots: Vec<f64>,
    pub points: Vec<V3>,
    pub weights: Vec<f64>,
}

/// In which stretch of the knots `u` lies.
pub fn span(degree: usize, knots: &[f64], n: usize, u: f64) -> usize {
    knots[degree + 1..n].partition_point(|k| *k <= u) + degree
}

/// The weights with which the `degree + 1` points from `span - degree` on count at `u`.
pub fn shares(degree: usize, knots: &[f64], span: usize, u: f64) -> Vec<f64> {
    let mut n = vec![0.0; degree + 1];
    n[0] = 1.0;
    for j in 1..=degree {
        let mut saved = 0.0;
        for r in 0..j {
            let (right, left) = (knots[span + r + 1], knots[span + 1 + r - j]);
            let wide = right - left;
            let t = if wide > 0.0 { n[r] / wide } else { 0.0 };
            n[r] = saved + (right - u) * t;
            saved = (u - left) * t;
        }
        n[j] = saved;
    }
    n
}

/// Whether knots and numbers of points go together.
pub fn sound(degree: usize, knots: &[f64], n: usize) -> bool {
    (1..=25).contains(&degree)
        && n > degree
        && knots.len() == n + degree + 1
        && knots.windows(2).all(|k| k[0] <= k[1])
        && knots[degree] < knots[n]
}

impl Spline {
    pub fn new(degree: usize, knots: Vec<f64>, points: Vec<V3>, weights: Vec<f64>) -> Option<Self> {
        let n = points.len();
        let weights = if weights.is_empty() {
            vec![1.0; n]
        } else {
            weights
        };
        let ok = sound(degree, &knots, n) && weights.len() == n && weights.iter().all(|w| *w > 0.0);
        ok.then_some(Spline {
            degree,
            knots,
            points,
            weights,
        })
    }
    fn at(&self, u: f64) -> V3 {
        let (lo, hi) = self.range();
        let u = u.clamp(lo, hi);
        let s = span(self.degree, &self.knots, self.points.len(), u);
        let (mut sum, mut all) = ([0.0; 3], 0.0);
        for (k, n) in shares(self.degree, &self.knots, s, u).iter().enumerate() {
            let i = s - self.degree + k;
            sum = add(sum, self.points[i], n * self.weights[i]);
            all += n * self.weights[i];
        }
        sum.map(|c| c / all)
    }
    fn range(&self) -> (f64, f64) {
        (self.knots[self.degree], self.knots[self.points.len()])
    }
}

/// A spline that is a line or a piece of a circle after all: then as such, so a hole stays a hole
/// with a diameter. Going the same way.
fn plain(s: &Spline) -> Option<Path> {
    const N: u32 = 24;
    let (lo, hi) = s.range();
    let p: Vec<V3> = (0..=N)
        .map(|i| s.at(lo + (hi - lo) * f64::from(i) / f64::from(N)))
        .collect();
    let (a, d) = (p[0], sub(p[N as usize], p[0]));
    let long = dot(d, d);
    let beside = |q: &V3| far(*q, add(a, d, dot(sub(*q, a), d) / long));
    let onward = |w: &[V3]| dot(sub(w[1], w[0]), d) > 0.0;
    if long > 1e-12 && p.iter().all(|q| beside(q) < 1e-6) && p.windows(2).all(onward) {
        return Some(Path::Line { o: a, d });
    }
    // The circle through three of them.
    let (b, c) = (sub(p[8], a), sub(p[16], a));
    let n = cross(b, c);
    let k = 2.0 * dot(n, n);
    if k < 1e-18 {
        return None;
    }
    let (bb, cc) = (dot(b, b), dot(c, c));
    let to = cross(n, b).map(|x| x * cc / k);
    let o = add(add(a, to, 1.0), cross(c, n), bb / k);
    let f = Frame::of(o, n, Some(sub(a, o)))?;
    let r = far(a, o);
    let on = |q: &V3| (far(*q, o) - r).abs() < 1e-5 && dot(sub(*q, o), f.z).abs() < 1e-5;
    (r < 1e5 && p.iter().all(on)).then_some(Path::Ellipse { f, a: r, b: r })
}

#[derive(Debug, Clone)]
pub enum Path {
    Line { o: V3, d: V3 },
    Ellipse { f: Frame, a: f64, b: f64 },
    Spline(Spline),
}

impl Path {
    pub fn of(s: Spline) -> Path {
        plain(&s).unwrap_or(Path::Spline(s))
    }

    pub fn at(&self, t: f64) -> V3 {
        match self {
            Path::Line { o, d } => add(*o, *d, t),
            Path::Ellipse { f, a, b } => f.at(a * t.cos(), b * t.sin(), 0.0),
            Path::Spline(s) => s.at(t),
        }
    }

    /// Where it begins and ends; none if it goes on for ever.
    pub fn range(&self) -> Option<(f64, f64)> {
        match self {
            Path::Line { .. } => None,
            Path::Ellipse { .. } => Some((0.0, TAU)),
            Path::Spline(s) => Some(s.range()),
        }
    }

    /// How long it is until it is back where it was.
    pub fn period(&self) -> Option<f64> {
        let (lo, hi) = self.range()?;
        (far(self.at(lo), self.at(hi)) < 1e-6).then_some(hi - lo)
    }

    /// Its parameters from `lo` to `hi`, near enough to draw straight from one to the next.
    pub fn steps(&self, lo: f64, hi: f64) -> Vec<f64> {
        match self {
            Path::Line { .. } => vec![lo, hi],
            Path::Ellipse { a, b, .. } => {
                // On a grid of its own circle, so two edges of the same hole meet the same places.
                let n = (TAU / turn_of(a.max(*b))).ceil().max(8.0);
                let step = TAU / n;
                let inner = (lo / step).floor() as i64 + 1..=(hi / step).ceil() as i64 - 1;
                let inner = (inner.map(|i| i as f64 * step))
                    .filter(|t| t - lo > 0.05 * step && hi - t > 0.05 * step);
                std::iter::once(lo).chain(inner).chain([hi]).collect()
            }
            Path::Spline(s) => {
                let mut out = vec![lo];
                let mut stops: Vec<f64> = (s.knots.iter().copied())
                    .flat_map(|k| [k, k + s.range().1 - s.range().0])
                    .filter(|k| *k > lo && *k < hi)
                    .collect();
                stops.sort_by(f64::total_cmp);
                stops.dedup();
                stops.push(hi);
                for z in stops {
                    self.halve(out[out.len() - 1], z, 0, &mut out);
                }
                out
            }
        }
    }

    fn halve(&self, a: f64, z: f64, deep: usize, out: &mut Vec<f64>) {
        let (p, q) = (self.around(a), self.around(z));
        let off = |k: f64| far(self.around(a + (z - a) * k), between(p, q, k));
        // At a quarter as well: an S goes through the middle of its chord.
        let bent = [0.25, 0.5, 0.75].map(off).into_iter().fold(0.0, f64::max);
        if deep < 9 && (deep < 1 || bent > CHORD) {
            let m = (a + z) / 2.0;
            self.halve(a, m, deep + 1, out);
            self.halve(m, z, deep + 1, out);
        } else {
            out.push(z);
        }
    }

    /// As [`Path::at`], also beyond the end of a closed one.
    pub fn around(&self, t: f64) -> V3 {
        match (self, self.range()) {
            (Path::Spline(_), Some((lo, hi))) if t > hi => self.at(lo + (t - hi)),
            _ => self.at(t),
        }
    }

    /// The parameter of a point on it.
    pub fn place(&self, p: V3) -> f64 {
        match self {
            Path::Line { o, d } => dot(sub(p, *o), *d) / dot(*d, *d),
            Path::Ellipse { f, a, b } => {
                let [x, y, _] = f.of_point(p);
                (y / b).atan2(x / a).rem_euclid(TAU)
            }
            Path::Spline(s) => {
                let (lo, hi) = s.range();
                let n = (s.points.len() * 8).clamp(32, 4000);
                let step = (hi - lo) / n as f64;
                let d = |t: f64| far(s.at(t), p);
                let best = (0..=n).map(|i| lo + i as f64 * step);
                let best = best.min_by(|a, b| d(*a).total_cmp(&d(*b))).unwrap_or(lo);
                closest(d, (best - step).max(lo), (best + step).min(hi))
            }
        }
    }

    /// In the words of the model.
    pub fn told(&self) -> Curve {
        match self {
            Path::Line { .. } => Curve::Line,
            Path::Ellipse { f, a, b } if (a - b).abs() < 1e-9 => Curve::Circle {
                origin: f.o,
                normal: f.z,
                radius: *a,
            },
            Path::Ellipse { f, a, b } => Curve::Ellipse {
                origin: f.o,
                axis: if a >= b { f.x } else { f.y },
                major: a.max(*b),
                minor: a.min(*b),
            },
            Path::Spline(s) => Curve::Spline {
                degree: s.degree,
                knots: s.knots.clone(),
                points: s.points.clone(),
                weights: s.weights.clone(),
                multiplied: false,
            },
        }
    }
}

/// Where between `lo` and `hi` a function with one valley there is lowest.
pub fn closest(f: impl Fn(f64) -> f64, mut lo: f64, mut hi: f64) -> f64 {
    let k = (5f64.sqrt() - 1.0) / 2.0;
    let (ends, wide) = ([lo, hi], hi - lo);
    let (mut a, mut b) = (hi - k * (hi - lo), lo + k * (hi - lo));
    let (mut fa, mut fb) = (f(a), f(b));
    while hi - lo > 1e-10 * wide.max(1e-6) && hi > lo {
        if fa < fb {
            (hi, b, fb) = (b, a, fa);
            a = hi - k * (hi - lo);
            fa = f(a);
        } else {
            (lo, a, fa) = (a, b, fb);
            b = lo + k * (hi - lo);
            fb = f(b);
        }
        if a >= b {
            break;
        }
    }
    let m = (lo + hi) / 2.0;
    let best = [ends[0], ends[1], m];
    best.into_iter()
        .min_by(|a, b| f(*a).total_cmp(&f(*b)))
        .unwrap_or(m)
}
