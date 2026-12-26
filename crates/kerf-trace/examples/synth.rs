//! Made-up photos of a part with known sizes: how close does the way from photo to mm come?
//! `cargo run --release -p kerf-trace --example synth -- <folder for pictures>`

use kerf_trace::camera::{Camera, fit, lay};
use kerf_trace::fit::{Edge, Seg, edge};
use kerf_trace::outline::trace;
use kerf_trace::picture::Picture;
use kerf_trace::{P2, marks, sheet};
use std::io::Write;

struct Rng(u64);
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
struct Part {
    w: f64,
    h: f64,
    at: P2,
    turn: f64,
}
const HOLE: f64 = 14.0;
impl Part {
    fn own(&self, p: P2) -> P2 {
        let (s, c) = self.turn.sin_cos();
        let d = [p[0] - self.at[0], p[1] - self.at[1]];
        [d[0] * c + d[1] * s, -d[0] * s + d[1] * c]
    }
    fn inside(&self, p: P2) -> bool {
        let [x, y] = self.own(p);
        let (w, h) = (self.w / 2.0, self.h / 2.0);
        if x.abs() > w || y.abs() > h {
            return false;
        }
        let (cx, cy) = (x.abs() - (w - 10.0), y.abs() - (h - 10.0));
        if cx > 0.0 && cy > 0.0 && cx * cx + cy * cy > 100.0 {
            return false;
        }
        for (sx, sy) in [(1.0, 1.0), (1.0, -1.0), (-1.0, 1.0), (-1.0, -1.0)] {
            let (a, b) = (x - sx * (w - 20.0), y - sy * (h - 20.0));
            if a * a + b * b < HOLE * HOLE / 4.0 {
                return false;
            }
        }
        let u = (x.abs() - 15.0).max(0.0);
        if u * u + y * y < 36.0 {
            return false;
        }
        !(x.abs() < 12.0 && y > h - 18.0)
    }
}

struct Case {
    name: &'static str,
    px: (usize, usize),
    height: f64,
    tilt: f64,
    thick: f64,
    k1: f64,
    /// True focal length against the usual one.
    focal: f64,
    shadow: f64,
    top: [f64; 3],
    part: Part,
    sheets: Vec<(usize, [f64; 3])>,
    /// Bow of the paper (mm in the middle).
    bow: f64,
}

