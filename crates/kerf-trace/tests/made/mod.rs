//! Made-up photos of a part with known sizes.
#![allow(dead_code, clippy::unwrap_used)]

use kerf_trace::P2;
use kerf_trace::camera::Camera;
use kerf_trace::picture::Picture;
use kerf_trace::sheet;

pub struct Rng(pub u64);
impl Rng {
    fn next(&mut self) -> f64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 >> 11) as f64 / (1u64 << 53) as f64
    }
    fn normal(&mut self) -> f64 {
        (-2.0 * self.next().max(1e-12).ln()).sqrt() * (std::f64::consts::TAU * self.next()).cos()
    }
}

/// The part: W × H with corners R 10, four holes, a slot and a sharp notch.
pub struct Part {
    pub w: f64,
    pub h: f64,
    pub at: P2,
    pub turn: f64,
}
pub const HOLE: f64 = 14.0;
impl Part {
    pub fn own(&self, p: P2) -> P2 {
        let (s, c) = self.turn.sin_cos();
        let d = [p[0] - self.at[0], p[1] - self.at[1]];
        [d[0] * c + d[1] * s, -d[0] * s + d[1] * c]
    }
    /// How far outside of the part's edge a place lies (mm), negative in the part.
    pub fn off(&self, p: P2) -> f64 {
        let [x, y] = self.own(p);
        let (w, h) = (self.w / 2.0, self.h / 2.0);
        let (cx, cy) = (x.abs() - (w - 10.0), y.abs() - (h - 10.0));
        let mut d = cx.max(0.0).hypot(cy.max(0.0)) + cx.max(cy).min(0.0) - 10.0;
        let hole = (x.abs() - (w - 20.0)).hypot(y.abs() - (h - 20.0));
        d = d.max(HOLE / 2.0 - hole);
        d = d.max(6.0 - (x.abs() - 15.0).max(0.0).hypot(y));
        d.max((12.0 - x.abs()).min(y - (h - 18.0)))
    }
    fn inside(&self, p: P2) -> bool {
        self.off(p) < 0.0
    }
}

pub struct Case {
    pub name: &'static str,
    pub px: (usize, usize),
    pub height: f64,
    pub tilt: f64,
    pub thick: f64,
    pub k1: f64,
    /// True focal length against the usual one.
    pub focal: f64,
    pub shadow: f64,
    pub top: [f64; 3],
    /// A band across the part and one end of it, this much darker and lighter than the rest.
    pub tones: [f64; 2],
    /// How dark the paper gets right beside the part, fading out within a few mm.
    pub close: f64,
    pub part: Part,
    pub sheets: Vec<(usize, [f64; 3])>,
    /// Bow of the paper (mm in the middle).
    pub bow: f64,
    /// How far its right edge stands up from the table (mm).
    pub curl: f64,
    /// Drawn around instead of laid there: the line's width, its middle's distance from the edge
    /// and its color.
    pub pen: Option<(f64, f64, [f64; 3])>,
}

pub const STEEL: [f64; 3] = [0.10, 0.11, 0.13];

/// A part of 160 × 110 on one sheet, seen from above.
pub fn usual(name: &'static str) -> Case {
    Case {
        name,
        px: (2000, 1500),
        height: 450.0,
        tilt: 8.0,
        thick: 0.0,
        k1: 0.0,
        focal: 1.0,
        shadow: 0.0,
        top: STEEL,
        tones: [1.0; 2],
        close: 0.0,
        part: Part {
            w: 160.0,
            h: 110.0,
            at: [131.5, 97.0],
            turn: 0.05,
        },
        sheets: vec![(0, [0.0, 0.0, 0.0])],
        bow: 0.0,
        curl: 0.0,
        pen: None,
    }
}

