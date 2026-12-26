//! Where the camera stood, from the marks in the photo.
//!
//! One model for everything: focal length, a little barrel distortion, the camera's place over
//! the table, the places of further sheets beside the first and how much the print spread. All of
//! it is fitted at once to the corners of all marks.

use crate::P2;
use crate::marks::Mark;
use crate::sheet;

pub type H = [f64; 9];

/// Solves `a x = b` for a small square matrix; `None` if it has no single solution.
pub fn solve(mut a: Vec<Vec<f64>>, mut b: Vec<f64>) -> Option<Vec<f64>> {
    let n = b.len();
    for i in 0..n {
        let p = (i..n).max_by(|&x, &y| a[x][i].abs().total_cmp(&a[y][i].abs()))?;
        if a[p][i].abs() < 1e-14 {
            return None;
        }
        a.swap(i, p);
        b.swap(i, p);
        for r in i + 1..n {
            let f = a[r][i] / a[i][i];
            if f != 0.0 {
                let (up, low) = a.split_at_mut(r);
                for (x, y) in low[0][i..].iter_mut().zip(&up[i][i..]) {
                    *x -= f * y;
                }
                b[r] -= f * b[i];
            }
        }
    }
    for i in (0..n).rev() {
        let s: f64 = (i + 1..n).map(|k| a[i][k] * b[k]).sum();
        b[i] = (b[i] - s) / a[i][i];
    }
    Some(b)
}

/// The projective map that takes `from` to `to` (4 points or more).
pub fn homography(from: &[P2], to: &[P2]) -> Option<H> {
    let norm = |p: &[P2]| {
        let n = p.len() as f64;
        let m = [
            p.iter().map(|q| q[0]).sum::<f64>() / n,
            p.iter().map(|q| q[1]).sum::<f64>() / n,
        ];
        let s = p
            .iter()
            .map(|q| crate::marks::dist2(*q, m).sqrt())
            .sum::<f64>()
            / n;
        (m, 1.0 / s.max(1e-9))
    };
    let ((mf, sf), (mt, st)) = (norm(from), norm(to));
    let mut a = vec![vec![0.0; 8]; 8];
    let mut b = vec![0.0; 8];
    for (p, q) in from.iter().zip(to) {
        let (x, y) = ((p[0] - mf[0]) * sf, (p[1] - mf[1]) * sf);
        let (u, v) = ((q[0] - mt[0]) * st, (q[1] - mt[1]) * st);
        for (row, r) in [
            ([x, y, 1.0, 0.0, 0.0, 0.0, -u * x, -u * y], u),
            ([0.0, 0.0, 0.0, x, y, 1.0, -v * x, -v * y], v),
        ] {
            for i in 0..8 {
                for k in 0..8 {
                    a[i][k] += row[i] * row[k];
                }
                b[i] += row[i] * r;
            }
        }
    }
    let h = solve(a, b)?;
    // Back to the units given: T_to^-1 · H · T_from.
    let n = [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1.0];
    let f = |i: usize| {
        let (a, b, c) = (n[i * 3], n[i * 3 + 1], n[i * 3 + 2]);
        [a * sf, b * sf, c - (a * mf[0] + b * mf[1]) * sf]
    };
    let (r0, r1, r2) = (f(0), f(1), f(2));
    let mut out = [0.0; 9];
    for k in 0..3 {
        out[k] = r0[k] / st + mt[0] * r2[k];
        out[3 + k] = r1[k] / st + mt[1] * r2[k];
        out[6 + k] = r2[k];
    }
    Some(out)
}

pub fn map(h: &H, p: P2) -> P2 {
    let w = h[6] * p[0] + h[7] * p[1] + h[8];
    [
        (h[0] * p[0] + h[1] * p[1] + h[2]) / w,
        (h[3] * p[0] + h[4] * p[1] + h[5]) / w,
    ]
}

/// The camera over the table. The table is the plane z = 0 in mm, x and y as on the first sheet,
/// z towards the camera.
#[derive(Clone, Debug)]
pub struct Camera {
    pub mid: P2,
    /// Focal length (px).
    pub f: f64,
    pub k: [f64; 2],
    /// Table to camera: rotation (row by row) and shift.
    pub r: [f64; 9],
    pub t: [f64; 3],
}

