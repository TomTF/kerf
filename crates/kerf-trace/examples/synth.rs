//! Made-up photos of a part with known sizes: how close does the way from photo to mm come?
//! `cargo run --release -p kerf-trace --example synth -- <folder for pictures>`

#[path = "../tests/made/mod.rs"]
mod made;

use kerf_trace::camera::fit;
use kerf_trace::fit::{Edge, Seg, edge};
use kerf_trace::outline::{Ask, trace};
use kerf_trace::{P2, marks};
use made::{Case, HOLE, Part, Rng, shoot, usual};
use std::io::Write;

fn main() {
    // Folder for the pictures, photos per case, first letters of the cases.
    let arg = |i| std::env::args().nth(i);
    let dir = &arg(1);
    let runs: u32 = arg(2).and_then(|n| n.parse().ok()).unwrap_or(1);
    let only = arg(3).unwrap_or_default();
    let bright = [0.38, 0.39, 0.41];
    let card = [0.42, 0.28, 0.15];
    let base = usual;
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
        Case {
            top: [0.26, 0.29, 0.28],
            tones: [0.6, 1.35],
            close: 0.85,
            ..base("Kunststoff in drei Tönen, Schatten dunkler")
        },
        Case {
            top: [0.27, 0.27, 0.27],
            tones: [0.6, 1.35],
            close: 0.85,
            ..base("Grau in drei Tönen, Schatten dunkler")
        },
        Case {
            pen: Some((0.5, 0.4, [0.35, 0.35, 0.36])),
            ..base("Bleistift")
        },
        Case {
            pen: Some((0.4, 0.6, [0.10, 0.12, 0.45])),
            tilt: 20.0,
            ..base("Kuli, 20 Grad schräg")
        },
        Case {
            pen: Some((1.5, 1.2, [0.05, 0.05, 0.05])),
            ..base("Filzstift")
        },
    ];
    let run_case = &|n: usize, c: &Case| {
        use std::fmt::Write as _;
        let mut said = String::new();
        let mut rng = Rng(0x1234_5678_9abc + n as u64 * 7919);
        let mut worst = (0f64, 0f64, 0f64);
        for run in 0..runs {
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
            let Some(out) = trace(
                &pic,
                &fit,
                &found,
                Ask {
                    thick: if c.pen.is_some() { 0.0 } else { c.thick },
                    pen: c.pen.map(|p| p.1),
                    ..Ask::default()
                },
            ) else {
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
            // Every point of the edges against the truth.
            let mut away: Vec<(f64, P2)> = out
                .loops
                .iter()
                .flat_map(|l| &l.pts)
                .map(|p| (c.part.off(*p), c.part.own(*p)))
                .collect();
            away.sort_by(|a, b| a.0.abs().total_cmp(&b.0.abs()));
            if let (Some(mid), Some(most), Some(last)) = (
                away.get(away.len() / 2),
                away.get(away.len() * 95 / 100),
                away.last(),
            ) {
                let _ = writeln!(
                    said,
                    "   Punkte neben der wahren Kante: Mitte {:.2}, 95 % unter {:.2}, größter {:.2} mm bei {:.0},{:.0}",
                    mid.0.abs(),
                    most.0.abs(),
                    last.0,
                    last.1[0],
                    last.1[1]
                );
            }
            let weak: Vec<String> = out
                .loops
                .iter()
                .flat_map(|l| &l.weak)
                .map(|w| {
                    format!(
                        "{:.0}{}",
                        w.len.min(999.0),
                        if w.covered { "m" } else { "" }
                    )
                })
                .collect();
            let _ = writeln!(said, "   unsicher: {}", weak.join(" "));
            let sizes: Vec<String> = out
                .loops
                .iter()
                .map(|l| {
                    let b = l
                        .pts
                        .iter()
                        .fold([f64::MAX, f64::MIN, f64::MAX, f64::MIN], |b, p| {
                            [
                                b[0].min(p[0]),
                                b[1].max(p[0]),
                                b[2].min(p[1]),
                                b[3].max(p[1]),
                            ]
                        });
                    format!(
                        "{}{:.0}x{:.0}@{:.0},{:.0}",
                        if l.hole { "-" } else { "+" },
                        b[1] - b[0],
                        b[3] - b[2],
                        b[0],
                        b[2]
                    )
                })
                .collect();
            let _ = writeln!(said, "   Konturen: {}", sizes.join(" "));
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
            "   größter Fehler aus {runs} Fotos: Außenmaß {:.2} mm, Loch {:.2} mm, Lochabstand {:.2} mm",
            worst.0, worst.1, worst.2
        );
        said
    };
    let out: Vec<String> = std::thread::scope(|s| {
        let hs: Vec<_> = cases
            .iter()
            .enumerate()
            .filter(|(_, c)| c.name.starts_with(&only))
            .map(|(n, c)| s.spawn(move || run_case(n, c)))
            .collect();
        hs.into_iter().map(|h| h.join().unwrap()).collect()
    });
    print!("{}", out.concat());
}