pub fn shoot(c: &Case, rng: &mut Rng) -> Picture {
    let codes = sheet::codes();
    let (w, h) = c.px;
    let f = 0.75 * w as f64 * c.focal;
    let mid = [131.0 + rng.normal() * 8.0, 97.0 + rng.normal() * 8.0];
    let look = if c.sheets.len() > 1 { c.part.at } else { mid };
    // Tilted about a skew axis, looking at the middle.
    let a: f64 = rng.next() * std::f64::consts::TAU;
    let (st, ct) = c.tilt.to_radians().sin_cos();
    let back = [st * a.cos(), st * a.sin(), ct];
    let eye = [
        look[0] + back[0] * c.height,
        look[1] + back[1] * c.height,
        back[2] * c.height,
    ];
    let roll: f64 = 0.1 * rng.normal();
    let up = [roll.sin(), roll.cos(), 0.0];
    let norm = |v: [f64; 3]| {
        let l = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt();
        v.map(|x| x / l)
    };
    let cr = |a: [f64; 3], b: [f64; 3]| {
        [
            a[1] * b[2] - a[2] * b[1],
            a[2] * b[0] - a[0] * b[2],
            a[0] * b[1] - a[1] * b[0],
        ]
    };
    let z = back.map(|x| -x);
    let x = norm(cr(z, up));
    let y = cr(z, x);
    let r = [x[0], x[1], x[2], y[0], y[1], y[2], z[0], z[1], z[2]];
    let t = std::array::from_fn(|i| {
        -(r[i * 3] * eye[0] + r[i * 3 + 1] * eye[1] + r[i * 3 + 2] * eye[2])
    });
    let cam = Camera {
        mid: [(w - 1) as f64 / 2.0, (h - 1) as f64 / 2.0],
        f,
        k: [c.k1, 0.0],
        r,
        t,
    };
    let light: Vec<[f64; 2]> = (0..24)
        .map(|_| [0.5 + rng.normal() * 0.25, 0.35 + rng.normal() * 0.25])
        .collect();

    let col = |px: f64, py: f64| -> [f64; 3] {
        let Some(g) = cam.on_table([px, py]) else {
            return [0.2; 3];
        };
        // Along the ray from the upper plane down to the paper.
        let at = |z: f64| {
            let s = (eye[2] - z) / eye[2];
            [eye[0] + (g[0] - eye[0]) * s, eye[1] + (g[1] - eye[1]) * s]
        };
        let sun = 1.0 - 0.12 * (g[0] / 263.0) - 0.08 * (g[1] / 194.0);
        if c.pen.is_none() && c.part.inside(at(c.thick)) {
            let [x, _] = c.part.own(at(c.thick));
            let tone = match x / c.part.w {
                x if x < -0.3 => c.tones[1],
                x if x > 0.1 && x < 0.3 => c.tones[0],
                _ => 1.0,
            };
            return c.top.map(|v| v * tone * sun);
        }
        if c.pen.is_none() && c.thick > 0.0 {
            for i in 0..12 {
                if c.part.inside(at(c.thick * f64::from(i) / 12.0)) {
                    return c.top.map(|v| v * 0.7 * sun);
                }
            }
        }
        let mut base = if c.sheets.len() > 1
            && (-60.0..660.0).contains(&g[0])
            && (-60.0..480.0).contains(&g[1])
        {
            [0.78, 0.77, 0.74]
        } else {
            [0.45, 0.33, 0.24]
        };
        for s in &c.sheets {
            let (sin, cos) = s.1[2].sin_cos();
            let d = [g[0] - s.1[0], g[1] - s.1[1]];
            let mut q = [d[0] * cos + d[1] * sin, -d[0] * sin + d[1] * cos];
            if q[0] > -17.0 && q[1] > -8.0 && q[0] < 280.0 && q[1] < 202.0 {
                // A bowed sheet: its middle is nearer, so it shows shifted away from the camera.
                let z = c.bow * (std::f64::consts::PI * (q[0] + 17.0) / 297.0).sin()
                    + c.curl * ((q[0] - 130.0).max(0.0) / 150.0).powi(2);
                q[0] += (eye[0] - g[0]) * z / eye[2];
                q[1] += (eye[1] - g[1]) * z / eye[2];
                base = if sheet::black(&codes, s.0, q) {
                    [0.09; 3]
                } else {
                    [0.86, 0.85, 0.82]
                };
            }
        }
        if let Some((wide, beside, ink)) = c.pen
            && (c.part.off(g) - beside).abs() < wide / 2.0
        {
            base = ink;
        }
        let shade = if c.shadow > 0.0 && c.thick > 0.0 && c.part.off(g) < c.thick * 2.5 {
            let mut hit = 0.0;
            for l in &light {
                if (1..=4).any(|i| {
                    let z = c.thick * f64::from(i) / 4.0;
                    c.part.inside([g[0] + l[0] * z, g[1] + l[1] * z])
                }) {
                    hit += 1.0 / light.len() as f64;
                }
            }
            1.0 - c.shadow * hit
        } else {
            1.0
        };
        let near = 1.0 - c.close * (-c.part.off(g).max(0.0) / 2.5).exp();
        base.map(|v| v * sun * shade * near)
    };
    let mut rgb = Vec::with_capacity(w * h * 3);
    let rows: Vec<Vec<u8>> = std::thread::scope(|s| {
        let threads = 3;
        let hs: Vec<_> = (0..threads)
            .map(|k| {
                let col = &col;
                s.spawn(move || {
                    let mut rng = Rng(77 + k as u64 * 991);
                    let mut out = Vec::new();
                    for j in (h * k / threads)..(h * (k + 1) / threads) {
                        for i in 0..w {
                            // A little out of focus: 9 places within 1.4 px.
                            let mut v = [0.0; 3];
                            for (dx, dy) in [
                                (-0.5, -0.5),
                                (0.0, -0.6),
                                (0.5, -0.5),
                                (-0.6, 0.0),
                                (0.0, 0.0),
                                (0.6, 0.0),
                                (-0.5, 0.5),
                                (0.0, 0.6),
                                (0.5, 0.5),
                            ] {
                                let q = col(i as f64 + dx * 1.2, j as f64 + dy * 1.2);
                                for c in 0..3 {
                                    v[c] += q[c] / 9.0;
                                }
                            }
                            for x in v {
                                let g =
                                    x.clamp(0.0, 1.0).powf(1.0 / 2.2) * 255.0 + rng.normal() * 3.0;
                                out.push(g.clamp(0.0, 255.0) as u8);
                            }
                        }
                    }
                    out
                })
            })
            .collect();
        hs.into_iter().map(|h| h.join().unwrap()).collect()
    });
    for r in rows {
        rgb.extend(r);
    }
    Picture { w, h, rgb }
}
