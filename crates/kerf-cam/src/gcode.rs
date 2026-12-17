//! G-code in the shape of the Fusion plasma post V1.0.49, so Kerf's checks and simulation, and
//! the operator, see the same sequence for both: probe, set Z, pierce height, torch on, pierce
//! delay, down to cut height, lead-in, THC on (M62 P0), contour, THC off (M63 P0), lead-out,
//! torch off, up. The program ends with M30.
//!
//! Comments say what each contour is and what the machine lines do. Kerf removes them before
//! sending; they are for the job view and for anyone reading the file. Kerf's UI reads the head
//! lines `(THC-Soll: … V)` and `(Zündungen: …, Schnittlänge: … mm, Zeit ca. …)`: keep their form.

use crate::cam::{CamOptions, PathKind, Plan, estimate_seconds};
use crate::geom::{Vertex, arc_center};
use crate::table::CutParams;
use std::fmt::Write;

/// Probe target below the work zero (work Z, mm), as the post writes it.
const PROBE_TO: f64 = -50.0;
/// Arcs that bulge less than this (mm) are written as lines: FluidNC computes in 32-bit floats,
/// and a nearly straight arc has a radius so large that its own arc check fails (error 33).
const MIN_SAGITTA: f64 = 0.002;
/// Arcs with a smaller radius (mm) are written as lines.
const MIN_RADIUS: f64 = 0.01;
/// Names in comments are cut to this many characters.
const MAX_NAME: usize = 80;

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

/// Text for a comment: parentheses would end it early or nest it, a line break (also the
/// Unicode ones) or another control character would end or garble it, and readers that strip
/// `;` comments first would cut it. Long names are cut to [`MAX_NAME`] characters.
fn plain(s: &str) -> String {
    let s: String = s
        .chars()
        .filter(|c| !matches!(c, '(' | ')'))
        .map(|c| {
            if c == ';' || c == '\u{2028}' || c == '\u{2029}' || c.is_control() {
                ' '
            } else {
                c
            }
        })
        .collect();
    let s = s.trim();
    if s.chars().count() <= MAX_NAME {
        return s.to_string();
    }
    let mut cut: String = s.chars().take(MAX_NAME - 1).collect();
    cut.truncate(cut.trim_end().len());
    cut.push('…');
    cut
}

/// Writes the segment from `a` to `b` (line or arc by `a`'s bulge), with `note` as comment.
/// `at` is the position as last written; a move that ends there after rounding is left out (an
/// arc would even be a full circle). `feed` is written with the first move and then cleared.
fn segment(
    out: &mut String,
    at: &mut (String, String),
    a: Vertex,
    b: Vertex,
    feed: &mut Option<f64>,
    note: &str,
) {
    let to = (num(b.x), num(b.y));
    if to == *at {
        return;
    }
    let f = feed
        .take()
        .map(|f| format!(" F{}", num(f)))
        .unwrap_or_default();
    let note = if note.is_empty() {
        String::new()
    } else {
        format!(" ({note})")
    };
    let chord = (b.x - a.x).hypot(b.y - a.y);
    // A tiny arc would come out with start = end after rounding, which the controller takes as
    // a full circle; a nearly straight one fails the controller's arc check. As lines both are
    // harmless.
    let flat = a.b.abs() * chord / 2.0 < MIN_SAGITTA;
    let tiny = chord < 0.01 || (a.b != 0.0 && arc_center(a, b).1 < MIN_RADIUS);
    if a.b == 0.0 || flat || tiny {
        let _ = writeln!(out, "G1 X{} Y{}{f}{note}", to.0, to.1);
    } else {
        let ((cx, cy), _) = arc_center(a, b);
        let g = if a.b > 0.0 { 3 } else { 2 };
        let _ = writeln!(
            out,
            "G{g} X{} Y{} I{} J{}{f}{note}",
            to.0,
            to.1,
            num(cx - a.x),
            num(cy - a.y)
        );
    }
    *at = to;
}

