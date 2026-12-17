//! G-code in the shape of the Fusion plasma post V1.0.49, so Kerf's checks and simulation, and
//! the operator, see the same sequence for both: probe, set Z, pierce height, torch on, pierce
//! delay, down to cut height, lead-in, THC on (M62 P0), contour, THC off (M63 P0), lead-out,
//! torch off, up.

use crate::cam::{CamOptions, PathKind, Plan, estimate_seconds};
use crate::geom::{Vertex, arc_center};
use crate::table::CutParams;
use std::fmt::Write;

/// Probe target below the work zero (work Z, mm), as the post writes it.
const PROBE_TO: f64 = -50.0;

/// Number with up to three decimals, no trailing zeros.
pub fn num(v: f64) -> String {
    let s = format!("{:.3}", (v * 1000.0).round() / 1000.0);
    let s = s.trim_end_matches('0').trim_end_matches('.');
    if s == "-0" { "0".into() } else { s.into() }
}

fn comma(v: f64) -> String {
    num(v).replace('.', ",")
}

pub fn clock(secs: f64) -> String {
    let s = secs.round() as u64;
    format!("{}:{:02}", s / 60, s % 60)
}

/// Text for a comment: parentheses would end it early or nest it.
fn plain(s: &str) -> String {
    s.replace(['(', ')'], "")
}

/// Writes the segment from `a` to `b` (line or arc by `a`'s bulge).
fn segment(out: &mut String, a: Vertex, b: Vertex, feed: Option<f64>) {
    let f = feed.map(|f| format!(" F{}", num(f))).unwrap_or_default();
    // A tiny arc would come out with start = end after rounding, which the controller takes as
    // a full circle. As a line it is harmless.
    if a.b == 0.0 || (b.x - a.x).hypot(b.y - a.y) < 0.01 {
        let _ = writeln!(out, "G1 X{} Y{}{f}", num(b.x), num(b.y));
    } else {
        let ((cx, cy), _) = arc_center(a, b);
        let g = if a.b > 0.0 { 3 } else { 2 };
        let _ = writeln!(
            out,
            "G{g} X{} Y{} I{} J{}{f}",
            num(b.x),
            num(b.y),
            num(cx - a.x),
            num(cy - a.y)
        );
    }
}