impl Camera {
    pub fn project(&self, p: [f64; 3]) -> P2 {
        let q: [f64; 3] = std::array::from_fn(|i| {
            self.r[i * 3] * p[0] + self.r[i * 3 + 1] * p[1] + self.r[i * 3 + 2] * p[2] + self.t[i]
        });
        let (x, y) = (q[0] / q[2], q[1] / q[2]);
        let r2 = x * x + y * y;
        let d = 1.0 + self.k[0] * r2 + self.k[1] * r2 * r2;
        [self.mid[0] + self.f * x * d, self.mid[1] + self.f * y * d]
    }

    /// The camera's place over the table.
    pub fn place(&self) -> [f64; 3] {
        std::array::from_fn(|i| {
            -(self.r[i] * self.t[0] + self.r[3 + i] * self.t[1] + self.r[6 + i] * self.t[2])
        })
    }

    /// The place on the table a pixel shows.
    pub fn on_table(&self, p: P2) -> Option<P2> {
        let d = [(p[0] - self.mid[0]) / self.f, (p[1] - self.mid[1]) / self.f];
        let mut u = d;
        for _ in 0..12 {
            let r2 = u[0] * u[0] + u[1] * u[1];
            let s = 1.0 + self.k[0] * r2 + self.k[1] * r2 * r2;
            u = [d[0] / s, d[1] / s];
        }
        let ray: [f64; 3] =
            std::array::from_fn(|i| self.r[i] * u[0] + self.r[3 + i] * u[1] + self.r[6 + i]);
        let c = self.place();
        let s = -c[2] / ray[2];
        (s > 0.0).then(|| [c[0] + ray[0] * s, c[1] + ray[1] * s])
    }
}

/// What the marks say.
#[derive(Clone, Debug)]
pub struct Fit {
    pub camera: Camera,
    /// Sheets seen, with their place on the table: x, y, angle.
    pub sheets: Vec<(usize, [f64; 3])>,
    /// How far the marks lie from where they should be, root mean square (px).
    pub rms: f64,
    /// How much wider the print is on each side (mm).
    pub spread: f64,
    /// Measured over nominal size of the print.
    pub scale: f64,
}

impl Fit {
    /// A place given as on the drawn sheet, on the table: `at` is where that sheet lies.
    pub fn put(&self, at: &[f64; 3], p: P2) -> P2 {
        lay(at, [p[0] * self.scale, p[1] * self.scale])
    }
}

/// A place on a sheet, on the table.
pub fn lay(s: &[f64; 3], p: P2) -> P2 {
    let (sin, cos) = s[2].sin_cos();
    [
        s[0] + p[0] * cos - p[1] * sin,
        s[1] + p[0] * sin + p[1] * cos,
    ]
}

fn rodrigues(w: [f64; 3]) -> [f64; 9] {
    let a = (w[0] * w[0] + w[1] * w[1] + w[2] * w[2]).sqrt();
    if a < 1e-12 {
        return [1.0, -w[2], w[1], w[2], 1.0, -w[0], -w[1], w[0], 1.0];
    }
    let (x, y, z) = (w[0] / a, w[1] / a, w[2] / a);
    let (s, c) = a.sin_cos();
    let v = 1.0 - c;
    [
        c + x * x * v,
        x * y * v - z * s,
        x * z * v + y * s,
        y * x * v + z * s,
        c + y * y * v,
        y * z * v - x * s,
        z * x * v - y * s,
        z * y * v + x * s,
        c + z * z * v,
    ]
}

fn mul(a: &[f64; 9], b: &[f64; 9]) -> [f64; 9] {
    std::array::from_fn(|i| (0..3).map(|k| a[i / 3 * 3 + k] * b[k * 3 + i % 3]).sum())
}