/// "Kontur 3/27 – Fußplatte 1: Loch 1 von 4, Ø14" for each toolpath.
fn labels(plan: &Plan, cut: &CutParams) -> Vec<String> {
    let total = plan.toolpaths.len();
    let holes_of = |part: usize| {
        plan.toolpaths
            .iter()
            .filter(|t| t.part == part && t.kind != PathKind::Outer)
            .count()
    };
    let mut seen: Vec<(usize, usize)> = Vec::new(); // (part, holes so far)
    plan.toolpaths
        .iter()
        .enumerate()
        .map(|(i, tp)| {
            let name = plan
                .parts
                .get(tp.part)
                .map_or_else(|| format!("Teil {}", tp.part + 1), |n| plain(n));
            let what = match tp.kind {
                PathKind::Outer => "Außenkontur".to_string(),
                PathKind::Hole | PathKind::SmallHole => {
                    let n = match seen.iter_mut().find(|(p, _)| *p == tp.part) {
                        Some((_, n)) => {
                            *n += 1;
                            *n
                        }
                        None => {
                            seen.push((tp.part, 1));
                            1
                        }
                    };
                    let size = tp
                        .path
                        .circle_diameter()
                        .map(|d| format!(", Ø{}", comma(((d + cut.kerf) * 10.0).round() / 10.0)))
                        .unwrap_or_default();
                    let small = if tp.kind == PathKind::SmallHole {
                        ", klein, ohne THC"
                    } else {
                        ""
                    };
                    format!("Loch {n} von {}{size}{small}", holes_of(tp.part))
                }
            };
            format!("Kontur {}/{total} – {name}: {what}", i + 1)
        })
        .collect()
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
    // Kerf reads these two lines from the start of the file: the THC voltage to set and check
    // before the start, and the summary on the sheet.
    let _ = writeln!(g, "(THC-Soll: {} V)", num(cut.volts));
    let _ = writeln!(
        g,
        "(Zündungen: {pierces}, Schnittlänge: {} mm, Zeit ca. {})",
        num(length.round()),
        clock(secs)
    );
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
    let parts = plan
        .toolpaths
        .iter()
        .filter(|t| t.kind == PathKind::Outer)
        .count();
    let _ = writeln!(g, "(Teile: {parts}, Fuge {} mm)", comma(cut.kerf));
    let _ = writeln!(
        g,
        "(Vorschub {} mm/min, Zündhöhe {} mm, Schnitthöhe {} mm, Einstechzeit {} s)",
        num(cut.feed),
        comma(cut.pierce_height),
        comma(cut.cut_height),
        comma(cut.pierce_delay),
    );
    let _ = writeln!(
        g,
        "(Nullpunkt: X0 Y0 = Tafelecke, Z0 = Blechoberfläche, vor jeder Kontur angetastet)"
    );
    let _ = writeln!(g, "G17 G21 G90 G94 (XY-Ebene, mm, absolut, mm/min)");
    let _ = writeln!(g, "G0 Z{} (sichere Höhe)", num(o.safe_z));

    for (tp, label) in plan.toolpaths.iter().zip(labels(plan, cut)) {
        let _ = writeln!(g, "({label})");
        let _ = writeln!(g, "G0 X{} Y{}", num(tp.pierce.0), num(tp.pierce.1));
        let _ = writeln!(
            g,
            "G38.2 Z{} F{} (Blech antasten)",
            num(PROBE_TO),
            num(o.probe_feed)
        );
        let _ = writeln!(g, "G10 L20 P1 Z{} (Z0 = Blech)", num(-o.probe_offset));
        let _ = writeln!(g, "G0 Z{} (Zündhöhe)", num(cut.pierce_height));
        let _ = writeln!(g, "M3 S1000 (Brenner ein)");
        let _ = writeln!(g, "G4 P{} (Einstechen)", num(cut.pierce_delay));
        let _ = writeln!(
            g,
            "G1 Z{} F{} (Schnitthöhe)",
            num(cut.cut_height),
            num(o.plunge_feed)
        );
        let mut at = (num(tp.pierce.0), num(tp.pierce.1));
        let start = tp.path.verts[0];
        let mut feed = Some(tp.feed);
        for (i, a) in tp.lead_in.iter().enumerate() {
            let b = tp.lead_in.get(i + 1).copied().unwrap_or(start);
            let note = if i == 0 { "Anschnitt" } else { "" };
            segment(&mut g, &mut at, *a, b, &mut feed, note);
        }
        if tp.thc {
            let _ = writeln!(g, "M62 P0 (THC ein)");
        }
        let n = tp.path.verts.len();
        for i in 0..n {
            let (a, b) = (tp.path.verts[i], tp.path.verts[(i + 1) % n]);
            segment(&mut g, &mut at, a, b, &mut feed, "");
        }
        if tp.thc {
            let _ = writeln!(g, "M63 P0 (THC aus, Höhe halten)");
        }
        for (i, w) in tp.lead_out.windows(2).enumerate() {
            let note = match (i, tp.kind) {
                (0, PathKind::SmallHole) => "Überbrennen",
                (0, _) => "Auslauf",
                _ => "",
            };
            segment(&mut g, &mut at, w[0], w[1], &mut None, note);
        }
        let _ = writeln!(g, "M5 (Brenner aus)");
        let _ = writeln!(g, "G0 Z{}", num(o.safe_z));
    }
    // No move home at the end: it would cross the cut parts. The head stays up where it is.
    let _ = writeln!(g, "(Ende: {pierces} Konturen geschnitten)");
    let _ = writeln!(g, "M30");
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
                .ends_with(&format!("F{} (Anschnitt)", num(cut.feed))),
            "{after}"
        );
        assert!(g.contains("G3 ") || g.contains("G2 "));
        assert!(g.contains("(Kontur 1/2 – Ring: Loch 1 von 1, Ø30)"), "{g}");
        assert!(g.contains("(Kontur 2/2 – Ring: Außenkontur)"));
        assert!(g.trim_end().ends_with("M30\n%"));
    }

    #[test]
    fn comments_stay_comments() {
        assert_eq!(plain("a (b)\nG0 X0; c"), "a b G0 X0  c");
        assert_eq!(
            plain("a\u{2028}G0\u{2029}b\u{85}c\td\u{0}e"),
            "a G0 b c d e"
        );
        let long = plain(&"Ä".repeat(200));
        assert_eq!(long.chars().count(), MAX_NAME);
        assert!(long.ends_with("Ä…"));
    }

    #[test]
    fn flat_and_tiny_arcs_become_lines() {
        let mut g = String::new();
        let mut at = ("0".to_string(), "0".to_string());
        // 100 mm chord, bulge 1e-7: radius 2.5e8 mm.
        let a = Vertex::new(0.0, 0.0, 1e-7);
        segment(
            &mut g,
            &mut at,
            a,
            Vertex::new(100.0, 0.0, 0.0),
            &mut None,
            "",
        );
        // Half circle of radius 0.008 mm.
        let a = Vertex::new(0.0, 0.0, 1.0);
        segment(
            &mut g,
            &mut at,
            a,
            Vertex::new(0.016, 0.0, 0.0),
            &mut None,
            "",
        );
        // A real arc stays one, and takes the feed.
        let mut feed = Some(900.0);
        segment(
            &mut g,
            &mut at,
            a,
            Vertex::new(10.0, 0.0, 0.0),
            &mut feed,
            "x",
        );
        assert_eq!(g, "G1 X100 Y0\nG1 X0.016 Y0\nG3 X10 Y0 I5 J0 F900 (x)\n");
        assert_eq!(feed, None);
    }

    #[test]
    fn moves_to_the_current_position_are_left_out() {
        let mut g = String::new();
        let mut at = ("10".to_string(), "0".to_string());
        let mut feed = Some(900.0);
        // Ends 0.0004 mm away: the same point in 3 decimals. As an arc it would be a full circle.
        let a = Vertex::new(9.9996, 0.0, 1.0);
        segment(
            &mut g,
            &mut at,
            a,
            Vertex::new(10.0004, 0.0, 0.0),
            &mut feed,
            "",
        );
        assert_eq!(g, "");
        assert_eq!(feed, Some(900.0), "the feed goes with the next move");
        segment(
            &mut g,
            &mut at,
            a,
            Vertex::new(12.0, 0.0, 0.0),
            &mut feed,
            "",
        );
        assert_eq!(g, "G3 X12 Y0 I1 J0 F900\n");
    }
}
