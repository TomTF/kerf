//! G-code in the shape of the Fusion plasma post V1.0.49, so Kerf's checks and simulation, and
//! the operator, see the same sequence for both: probe, set Z, pierce height, torch on, pierce
//! delay, down to cut height, lead-in, THC on (M62 P0), contour, THC off (M63 P0), lead-out,
//! torch off, up. The program ends with M30.
//!
//! Probing starts from a low height ([`CamOptions::probe_from`]) and searches only a little
//! below the sheet: a target far below the work zero would lie outside the Z travel, and with
//! soft limits on FluidNC refuses it (ALARM:2). A repeated G0/G1 is left out (modal); G2/G3 are
//! always written.
//!
//! Comments say what each contour is and what the machine lines do, in German or English
//! ([`CamOptions::lang`]); the machine lines are the same in both. Kerf removes comments before
//! sending; they are for the job view and for anyone reading the file. Kerf's UI reads the head
//! line `(THC-Soll: … V)`, in English `(THC target: … V)`: keep its form.

use crate::Lang;
use crate::cam::{CamOptions, DRILL_DIAMETER, PathKind, Plan, Start, Toolpath, estimate_seconds};
use crate::geom::{Vertex, arc_center};
use crate::table::{CARTRIDGES, CutParams};
use std::fmt::Write;

/// The probe searches this far (mm) below the sheet's underside at the work zero: a sheet a
/// bit lower than the one probed before is still found, and the target stays in the travel.
const PROBE_BELOW: f64 = 5.0;
/// ... but never deeper than this (mm) below the work zero: on a thick sheet the target would
/// leave the Z travel (FluidNC refuses it with ALARM:2). The surface is found long before.
const PROBE_MAX: f64 = 20.0;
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

/// A number in a comment: decimal comma in German, point in English.
fn dec(l: Lang, v: f64) -> String {
    l.pick(comma(v), num(v))
}

pub fn clock(secs: f64) -> String {
    let s = secs.round() as u64;
    format!("{}:{:02}", s / 60, s % 60)
}

/// Text for a comment: parentheses would end it early or nest it, a line break or another
/// control character would end or garble it, and readers that strip `;` comments first would cut
/// it. Only ASCII: FluidNC takes every byte from 0x80 up as a realtime command (overrides, jog
/// cancel, door), also inside a comment of a file it runs from SD. Umlauts and the usual signs
/// are spelled out, anything else becomes `?`. Long names are cut to [`MAX_NAME`] characters.
fn plain(s: &str) -> String {
    let mut out = String::new();
    for c in s.chars() {
        match c {
            '(' | ')' => {}
            ';' => out.push(' '),
            c if c.is_ascii_control() => out.push(' '),
            c if c.is_ascii() => out.push(c),
            c => out.push_str(spelled(c)),
        }
    }
    let s = out.trim();
    if s.len() <= MAX_NAME {
        return s.to_string();
    }
    let mut cut = s[..MAX_NAME - 3].trim_end().to_string();
    cut.push_str("...");
    cut
}

/// An ASCII spelling of a character beyond ASCII.
fn spelled(c: char) -> &'static str {
    match c {
        'ä' => "ae",
        'ö' => "oe",
        'ü' => "ue",
        'Ä' => "Ae",
        'Ö' => "Oe",
        'Ü' => "Ue",
        'ß' => "ss",
        'Ø' | 'ø' | '⌀' => "D",
        '°' => "deg",
        '–' | '—' => "-",
        '‘' | '’' | '‚' | '‹' | '›' => "'",
        '“' | '”' | '„' | '«' | '»' => "\"",
        '…' => "...",
        c if c.is_control() || c == '\u{2028}' || c == '\u{2029}' => " ",
        c if c.is_whitespace() => " ",
        _ => "?",
    }
}

/// The program text, with what the controller keeps between lines: the motion mode and the
/// XY position as written.
struct Out {
    g: String,
    /// 0…3 for G0…G3.
    motion: Option<u8>,
    at: (String, String),
}

impl Out {
    fn new() -> Self {
        Self {
            g: String::new(),
            motion: None,
            at: (String::new(), String::new()),
        }
    }

    fn line(&mut self, text: std::fmt::Arguments) {
        let _ = self.g.write_fmt(text);
        self.g.push('\n');
    }