/// Fits the camera. `f0`: the focal length the phone names (px), or the usual one of a phone.
/// `sure`: how far off it may be (share of it). `scale`: measured over nominal length of the
/// printed check line.
pub fn fit(marks: &[Mark], w: usize, h: usize, f0: f64, sure: f64, scale: f64) -> Option<Fit> {
    let mid = [(w as f64 - 1.0) / 2.0, (h as f64 - 1.0) / 2.0];
    let mut ids: Vec<usize> = marks.iter().map(|m| m.sheet).collect();
    ids.sort_unstable();
    ids.dedup();
    // The sheet with the most marks carries the table.
    let count = |s: usize| marks.iter().filter(|m| m.sheet == s).count();
    ids.sort_by_key(|s| std::cmp::Reverse(count(*s)));
    let first = *ids.first()?;
    if count(first) < 3 {
        return None;
    }
    let scaled = |i: usize| sheet::corners(i).map(|p| [p[0] * scale, p[1] * scale]);
    let (mut from, mut to) = (Vec::new(), Vec::new());
    for m in marks.iter().filter(|m| m.sheet == first) {
        from.extend(scaled(m.index));
        to.extend(m.corners);
    }
    let hom = homography(&from, &to)?;
    let camera = pose(&hom, mid, f0)?;

    let mut sheets = vec![(first, [0.0; 3])];
    for &s in &ids[1..] {
        let (mut a, mut b) = (Vec::new(), Vec::new());
        for m in marks.iter().filter(|m| m.sheet == s) {
            for (p, q) in scaled(m.index).iter().zip(m.corners) {
                a.push(*p);
                b.push(camera.on_table(q)?);
            }
        }
        sheets.push((s, rigid(&a, &b)));
    }

    // ln f, k1, k2, spread, turn (3), shift (3), then x, y, angle of each further sheet.
    let base = camera.clone();
    let mut x = vec![0.0; 10 + 3 * (sheets.len() - 1)];
    x[7..10].copy_from_slice(&base.t);
    for (i, s) in sheets[1..].iter().enumerate() {
        x[10 + 3 * i..13 + 3 * i].copy_from_slice(&s.1);
    }
    let make = |x: &[f64]| Camera {
        mid,
        f: f0 * x[0].exp(),
        k: [x[1], x[2]],
        r: mul(&rodrigues([x[4], x[5], x[6]]), &base.r),
        t: [x[7], x[8], x[9]],
    };
    let slot = |s: usize| sheets.iter().position(|q| q.0 == s).unwrap_or(0);
    let pairs: Vec<(usize, [P2; 4], [P2; 4])> = marks
        .iter()
        .map(|m| (slot(m.sheet), scaled(m.index), m.corners))
        .collect();
    let signs = [[-1.0, 1.0], [1.0, 1.0], [1.0, -1.0], [-1.0, -1.0]];
    let miss = |x: &[f64]| {
        let cam = make(x);
        let mut out = Vec::with_capacity(pairs.len() * 8);
        for (s, from, to) in &pairs {
            let at = if *s == 0 {
                [0.0; 3]
            } else {
                [x[7 + 3 * s], x[8 + 3 * s], x[9 + 3 * s]]
            };
            for k in 0..4 {
                let p = lay(
                    &at,
                    [
                        from[k][0] + signs[k][0] * x[3],
                        from[k][1] + signs[k][1] * x[3],
                    ],
                );
                let q = cam.project([p[0], p[1], 0.0]);
                out.push(q[0] - to[k][0]);
                out.push(q[1] - to[k][1]);
            }
        }
        out
    };
    // What is known beforehand, in the size of a corner's error (px).
    const NOISE: f64 = 0.25;
    let known = [(0, sure), (1, 0.08), (2, 0.08), (3, 0.1)];
    let cost = |x: &[f64], r: &[f64]| {
        r.iter().map(|v| rob(*v).0).sum::<f64>()
            + known
                .iter()
                .map(|(i, s)| (x[*i] / s * NOISE).powi(2))
                .sum::<f64>()
    };
    let n = x.len();
    let step: Vec<f64> = (0..n)
        .map(|i| match i {
            0..=2 | 4..=6 => 1e-6,
            3 | 7..=9 => 1e-4,
            _ if (i - 10) % 3 == 2 => 1e-6,
            _ => 1e-4,
        })
        .collect();
    let mut r = miss(&x);
    let mut c = cost(&x, &r);
    let mut damp = 1e-3;
    for _ in 0..60 {
        let mut jac = Vec::with_capacity(n);
        for i in 0..n {
            let mut y = x.clone();
            y[i] += step[i];
            jac.push(
                miss(&y)
                    .iter()
                    .zip(&r)
                    .map(|(a, b)| (a - b) / step[i])
                    .collect::<Vec<f64>>(),
            );
        }
        let wt: Vec<f64> = r.iter().map(|v| rob(*v).1).collect();
        let mut a = vec![vec![0.0; n]; n];
        let mut g = vec![0.0; n];
        for i in 0..n {
            for k in 0..=i {
                let s: f64 = (0..r.len()).map(|q| jac[i][q] * jac[k][q] * wt[q]).sum();
                a[i][k] = s;
                a[k][i] = s;
            }
            g[i] = -(0..r.len()).map(|q| jac[i][q] * r[q] * wt[q]).sum::<f64>();
        }
        for (i, s) in known {
            let w = (NOISE / s).powi(2);
            a[i][i] += w;
            g[i] -= w * x[i];
        }
        let mut better = false;
        while damp < 1e9 {
            let mut m = a.clone();
            for (i, row) in m.iter_mut().enumerate() {
                row[i] *= 1.0 + damp;
            }
            let Some(d) = solve(m, g.clone()) else {
                damp *= 10.0;
                continue;
            };
            let y: Vec<f64> = x.iter().zip(&d).map(|(a, b)| a + b).collect();
            let ry = miss(&y);
            let cy = cost(&y, &ry);
            if cy < c {
                better = c - cy > 1e-9 * c;
                (x, r, c) = (y, ry, cy);
                damp = (damp / 10.0).max(1e-9);
                break;
            }
            damp *= 10.0;
        }
        if !better {
            break;
        }
    }
    for (i, s) in sheets[1..].iter_mut().enumerate() {
        s.1.copy_from_slice(&x[10 + 3 * i..13 + 3 * i]);
    }
    let rms = (r.iter().map(|v| v * v).sum::<f64>() / (r.len() / 2) as f64).sqrt();
    Some(Fit {
        camera: make(&x),
        sheets,
        rms,
        spread: x[3],
        scale,
    })
}