/// The whole program. `name` goes into the first comment. Fails if a number is not finite.
pub fn program(name: &str, plan: &Plan, cut: &CutParams, o: &CamOptions) -> Result<String, String> {
    let finite = plan.toolpaths.iter().all(|t| {
        t.path
            .verts
            .iter()
            .chain(&t.lead_in)
            .chain(&t.lead_out)
            .all(|v| v.x.is_finite() && v.y.is_finite() && v.b.is_finite())
    }) && [
        cut.feed,
        cut.pierce_height,
        cut.cut_height,
        cut.pierce_delay,
        o.safe_z,
    ]
    .iter()
    .all(|v| v.is_finite());
    if !finite {
        return Err("Schneidbahn mit ungültigen Zahlen, kein G-Code erzeugt".into());
    }
    let mut g = String::new();
    let pierces = plan.toolpaths.len();
    let length: f64 = plan.toolpaths.iter().map(|t| t.length()).sum();
    let secs = estimate_seconds(plan, cut, o);
    let _ = writeln!(g, "%");
    let _ = writeln!(g, "(Kerf: {})", plain(name));
    let _ = writeln!(
        g,
        "(Material: {} {} mm, {} A, {}{})",
        plain(&cut.material),
        comma(cut.thickness),
        num(cut.current),
        plain(&cut.torch),
        if cut.checked { "" } else { ", Richtwerte" }
    );
    let _ = writeln!(
        g,
        "(Vorschub {} mm/min, Zündhöhe {}, Schnitthöhe {}, Einstechzeit {} s, Fuge {})",
        num(cut.feed),
        comma(cut.pierce_height),
        comma(cut.cut_height),
        comma(cut.pierce_delay),
        comma(cut.kerf)
    );
    // Kerf reads this line to set and check the THC before the start.
    let _ = writeln!(g, "(THC-Soll: {} V)", num(cut.volts));
    let _ = writeln!(
        g,
        "(Zündungen: {pierces}, Schnittlänge: {} mm, Zeit ca. {})",
        num(length.round()),
        clock(secs)
    );
    let _ = writeln!(g, "G17 G21 G90 G94");
    let _ = writeln!(g, "G0 Z{}", num(o.safe_z));

    let mut counter: Vec<(usize, usize)> = Vec::new(); // (part, holes so far)
    for tp in &plan.toolpaths {
        let label = match tp.kind {
            PathKind::Outer => "Außenkontur".to_string(),
            PathKind::Hole | PathKind::SmallHole => {
                let n = match counter.iter_mut().find(|(p, _)| *p == tp.part) {
                    Some((_, n)) => {
                        *n += 1;
                        *n
                    }
                    None => {
                        counter.push((tp.part, 1));
                        1
                    }
                };
                if tp.kind == PathKind::SmallHole {
                    format!("Loch {n}, klein")
                } else {
                    format!("Loch {n}")
                }
            }
        };
        let _ = writeln!(g, "(Teil {}: {label})", tp.part + 1);
        let _ = writeln!(g, "G0 X{} Y{}", num(tp.pierce.0), num(tp.pierce.1));
        let _ = writeln!(g, "G38.2 Z{} F{}", num(PROBE_TO), num(o.probe_feed));
        let _ = writeln!(g, "G10 L20 P1 Z{}", num(-o.probe_offset));
        let _ = writeln!(g, "G0 Z{}", num(cut.pierce_height));
        let _ = writeln!(g, "M3 S1000");
        let _ = writeln!(g, "G4 P{}", num(cut.pierce_delay));
        let _ = writeln!(g, "G1 Z{} F{}", num(cut.cut_height), num(o.plunge_feed));
        let start = tp.path.verts[0];
        let mut feed = Some(tp.feed);
        for (i, a) in tp.lead_in.iter().enumerate() {
            let b = tp.lead_in.get(i + 1).copied().unwrap_or(start);
            segment(&mut g, *a, b, feed.take());
        }
        if tp.thc {
            let _ = writeln!(g, "M62 P0");
        }
        let n = tp.path.verts.len();
        for i in 0..n {
            segment(
                &mut g,
                tp.path.verts[i],
                tp.path.verts[(i + 1) % n],
                feed.take(),
            );
        }
        if tp.thc {
            let _ = writeln!(g, "M63 P0");
        }
        for w in tp.lead_out.windows(2) {
            segment(&mut g, w[0], w[1], None);
        }
        let _ = writeln!(g, "M5");
        let _ = writeln!(g, "G0 Z{}", num(o.safe_z));
    }
    // No move home at the end: it would cross the cut parts. The head stays up where it is.
    let _ = writeln!(g, "%");
    Ok(g)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Placement;
    use crate::cam::plan;
    use crate::table::builtin;
    use crate::templates::Template;

    #[test]
    fn numbers() {
        assert_eq!(num(1.5), "1.5");
        assert_eq!(num(-0.0001), "0");
        assert_eq!(num(2500.0), "2500");
        assert_eq!(num(0.4142), "0.414");
        assert_eq!(clock(75.4), "1:15");
    }

    #[test]
    fn writes_the_post_sequence() {
        let cut = builtin().into_iter().find(|c| c.thickness == 3.0).unwrap();
        let o = CamOptions::default();
        let parts = [Placement {
            shape: Template::Ring {
                d: 80.0,
                d_in: 30.0,
            }
            .shape()
            .unwrap(),
            x: 20.0,
            y: 20.0,
            rot: 0.0,
            name: "Ring".into(),
        }];
        let p = plan(&parts, &cut, &o);
        let g = program("Test", &p, &cut, &o).unwrap();
        assert!(g.contains("(THC-Soll: 127 V)"), "{g}");
        // Per contour: probe, set Z, pierce height, on, delay, down, THC on/off, off.
        assert_eq!(g.matches("G38.2").count(), 2);
        assert_eq!(g.matches("M62 P0").count(), 2);
        assert_eq!(g.matches("M5").count(), 2);
        let i62 = g.find("M62").unwrap();
        let i63 = g.find("M63").unwrap();
        let i5 = g.find("M5").unwrap();
        assert!(i62 < i63 && i63 < i5);
        // First XY move after the plunge carries the cut feed.
        let after = &g[g.find("G1 Z1.5 F500").unwrap()..];
        assert!(
            after
                .lines()
                .nth(1)
                .unwrap()
                .ends_with(&format!("F{}", num(cut.feed))),
            "{after}"
        );
        assert!(g.contains("G3 ") || g.contains("G2 "));
    }
}