fn shoot(c: &Case, rng: &mut Rng) -> Picture {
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
        if c.part.inside(at(c.thick)) {
            return c.top.map(|v| v * sun);
        }
        if c.thick > 0.0 {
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
                let z = c.bow * (std::f64::consts::PI * (q[0] + 17.0) / 297.0).sin();
                q[0] += (eye[0] - g[0]) * z / eye[2];
                q[1] += (eye[1] - g[1]) * z / eye[2];
                base = if sheet::black(&codes, s.0, q) {
                    [0.09; 3]
                } else {
                    [0.86, 0.85, 0.82]
                };
            }
        }
        let shade = if c.shadow > 0.0 && c.thick > 0.0 {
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
        base.map(|v| v * sun * shade)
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

fn main() {
    let dir = &std::env::args().nth(1);
    let part = || Part {
        w: 160.0,
        h: 110.0,
        at: [131.5, 97.0],
        turn: 0.05,
    };
    let one = || vec![(0, [0.0, 0.0, 0.0])];
    let steel = [0.10, 0.11, 0.13];
    let bright = [0.38, 0.39, 0.41];
    let card = [0.42, 0.28, 0.15];
    let base = |name| Case {
        name,
        px: (2000, 1500),
        height: 450.0,
        tilt: 8.0,
        thick: 0.0,
        k1: 0.0,
        focal: 1.0,
        shadow: 0.0,
        top: steel,
        part: part(),
        sheets: one(),
        bow: 0.0,
    };
    let four = || {
        vec![
            (0, [0.0, 0.0, 0.0]),
            (1, [300.0, 3.0, 0.02]),
            (2, [-4.0, 215.0, -0.03]),
            (3, [303.0, 214.0, 0.01]),
        ]
    };
    let cases = vec![
        Case {
            ..base("Karton, gerade von oben")
        },
        Case {
            thick: 2.0,
            top: card,
            tilt: 15.0,
            shadow: 0.5,
            ..base("Karton 2 mm, 15 Grad schräg, Schatten")
        },
        Case {
            thick: 5.0,
            shadow: 0.6,
            k1: 0.03,
            focal: 0.95,
            ..base("Stahl 5 mm, Schatten, Verzeichnung")
        },
        Case {
            thick: 5.0,
            shadow: 0.6,
            k1: -0.04,
            focal: 1.1,
            tilt: 25.0,
            ..base("Stahl 5 mm, 25 Grad schräg, Brennweite 10 % daneben")
        },
        Case {
            thick: 5.0,
            top: bright,
            shadow: 0.6,
            ..base("Helles Blech 5 mm, Schatten")
        },
        Case {
            thick: 5.0,
            top: bright,
            shadow: 0.15,
            ..base("Helles Blech 5 mm, weiches Licht")
        },
        Case {
            thick: 15.0,
            shadow: 0.6,
            focal: 1.08,
            ..base("Stahl 15 mm")
        },
        Case {
            thick: 2.0,
            bow: 2.0,
            shadow: 0.4,
            ..base("Blatt wellt sich 2 mm")
        },
        Case {
            thick: 5.0,
            shadow: 0.5,
            height: 1000.0,
            px: (4000, 3000),
            sheets: four(),
            part: Part {
                w: 400.0,
                h: 270.0,
                at: [283.0, 205.0],
                turn: 0.03,
            },
            k1: 0.02,
            ..base("400 x 270 auf vier Blättern")
        },
    ];
    let run_case = &|n: usize, c: &Case| {
        use std::fmt::Write as _;
        let mut said = String::new();
        let mut rng = Rng(0x1234_5678_9abc + n as u64 * 7919);
        let mut worst = (0f64, 0f64, 0f64);
        for run in 0..3 {
            let pic = shoot(c, &mut rng);
            if let (Some(d), 0) = (dir, run) {
                let mut f = std::fs::File::create(format!("{d}/syn{n}.ppm")).unwrap();
                writeln!(f, "P6 {} {} 255", pic.w, pic.h).unwrap();
                f.write_all(&pic.rgb).unwrap();
            }
            let t0 = std::time::Instant::now();
            let found = marks::find(&pic.gray());
            let t1 = t0.elapsed();
            let Some(fit) = fit(&found, pic.w, pic.h, 0.75 * pic.w as f64, 0.1, 1.0) else {
                let _ = writeln!(said, "{}: {} Marken, keine Lage", c.name, found.len());
                continue;
            };
            let Some(out) = trace(&pic, &fit, &found, c.thick) else {
                let _ = writeln!(said, "{}: nichts gefunden", c.name);
                continue;
            };
            if let (Some(d), 0) = (dir, run) {
                // From straight above, 5 px per mm.
                let (w, h) = (1485usize, 1050usize);
                let mut rgb = Vec::with_capacity(w * h * 3);
                for y in 0..h {
                    for x in 0..w {
                        let q = fit.camera.project([
                            -17.0 + x as f64 / 5.0,
                            202.0 - y as f64 / 5.0,
                            c.thick,
                        ]);
                        rgb.extend(pic.at(q[0], q[1]).unwrap_or([128.0; 3]).map(|v| v as u8));
                    }
                }
                let mut f = std::fs::File::create(format!("{d}/flat{n}.ppm")).unwrap();
                writeln!(f, "P6 {w} {h} 255").unwrap();
                f.write_all(&rgb).unwrap();
            }
            let edges: Vec<(bool, Edge)> =
                out.loops.iter().map(|l| (l.hole, edge(&l.pts))).collect();
            let t2 = t0.elapsed();
            // Against the truth, in the part's own directions.
            let (mut dia, mut place) = (0f64, 0f64);
            let mut holes = 0;
            let mut centres = Vec::new();
            for (hole, e) in &edges {
                if let (true, Edge::Circle { c: m, r, .. }) = (hole, e) {
                    holes += 1;
                    dia = dia.max((r * 2.0 - HOLE).abs());
                    centres.push(c.part.own(*m));
                }
            }
            let (hx, hy) = (c.part.w / 2.0 - 20.0, c.part.h / 2.0 - 20.0);
            for i in 0..centres.len() {
                for k in 0..i {
                    let q = |p: P2| [hx.copysign(p[0]), hy.copysign(p[1])];
                    let d = |a: P2, b: P2| ((a[0] - b[0]).powi(2) + (a[1] - b[1]).powi(2)).sqrt();
                    place = place
                        .max((d(centres[i], centres[k]) - d(q(centres[i]), q(centres[k]))).abs());
                }
            }
            let outer = edges.iter().find(|e| !e.0);
            let mut size = f64::NAN;
            let mut what = String::new();
            if let Some((_, Edge::Path { segs, off })) = outer {
                let (mut lo, mut hi) = ([f64::MAX; 2], [f64::MIN; 2]);
                let (mut lines, mut arcs) = (0, 0);
                for s in segs {
                    match s {
                        Seg::Line { a, b } => {
                            lines += 1;
                            for p in [a, b] {
                                let q = c.part.own(*p);
                                for i in 0..2 {
                                    lo[i] = lo[i].min(q[i]);
                                    hi[i] = hi[i].max(q[i]);
                                }
                            }
                        }
                        Seg::Arc { r, .. } => {
                            arcs += 1;
                            what += &format!(" R{r:.1}");
                        }
                    }
                }
                size = (hi[0] - lo[0] - c.part.w)
                    .abs()
                    .max((hi[1] - lo[1] - c.part.h).abs());
                what = format!("{lines} Linien, {arcs} Bögen{what}, Abw. {off:.2}");
            }
            worst = (worst.0.max(size), worst.1.max(dia), worst.2.max(place));
            if run == 0 {
                let e = &fit.camera;
                let _ = writeln!(
                    said,
                    "{}\n   {} Marken, {:.2} px, Höhe {:.0}, f {:.3}, k {:.3} {:.3}, Druck {:.2} | {} Konturen, {} runde Löcher | {what} | {:.2} mm/px, Grenze {:.2} | {:?} + {:?}",
                    c.name,
                    found.len(),
                    fit.rms,
                    e.place()[2],
                    e.f / (0.75 * pic.w as f64),
                    e.k[0],
                    e.k[1],
                    fit.spread,
                    edges.len(),
                    holes,
                    out.fine,
                    out.level,
                    t1,
                    t2 - t1
                );
            }
        }
        let _ = writeln!(
            said,
            "   größter Fehler aus 3 Fotos: Außenmaß {:.2} mm, Loch {:.2} mm, Lochabstand {:.2} mm",
            worst.0, worst.1, worst.2
        );
        said
    };
    let out: Vec<String> = std::thread::scope(|s| {
        let hs: Vec<_> = cases
            .iter()
            .enumerate()
            .map(|(n, c)| s.spawn(move || run_case(n, c)))
            .collect();
        hs.into_iter().map(|h| h.join().unwrap()).collect()
    });
    print!("{}", out.concat());
    let _ = lay;
}