/// Huber: cost and weight of an error, so a badly seen corner does not pull the rest along.
fn rob(v: f64) -> (f64, f64) {
    const K: f64 = 0.6;
    if v.abs() <= K {
        (v * v, 1.0)
    } else {
        (K * (2.0 * v.abs() - K), K / v.abs())
    }
}

/// The camera a homography stands for, with the focal length given.
fn pose(h: &H, mid: P2, f: f64) -> Option<Camera> {
    let col = |i: usize| {
        let w = h[6 + i];
        [(h[i] - mid[0] * w) / f, (h[3 + i] - mid[1] * w) / f, w]
    };
    let (a, b, c) = (col(0), col(1), col(2));
    let len = |v: [f64; 3]| (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt();
    let mut s = 2.0 / (len(a) + len(b));
    // The table lies before the camera.
    if c[2] < 0.0 {
        s = -s;
    }
    let x = a.map(|v| v * s);
    let l = len(x);
    let x = x.map(|v| v / l);
    let y = b.map(|v| v * s);
    let d: f64 = (0..3).map(|i| x[i] * y[i]).sum();
    let y: [f64; 3] = std::array::from_fn(|i| y[i] - d * x[i]);
    let l = len(y);
    let y = y.map(|v| v / l);
    let z = [
        x[1] * y[2] - x[2] * y[1],
        x[2] * y[0] - x[0] * y[2],
        x[0] * y[1] - x[1] * y[0],
    ];
    let cam = Camera {
        mid,
        f,
        k: [0.0; 2],
        r: [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]],
        t: c.map(|v| v * s),
    };
    (cam.place()[2] > 0.0).then_some(cam)
}

/// Shift and turn that take `a` to `b`.
fn rigid(a: &[P2], b: &[P2]) -> [f64; 3] {
    let n = a.len() as f64;
    let mean = |p: &[P2]| {
        [
            p.iter().map(|q| q[0]).sum::<f64>() / n,
            p.iter().map(|q| q[1]).sum::<f64>() / n,
        ]
    };
    let (ma, mb) = (mean(a), mean(b));
    let (mut c, mut s) = (0.0, 0.0);
    for (p, q) in a.iter().zip(b) {
        let (u, v) = (crate::marks::sub(*p, ma), crate::marks::sub(*q, mb));
        c += u[0] * v[0] + u[1] * v[1];
        s += u[0] * v[1] - u[1] * v[0];
    }
    let t = s.atan2(c);
    let m = lay(&[0.0, 0.0, t], ma);
    [mb[0] - m[0], mb[1] - m[1], t]
}