    /// A G1 move: the G word only when the motion mode changes.
    fn feed(&mut self, words: &str) {
        if self.motion == Some(1) {
            self.line(format_args!("{words}"));
        } else {
            self.line(format_args!("G1 {words}"));
            self.motion = Some(1);
        }
    }

    /// A rapid, always with its G0: there are few, and they read better so.
    fn rapid(&mut self, words: &str) {
        self.line(format_args!("G0 {words}"));
        self.motion = Some(0);
    }

    /// A rapid to `x`, `y`, and to `z` if given.
    fn rapid_to(&mut self, (x, y): (f64, f64), z: Option<f64>, note: &str) {
        self.at = (num(x), num(y));
        let z = z.map(|z| format!(" Z{}", num(z))).unwrap_or_default();
        let words = format!("X{} Y{}{z} ({note})", self.at.0, self.at.1);
        self.rapid(&words);
    }

    /// Writes the segment from `a` to `b` (line or arc by `a`'s bulge), with `note` as comment.
    /// A move that ends where the last one did after rounding is left out (an arc would even be
    /// a full circle). `feed` is written with the first move and then cleared.
    fn segment(&mut self, a: Vertex, b: Vertex, feed: &mut Option<f64>, note: &str) {
        let to = (num(b.x), num(b.y));
        if to == self.at {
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
        if as_line(a, b) {
            self.feed(&format!("X{} Y{}{f}{note}", to.0, to.1));
        } else {
            let ((cx, cy), _) = arc_center(a, b);
            let g = if a.b > 0.0 { 3 } else { 2 };
            self.line(format_args!(
                "G{g} X{} Y{} I{} J{}{f}{note}",
                to.0,
                to.1,
                num(cx - a.x),
                num(cy - a.y)
            ));
            self.motion = Some(g);
        }
        self.at = to;
    }
}

/// True if the segment from `a` to `b` is written as a line: straight, or an arc that would not
/// survive as one. A tiny arc would come out with start = end after rounding, which the
/// controller takes as a full circle; a nearly straight one fails the controller's arc check. As
/// lines both are harmless.
pub(crate) fn as_line(a: Vertex, b: Vertex) -> bool {
    let chord = (b.x - a.x).hypot(b.y - a.y);
    let flat = a.b.abs() * chord / 2.0 < MIN_SAGITTA;
    let tiny = chord < 0.01 || (a.b != 0.0 && arc_center(a, b).1 < MIN_RADIUS);
    a.b == 0.0 || flat || tiny
}

/// "Kontur 3/27 - Fussplatte 1: Bohrung 1, D14" ("Contour 3/27 - …: round hole 1, D14") for each
/// toolpath.
fn labels(plan: &Plan, cut: &CutParams, thc: bool, l: Lang) -> Vec<String> {
    let total = plan.toolpaths.len();
    // Pieces of the same hole (or the part's voids): how many, and which one this is.
    let same = |a: &Toolpath, b: &Toolpath| {
        a.part == b.part && b.kind != PathKind::Outer && a.hole == b.hole
    };
    plan.toolpaths
        .iter()
        .enumerate()
        .map(|(i, tp)| {
            let name = plan.parts.get(tp.part).map_or_else(
                || format!("{} {}", l.pick("Teil", "Part"), tp.part + 1),
                |n| plain(n),
            );
            let what = match tp.kind {
                PathKind::Outer => l.pick("Aussenkontur", "outline").to_string(),
                PathKind::Hole | PathKind::SmallHole => {
                    let pieces = plan.toolpaths.iter().filter(|t| same(tp, t)).count();
                    let piece = plan.toolpaths[..=i].iter().filter(|t| same(tp, t)).count();
                    let diameter = tp
                        .path
                        .circle_diameter()
                        .map(|d| dec(l, ((d + cut.kerf) * 10.0).round() / 10.0));
                    let mut what = match (tp.hole, &diameter) {
                        (Some(n), Some(d)) => {
                            format!("{} {}, D{d}", l.pick("Bohrung", "round hole"), n + 1)
                        }
                        (Some(n), None) => format!("{} {}", l.pick("Loch", "hole"), n + 1),
                        (None, _) => l.pick("Innenform", "inner shape").to_string(),
                    };
                    if pieces > 1 {
                        what += &format!(", {} {piece}/{pieces}", l.pick("Stueck", "piece"));
                    }
                    if tp.kind == PathKind::SmallHole {
                        what += if thc {
                            l.pick(", klein, ohne THC", ", small, no THC")
                        } else {
                            l.pick(", klein", ", small")
                        };
                    }
                    what
                }
            };
            format!(
                "{} {}/{total} - {name}: {what}",
                l.pick("Kontur", "Contour"),
                i + 1
            )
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
        return Err(o
            .lang
            .pick(
                "Schneidbahn mit ungültigen Zahlen, kein G-Code erzeugt",
                "Toolpath with invalid numbers, no G-code made",
            )
            .into());
    }
    let l = o.lang;
    let mut out = Out::new();
    let g = &mut out.g;
    let pierces = plan.toolpaths.len();
    let length: f64 = plan.toolpaths.iter().map(|t| t.length()).sum();
    let secs = estimate_seconds(plan, cut, o);
    let _ = writeln!(g, "%");
    // Kerf reads the THC voltage from the start of the file, to set and check it before the
    // start.
    if o.machine.thc {
        let _ = writeln!(
            g,
            "({}: {} V)",
            l.pick("THC-Soll", "THC target"),
            num(cut.volts)
        );
    }
    let _ = writeln!(
        g,
        "{}",
        l.pick(
            format!(
                "(Zuendungen: {pierces}, Schnittlaenge: {} mm, Zeit ca. {})",
                num(length.round()),
                clock(secs)
            ),
            format!(
                "(Pierces: {pierces}, cut length: {} mm, time approx. {})",
                num(length.round()),
                clock(secs)
            ),
        )
    );
    let _ = writeln!(g, "(Kerf: {})", plain(name));
    let _ = writeln!(
        g,
        "(Material: {} {} mm, {} A, {}{}{})",
        plain(&cut.material),
        dec(l, cut.thickness),
        num(cut.current),
        plain(&cut.torch),
        // The standard 45 A cartridge is the default and stays unnamed (older files agree).
        if cut.cartridge == CARTRIDGES[0] {
            String::new()
        } else {
            format!(", {}", plain(&cut.cartridge))
        },
        if cut.checked {
            ""
        } else {
            l.pick(", Richtwerte", ", guide values")
        }
    );
    let parts = plan
        .toolpaths
        .iter()
        .filter(|t| t.kind == PathKind::Outer)
        .count();
    let _ = writeln!(
        g,
        "({}: {parts}, {} {} mm)",
        l.pick("Teile", "Parts"),
        l.pick("Fuge", "kerf width"),
        dec(l, cut.kerf)
    );
    let (feed, pierce_h, cut_h, delay) = (
        num(cut.feed),
        dec(l, cut.pierce_height),
        dec(l, cut.cut_height),
        dec(l, cut.pierce_delay),
    );
    if cut.edge_start {
        let _ = writeln!(
            g,
            "{}",
            l.pick(
                format!(
                    "(Vorschub {feed} mm/min, Schnitthoehe {cut_h} mm, kein Einstechen: Anschnitt an der Blechkante, Wartezeit {delay} s)"
                ),
                format!(
                    "(Feed {feed} mm/min, cut height {cut_h} mm, no pierce: edge start, wait {delay} s)"
                ),
            )
        );
        // The start holes to drill first, from the sheet corner.
        let drills: Vec<&Toolpath> = plan
            .toolpaths
            .iter()
            .filter(|t| t.start == Start::Drill)
            .collect();
        if !drills.is_empty() {
            let _ = writeln!(
                g,
                "{}",
                l.pick(
                    format!(
                        "(Vorher bohren: {} Startbohrungen D{} mm, Mass ab Tafelecke)",
                        drills.len(),
                        num(DRILL_DIAMETER)
                    ),
                    format!(
                        "(Drill first: {} start holes D{} mm, from the sheet corner)",
                        drills.len(),
                        num(DRILL_DIAMETER)
                    ),
                )
            );
            for (k, t) in drills.iter().enumerate() {
                let _ = writeln!(
                    g,
                    "({} {}: X{} Y{})",
                    l.pick("Startbohrung", "Start hole"),
                    k + 1,
                    dec(l, t.pierce.0),
                    dec(l, t.pierce.1)
                );
            }
        }
    } else {
        let _ = writeln!(
            g,
            "{}",
            l.pick(
                format!(
                    "(Vorschub {feed} mm/min, Zuendhoehe {pierce_h} mm, Schnitthoehe {cut_h} mm, Einstechzeit {delay} s)"
                ),
                format!(
                    "(Feed {feed} mm/min, pierce height {pierce_h} mm, cut height {cut_h} mm, pierce delay {delay} s)"
                ),
            )
        );
    }
    // Marked before the cut, by plasma or by hand: "Bohrpunkte markieren" reads them.
    let marks = [
        (l.pick("Bohrpunkt", "Drill point"), &o.mark_points),
        (l.pick("Biegepunkt", "Bend point"), &o.bend_points),
    ];
    for (name, points) in marks {
        for (k, p) in points.iter().enumerate() {
            let (n, x, y) = (k + 1, dec(l, p.0), dec(l, p.1));
            let _ = writeln!(g, "({name} {n}: X{x} Y{y})");
        }
    }
    let probe_from = o.probe_from();
    let probe_to = -(cut.thickness + PROBE_BELOW).min(PROBE_MAX);
    let (from, to, travel) = (dec(l, probe_from), dec(l, probe_to), dec(l, o.probe_offset));
    let probe_feed = num(o.probe_feed);
    let _ = writeln!(
        g,
        "{}",
        l.pick(
            format!("(Antasten ab Z{from} bis Z{to}, F{probe_feed}, Schaltweg {travel} mm)"),
            format!("(Probe from Z{from} to Z{to}, F{probe_feed}, switch travel {travel} mm)"),
        )
    );
    // Whether rapids go round parts already cut (Entwurf M13); the check in the app reads this
    // line to tell "no room" from "switched off".
    let _ = if o.rapid_clearance > 0.0 {
        writeln!(
            g,
            "({}: {} {} mm)",
            l.pick("Eilgaenge", "Rapids"),
            l.pick("um geschnittene Teile, Luft", "round cut parts, air"),
            dec(l, o.rapid_clearance)
        )
    } else {
        writeln!(
            g,
            "({})",
            l.pick("Eilgaenge: gerade, Luft 0", "Rapids: straight, air 0")
        )
    };
    let (lead_in, lead_out, overburn) = (dec(l, o.lead_in), dec(l, o.lead_out), dec(l, o.overburn));
    let _ = writeln!(
        g,
        "{}",
        l.pick(
            format!("(Anschnitt {lead_in} mm, Auslauf {lead_out} mm, Overburn {overburn} mm)"),
            format!("(Lead-in {lead_in} mm, lead-out {lead_out} mm, overburn {overburn} mm)"),
        )
    );
    let _ = writeln!(
        g,
        "{}",
        l.pick(
            "(Nullpunkt: X0 Y0 = Tafelecke, Z0 = Blechoberflaeche, vor jeder Kontur angetastet)",
            "(Work zero: X0 Y0 = sheet corner, Z0 = sheet surface, probed before each contour)",
        )
    );
    let _ = writeln!(
        g,
        "({} {})",
        l.pick("Erzeugt mit Kerf", "Made with Kerf"),
        env!("CARGO_PKG_VERSION")
    );
    let _ = writeln!(
        g,
        "G17 G21 G90 G94 ({})",
        l.pick(
            "XY-Ebene, mm, absolut, mm/min",
            "XY plane, mm, absolute, mm/min"
        )
    );
    let safe = format!(
        "Z{} ({})",
        num(o.safe_z),
        l.pick("sichere Hoehe", "safe height")
    );
    out.rapid(&safe);

    for (n, (tp, label)) in plan
        .toolpaths
        .iter()
        .zip(labels(plan, cut, o.machine.thc, l))
        .enumerate()
    {
        out.line(format_args!(""));
        out.line(format_args!("({label})"));
        let pierce = tp.start == Start::Pierce;
        // An edge or start-hole start probes on solid sheet beside it: over the edge or the
        // hole the floating head would find nothing.
        let probe_at = if pierce {
            tp.pierce
        } else {
            tp.probe.unwrap_or(tp.pierce)
        };
        let to = match tp.start {
            Start::Pierce => l.pick("zum Einstich", "to pierce point"),
            _ => l.pick("zum Antasten", "to probe point"),
        };
        // Around the parts cut already (Entwurf M13): first out of the one just cut, then round.
        if let Some(k) = tp.around {
            for (i, &w) in tp.via.iter().enumerate() {
                let note = match (i, k + 1 == n) {
                    (0, true) => l.pick(
                        format!("aus Kontur {} heraus", k + 1),
                        format!("out of contour {}", k + 1),
                    ),
                    _ => l.pick(
                        format!("um Kontur {} herum", k + 1),
                        format!("around contour {}", k + 1),
                    ),
                };
                out.rapid_to(w, None, &note);
            }
        }
        out.rapid_to(probe_at, None, to);
        if probe_from < o.safe_z {
            out.rapid(&format!(
                "Z{} ({})",
                num(probe_from),
                l.pick("Antasten ab", "probe start")
            ));
        }
        out.line(format_args!(
            "G38.2 Z{} F{} ({})",
            num(probe_to),
            num(o.probe_feed),
            l.pick("Blech antasten", "probe sheet")
        ));
        // FluidNC runs on for its step buffer after the switch has closed: 2.3 mm at F1000. G10 L20
        // takes the place where the torch stands, so it first goes back to where the switch
        // closed (#5063, machine coordinates). Found by tests/fluidnc_firmware.rs.
        out.line(format_args!(
            "G53 G0 Z#5063 ({})",
            l.pick("zurueck zum Kontakt", "back to the contact")
        ));
        out.motion = Some(0);
        out.line(format_args!(
            "G10 L20 P1 Z{} ({})",
            num(-o.probe_offset),
            l.pick("Z0 = Blech", "Z0 = sheet")
        ));
        // After a probe FluidNC takes its position from the step counters, on the step grid
        // (0.075 mm on the X/Y axes); the first arc would start there and fail the arc check
        // (error 33). Restating X and Y puts the position back on the program's.
        let (to, wait) = match tp.start {
            Start::Pierce => (
                l.pick("Zuendhoehe", "pierce height"),
                l.pick("Einstechen", "pierce"),
            ),
            Start::Edge => (
                l.pick(
                    "Schnitthoehe ueber der Blechkante",
                    "cut height over the sheet edge",
                ),
                l.pick(
                    "warten, bis die Kante durch ist",
                    "wait until through the edge",
                ),
            ),
            Start::Drill => (
                l.pick(
                    "Schnitthoehe ueber der Startbohrung",
                    "cut height over the start hole",
                ),
                l.pick(
                    "warten, bis der Rand durch ist",
                    "wait until through the rim",
                ),
            ),
        };
        let start_z = if pierce {
            cut.pierce_height
        } else {
            cut.cut_height
        };
        if probe_at == tp.pierce {
            out.rapid_to(tp.pierce, Some(start_z), to);
        } else {
            // The torch still presses on the sheet: straight up first, or the tip drags over it.
            out.rapid(&format!(
                "Z{} ({})",
                num(o.lift_after_probe(cut)),
                l.pick("abheben", "off the sheet")
            ));
            let over = match tp.start {
                Start::Edge => l.pick("zur Blechkante", "to the sheet edge"),
                _ => l.pick("zur Startbohrung", "to the start hole"),
            };
            out.rapid_to(tp.pierce, None, over);
            out.rapid(&format!("Z{} ({to})", num(start_z)));
        }
        out.line(format_args!(
            "M3 S1000 ({})",
            l.pick("Brenner ein", "torch on")
        ));
        out.line(format_args!("G4 P{} ({wait})", num(cut.pierce_delay)));
        if pierce {
            out.feed(&format!(
                "Z{} F{} ({})",
                num(cut.cut_height),
                num(o.plunge_feed),
                l.pick("Schnitthoehe", "cut height")
            ));
        }
        let start = tp.path.verts[0];
        let mut feed = Some(tp.feed);
        for (i, a) in tp.lead_in.iter().enumerate() {
            let b = tp.lead_in.get(i + 1).copied().unwrap_or(start);
            let note = if i == 0 {
                l.pick("Anschnitt", "lead-in")
            } else {
                ""
            };
            out.segment(*a, b, &mut feed, note);
        }
        if tp.thc {
            out.line(format_args!(
                "M62 P{} ({})",
                o.machine.thc_output,
                l.pick("THC ein", "THC on")
            ));
        }
        let n = tp.path.verts.len();
        for i in 0..n {
            let (a, b) = (tp.path.verts[i], tp.path.verts[(i + 1) % n]);
            out.segment(a, b, &mut feed, "");
        }
        if tp.thc {
            out.line(format_args!(
                "M63 P{} ({})",
                o.machine.thc_output,
                l.pick("THC aus, Hoehe halten", "THC off, hold height")
            ));
        }
        for (i, w) in tp.lead_out.windows(2).enumerate() {
            let note = match (i, tp.kind) {
                (0, PathKind::SmallHole) => l.pick("Ueberbrennen", "overburn"),
                (0, _) => l.pick("Auslauf", "lead-out"),
                _ => "",
            };
            out.segment(w[0], w[1], &mut None, note);
        }
        out.line(format_args!("M5 ({})", l.pick("Brenner aus", "torch off")));
        out.rapid(&safe);
    }
    let g = &mut out.g;
    g.push('\n');
    // No move home at the end: it would cross the cut parts. The head stays up where it is.
    let _ = writeln!(
        g,
        "{}",
        l.pick(
            format!("(Ende: {pierces} Konturen geschnitten)"),
            format!("(End: {pierces} contours cut)"),
        )
    );
    let _ = writeln!(g, "M30");
    let _ = writeln!(g, "%");
    Ok(out.g)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::cam::plan;
    use crate::table::builtin;
    use crate::templates::Template;
    use crate::{Lang, Placement};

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
        assert!(g.contains("(THC-Soll: 137 V)"), "{g}");
        // Per contour: probe, back to the contact, set Z, pierce height, on, delay, down, THC on/off, off.
        assert_eq!(g.matches("G38.2").count(), 2);
        assert_eq!(g.matches("M62 P0").count(), 2);
        assert_eq!(g.matches("M5").count(), 2);
        let i62 = g.find("M62").unwrap();
        let i63 = g.find("M63").unwrap();
        let i5 = g.find("M5").unwrap();
        assert!(i62 < i63 && i63 < i5);
        // Probing from 6 mm, to 8 mm below the surface probed before; then X and Y again, as
        // the probe leaves them on the step grid.
        let pierce = p.toolpaths[0].pierce;
        let (x, y) = (num(pierce.0), num(pierce.1));
        assert!(
            g.contains(&format!(
                "\n\n(Kontur 1/2 - Ring: Bohrung 1, D30)\nG0 X{x} Y{y} (zum Einstich)\nG0 Z6 (Antasten ab)\nG38.2 Z-8 F1000 (Blech antasten)\nG53 G0 Z#5063 (zurueck zum Kontakt)\nG10 L20 P1 Z-1.5 (Z0 = Blech)\nG0 X{x} Y{y} Z3.8 (Zuendhoehe)\n"
            )),
            "{g}"
        );
        assert!(g.contains("(Antasten ab Z6 bis Z-8, F1000, Schaltweg 1,5 mm)"));
        assert!(g.contains("\nM5 (Brenner aus)\nG0 Z15 (sichere Hoehe)\n"));
        // First XY move after the plunge carries the cut feed.
        let after = &g[g.find("G1 Z3.2 F500").unwrap()..];
        assert!(
            after
                .lines()
                .nth(1)
                .unwrap()
                .ends_with(&format!("F{} (Anschnitt)", num(cut.feed))),
            "{after}"
        );
        assert!(g.contains("G3 ") || g.contains("G2 "));
        assert!(g.contains("(Kontur 2/2 - Ring: Aussenkontur)"));
        assert!(g.trim_end().ends_with("M30\n%"));
    }

    #[test]
    fn lists_points_to_mark() {
        let cut = builtin().into_iter().find(|c| c.thickness == 3.0).unwrap();
        let parts = [Placement {
            shape: Template::Circle { d: 80.0 }.shape().unwrap(),
            x: 20.0,
            y: 20.0,
            rot: 0.0,
            name: String::new(),
        }];
        let with = |lang| {
            let o = CamOptions {
                lang,
                bend_points: vec![(50.0, 25.5), (50.0, 90.0)],
                mark_points: vec![(60.0, 60.0)],
                ..CamOptions::default()
            };
            program("Test", &plan(&parts, &cut, &o), &cut, &o).unwrap()
        };
        let de = with(crate::Lang::De);
        assert!(
            de.contains(
                "\n(Bohrpunkt 1: X60 Y60)\n(Biegepunkt 1: X50 Y25,5)\n(Biegepunkt 2: X50 Y90)\n"
            ),
            "{de}"
        );
        assert!(
            with(crate::Lang::En)
                .contains("\n(Drill point 1: X60 Y60)\n(Bend point 1: X50 Y25.5)\n")
        );
    }

    #[test]
    fn comments_stay_comments() {
        assert_eq!(plain("a (b)\nG0 X0; c"), "a b G0 X0  c");
        assert_eq!(
            plain("a\u{2028}G0\u{2029}b\u{85}c\td\u{0}e"),
            "a G0 b c d e"
        );
        let long = plain(&"Ä".repeat(200));
        assert_eq!(long.len(), MAX_NAME);
        assert!(long.ends_with("AeA..."), "{long}");
    }

    #[test]
    fn comments_are_ascii() {
        assert_eq!(
            plain("Flansch Ø80 – „Größe“ 45° Öl Übermaß ‘x’ 漢"),
            "Flansch D80 - \"Groesse\" 45deg Oel Uebermass 'x' ?"
        );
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
            name: "Zündöl – Ø".into(),
        }];
        let p = plan(&parts, &cut, &o);
        let g = program("Blech ß", &p, &cut, &o).unwrap();
        assert!(g.is_ascii(), "{g}");
        assert!(g.contains("(Zuendungen: 2,"), "{g}");
    }

    /// The lines without their comments, as they go to the controller.
    fn machine_lines(g: &str) -> Vec<String> {
        g.lines()
            .map(|l| {
                let mut depth = 0;
                l.chars()
                    .filter(|&c| {
                        depth += i32::from(c == '(');
                        let keep = depth == 0;
                        depth -= i32::from(c == ')');
                        keep
                    })
                    .collect::<String>()
                    .trim()
                    .to_string()
            })
            .collect()
    }

    #[test]
    fn english_differs_only_in_comments() {
        let cut = builtin().into_iter().find(|c| c.thickness == 3.0).unwrap();
        let ring = |name: &str| Placement {
            shape: Template::Ring {
                d: 80.0,
                d_in: 30.0,
            }
            .shape()
            .unwrap(),
            x: 20.0,
            y: 20.0,
            rot: 0.0,
            name: name.into(),
        };
        let small = Placement {
            shape: Template::Ring { d: 40.0, d_in: 5.0 }.shape().unwrap(),
            x: 120.0,
            y: 20.0,
            rot: 0.0,
            name: String::new(),
        };
        let parts = [ring("Zündöl (Ø)"), small];
        let de = CamOptions::default();
        let en = CamOptions {
            lang: Lang::En,
            ..CamOptions::default()
        };
        let g_de = program("Blech", &plan(&parts, &cut, &de), &cut, &de).unwrap();
        let g_en = program("Blech", &plan(&parts, &cut, &en), &cut, &en).unwrap();
        assert_ne!(g_de, g_en);
        assert_eq!(machine_lines(&g_de), machine_lines(&g_en));
        for g in [&g_de, &g_en] {
            assert!(g.is_ascii(), "{g}");
            for line in g.lines() {
                let open = line.matches('(').count();
                assert!(open <= 1 && open == line.matches(')').count(), "{line}");
                assert!(open == 0 || line.trim_end().ends_with(')'), "{line}");
            }
        }
        assert!(
            g_en.starts_with("%\n(THC target: 137 V)\n(Pierces: 4, cut length: "),
            "{g_en}"
        );
        assert!(
            g_en.contains("(Contour 2/4 - Zuendoel D: outline)"),
            "{g_en}"
        );
        assert!(
            g_en.contains(": round hole 1, D5, small, no THC)"),
            "{g_en}"
        );
        assert!(g_en.contains("- Part 2: outline)"), "{g_en}");
        assert!(g_en.contains("(Probe from Z6 to Z-8, F1000, switch travel 1.5 mm)"));
        assert!(
            g_en.contains(" (pierce height)\nM3 S1000 (torch on)\n"),
            "{g_en}"
        );
        assert!(g_en.contains("\n(End: 4 contours cut)\nM30\n"));
        // No German left in the English comments.
        for word in [
            "Kontur", "Brenner", "Hoehe", "hoehe", "Antasten", "Blech ", "Teil", "Bohrung",
        ] {
            assert!(!g_en.contains(word), "{word} in {g_en}");
        }
        assert!(g_de.contains("- Teil 2: Aussenkontur)"), "{g_de}");
    }

    #[test]
    fn header_names_the_cartridge_and_its_current() {
        let o = CamOptions::default();
        let part = Placement {
            shape: Template::Ring { d: 40.0, d_in: 5.0 }.shape().unwrap(),
            x: 20.0,
            y: 20.0,
            rot: 0.0,
            name: String::new(),
        };
        let head = |cut: &CutParams| {
            let g = program(
                "Blech",
                &plan(std::slice::from_ref(&part), cut, &o),
                cut,
                &o,
            )
            .unwrap();
            g.lines()
                .find(|l| l.starts_with("(Material"))
                .unwrap()
                .to_string()
        };
        let pick = |cartridge: &str, material: &str, t: f64| {
            crate::table::builtin()
                .into_iter()
                .find(|c| c.cartridge == cartridge && c.material == material && c.thickness == t)
                .unwrap()
        };
        assert_eq!(
            head(&pick("Standard", "Baustahl", 3.0)),
            "(Material: Baustahl 3 mm, 45 A, Maschinenbrenner)"
        );
        assert_eq!(
            head(&pick("FineCut", "Baustahl", 1.0)),
            "(Material: Baustahl 1 mm, 40 A, Maschinenbrenner, FineCut)"
        );
        assert_eq!(
            head(&pick("FineCut langsam", "Edelstahl", 0.5)),
            "(Material: Edelstahl 0,5 mm, 30 A, Maschinenbrenner, FineCut langsam)"
        );
    }

    #[test]
    fn flat_and_tiny_arcs_become_lines() {
        let mut out = Out::new();
        out.at = ("0".into(), "0".into());
        // 100 mm chord, bulge 1e-7: radius 2.5e8 mm.
        let a = Vertex::new(0.0, 0.0, 1e-7);
        out.segment(a, Vertex::new(100.0, 0.0, 0.0), &mut None, "");
        // Half circle of radius 0.008 mm.
        let a = Vertex::new(0.0, 0.0, 1.0);
        out.segment(a, Vertex::new(0.016, 0.0, 0.0), &mut None, "");
        // A real arc stays one, and takes the feed; the line after it needs its G1 again.
        let mut feed = Some(900.0);
        out.segment(a, Vertex::new(10.0, 0.0, 0.0), &mut feed, "x");
        out.segment(
            Vertex::new(10.0, 0.0, 0.0),
            Vertex::new(20.0, 0.0, 0.0),
            &mut None,
            "",
        );
        assert_eq!(
            out.g,
            "G1 X100 Y0\nX0.016 Y0\nG3 X10 Y0 I5 J0 F900 (x)\nG1 X20 Y0\n"
        );
        assert_eq!(feed, None);
    }

    #[test]
    fn moves_to_the_current_position_are_left_out() {
        let mut out = Out::new();
        out.at = ("10".into(), "0".into());
        let mut feed = Some(900.0);
        // Ends 0.0004 mm away: the same point in 3 decimals. As an arc it would be a full circle.
        let a = Vertex::new(9.9996, 0.0, 1.0);
        out.segment(a, Vertex::new(10.0004, 0.0, 0.0), &mut feed, "");
        assert_eq!(out.g, "");
        assert_eq!(feed, Some(900.0), "the feed goes with the next move");
        out.segment(a, Vertex::new(12.0, 0.0, 0.0), &mut feed, "");
        assert_eq!(out.g, "G3 X12 Y0 I1 J0 F900\n");
    }
}
