//! Audit of Kerf's G-code: plan → program → read back → compare with the drawing.
//!
//! The reader here is independent of the UI's (`ui/src/lib/job/program.ts`) and of the planner:
//! it takes the program text, rebuilds every cut from G0/G1/G2/G3 with I/J and checks it
//! against the nominal part geometry. Checked per cut: kerf offset (half the kerf, outwards on
//! outlines, inwards on holes), direction (outlines CW, holes CCW), lead-ins and -outs only in
//! the scrap, pierce clearance, holes before their outline, arc radii as FluidNC checks them,
//! and the words FluidNC v4 accepts. The "Fixed bugs" section holds the cases this audit found.

#[path = "common/random.rs"]
mod random;

use kerf_cam::cam::{
    CamOptions, DRILL_DIAMETER, EdgeHoles, PathKind, Plan, Start, Toolpath, placed, plan,
};
use kerf_cam::gcode::program;
use kerf_cam::geom::{Contour, Vertex};
use kerf_cam::nest::{Sheet, arrange};
use kerf_cam::table::{CutParams, builtin};
use kerf_cam::templates::Template;
use kerf_cam::{Lang, Placement, Shape};
use std::f64::consts::PI;

type P = (f64, f64);

/// Pierce clearance the planner promises (`PIERCE_CLEAR` in cam.rs).
const PIERCE_CLEAR: f64 = 2.5;
/// Rounding of the program (3 decimals) plus arc slack.
const TOL: f64 = 0.003;
/// How close a cut of a cleaned drawing stays to half the kerf (`OFFSET_TOL` in cam.rs).
const CLEANED_TOL: f64 = 0.01;
/// FluidNC (like Grbl) rejects an arc whose start and end radius differ by more than 0.005 mm
/// and more than 0.1 % of the radius (error 33).
const ARC_DR: f64 = 0.005;
/// ... and in any case by more than this (mm).
const ARC_DR_MAX: f64 = 0.5;
/// Values written with 3 decimals are this close (mm) to what was meant.
const HALF_DIGIT: f64 = 0.0005;
/// The probe must stay in the Z travel: with Z0 on the sheet, the bottom of the travel is this
/// far (mm) below it (kerf-sim: sheet at machine Z −80, travel down to −100).
const TRAVEL_BELOW_SHEET: f64 = 20.0;
/// Larger arc radii lose too much in FluidNC's 32-bit floats: I/J of 10 m keep about 1 µm, the
/// arc check then hangs on rounding of the program's 3 decimals.
const MAX_RADIUS: f64 = 1.0e4;

fn steel(t: f64) -> CutParams {
    builtin()
        .into_iter()
        .find(|c| c.material == "Baustahl" && c.thickness == t && c.torch == "Maschinenbrenner")
        .unwrap()
}

fn at(shape: Shape, x: f64, y: f64, rot: f64, name: &str) -> Placement {
    Placement {
        shape,
        x,
        y,
        rot,
        name: name.into(),
    }
}

fn tpl(t: Template) -> Shape {
    t.shape().unwrap()
}

fn poly(pts: &[(f64, f64, f64)]) -> Contour {
    Contour {
        verts: pts.iter().map(|&(x, y, b)| Vertex::new(x, y, b)).collect(),
    }
}

fn dist(a: P, b: P) -> f64 {
    (a.0 - b.0).hypot(a.1 - b.1)
}

// ---------------------------------------------------------------------------------------------
// Reader
// ---------------------------------------------------------------------------------------------

#[derive(Debug, Clone, Copy)]
enum Kind {
    Line,
    Arc { cw: bool, c: P },
}

/// One XY feed move with the torch on.
#[derive(Debug, Clone, Copy)]
struct Mv {
    from: P,
    to: P,
    kind: Kind,
    feed: f64,
}

/// Everything between M3 and M5.
#[derive(Debug, Default)]
struct Cut {
    pierce: P,
    pierce_z: f64,
    cut_z: Option<f64>,
    dwell: Option<f64>,
    moves: Vec<Mv>,
    /// Move index at which M62 P0 / M63 P0 came.
    thc_on: Vec<usize>,
    thc_off: Vec<usize>,
    comment: String,
    line: usize,
}

#[derive(Debug, Default)]
struct Read {
    cuts: Vec<Cut>,
    rapids: Vec<(P, P)>,
    issues: Vec<String>,
    max_dr: f64,
    arcs: usize,
    /// Lines that go to the controller (no comment-only lines, no `%`).
    sent: usize,
    z_travel: f64,
    probe_travel: f64,
    torch_at_end: bool,
    thc_at_end: bool,
    end_z: f64,
    program_end: bool,
    /// F words that repeat the modal feed.
    same_f: usize,
    /// Feed moves that do not move.
    zero_moves: usize,
}

const G_OK: [f64; 11] = [0.0, 1.0, 2.0, 3.0, 4.0, 10.0, 17.0, 21.0, 38.2, 90.0, 94.0];
const M_OK: [f64; 6] = [2.0, 3.0, 5.0, 30.0, 62.0, 63.0];
const LETTERS: &str = "GMXYZIJFPSL";

/// Plain decimal: no exponent, no sign but `-`, no `-0`, at most 3 decimals, no trailing zeros.
fn number_ok(s: &str) -> bool {
    let body = s.strip_prefix('-').unwrap_or(s);
    let (int, frac) = match body.split_once('.') {
        Some((i, f)) => (i, Some(f)),
        None => (body, None),
    };
    let digits = |t: &str| !t.is_empty() && t.bytes().all(|b| b.is_ascii_digit());
    if !digits(int) || (int.len() > 1 && int.starts_with('0')) {
        return false;
    }
    if let Some(f) = frac
        && (!digits(f) || f.len() > 3 || f.ends_with('0'))
    {
        return false;
    }
    !(s.starts_with('-') && body.bytes().all(|b| b == b'0' || b == b'.'))
}

fn has(list: &[f64], v: f64) -> bool {
    list.iter().any(|x| (x - v).abs() < 1e-9)
}

/// Reads the program as FluidNC would run it (comments and `%` dropped like Kerf does).
fn read(g: &str) -> Read {
    let mut r = Read::default();
    let mut pos = [0.0f64; 3];
    let mut motion = -1.0;
    let mut absolute = true;
    let mut feed = 0.0;
    let (mut g17, mut g21, mut g90, mut g94) = (false, false, false, false);
    let (mut torch, mut thc, mut probed, mut zeroed) = (false, false, false, false);
    let mut cut: Option<Cut> = None;
    let mut comment = String::new();
    let mut moved = false;
    let mut ended = false;
    // After a probe FluidNC takes X/Y from the step counters (a 0.075 mm grid on the Corgi):
    // an arc before X and Y are restated would fail its arc check.
    let mut xy_unsure = false;
    // The torch stands where the switch closed.
    let mut at_contact = false;
    for (i, raw) in g.lines().enumerate() {
        let line = i + 1;
        let mut issue = |t: String| r.issues.push(format!("line {line}: {t} [{raw}]"));
        // FluidNC takes every byte from 0x80 up as a realtime command, also in a comment.
        if !raw.is_ascii() {
            issue("byte beyond ASCII".into());
        }
        let mut code = String::new();
        let mut note = String::new();
        let mut depth = 0;
        for ch in raw.chars() {
            match ch {
                '(' => {
                    if depth > 0 {
                        issue("nested comment".into());
                    }
                    depth += 1;
                }
                ')' if depth == 0 => issue("')' outside a comment".into()),
                ')' => depth -= 1,
                ';' if depth == 0 => break,
                _ if depth > 0 => note.push(ch),
                _ => code.push(ch),
            }
        }
        if depth > 0 {
            issue("comment not closed on its line".into());
        }
        // Only a comment on a line of its own names what follows.
        if !note.is_empty() && code.trim().is_empty() {
            comment = note;
        }
        let code = code.split_whitespace().collect::<Vec<_>>().join(" ");
        if code.is_empty() || code == "%" {
            continue;
        }
        r.sent += 1;
        if code.len() > 80 {
            issue(format!("{} characters", code.len()));
        }
        if ended {
            issue("after the program end".into());
        }
        // Back to where the switch closed: only right after the probe.
        if code == "G53 G0 Z#5063" {
            if motion != 38.2 || torch {
                issue("back to the contact, but not after a probe".into());
            }
            motion = 0.0;
            at_contact = true;
            continue;
        }
        let mut words: Vec<(char, f64)> = Vec::new();
        for tok in code.split(' ') {
            let mut ch = tok.chars();
            let l = ch.next().unwrap_or(' ');
            let num = ch.as_str();
            if !LETTERS.contains(l) {
                issue(format!("unexpected word {tok}"));
            }
            if !number_ok(num) {
                issue(format!("number format {tok}"));
            }
            match num.parse::<f64>() {
                Ok(v) if v.is_finite() => words.push((l, v)),
                _ => issue(format!("not a number: {tok}")),
            }
        }
        let get = |l: char| words.iter().find(|w| w.0 == l).map(|w| w.1);
        let gs: Vec<f64> = words.iter().filter(|w| w.0 == 'G').map(|w| w.1).collect();
        let ms: Vec<f64> = words.iter().filter(|w| w.0 == 'M').map(|w| w.1).collect();
        for v in &gs {
            if !has(&G_OK, *v) {
                issue(format!("G{v} not expected for FluidNC"));
            }
        }
        for v in &ms {
            if !has(&M_OK, *v) {
                issue(format!("M{v} not expected for FluidNC"));
            }
        }
        g17 |= has(&gs, 17.0);
        g21 |= has(&gs, 21.0);
        g90 |= has(&gs, 90.0);
        g94 |= has(&gs, 94.0);
        if has(&gs, 91.0) {
            absolute = false;
        }
        if let Some(f) = get('F') {
            if (f - feed).abs() < 1e-9 {
                r.same_f += 1;
            }
            feed = f;
        }
        if has(&ms, 62.0) && get('P') == Some(0.0) {
            if !torch {
                issue("THC on with the torch off".into());
            }
            thc = true;
            if let Some(c) = cut.as_mut() {
                c.thc_on.push(c.moves.len());
            }
        }
        if has(&ms, 63.0) && get('P') == Some(0.0) {
            thc = false;
            if let Some(c) = cut.as_mut() {
                c.thc_off.push(c.moves.len());
            }
        }
        if has(&ms, 5.0) {
            if thc {
                issue("THC still on at torch off".into());
            }
            if let Some(c) = cut.take() {
                r.cuts.push(c);
            }
            torch = false;
            probed = false;
            zeroed = false;
        }
        if has(&ms, 3.0) {
            if torch {
                issue("M3 with the torch on".into());
            }
            if !probed || !zeroed {
                issue("pierce without probing the sheet first".into());
            }
            torch = true;
            cut = Some(Cut {
                pierce: (pos[0], pos[1]),
                pierce_z: pos[2],
                comment: comment.clone(),
                line,
                ..Default::default()
            });
        }
        if has(&ms, 2.0) || has(&ms, 30.0) {
            r.program_end = true;
            ended = true;
        }
        if has(&gs, 4.0) {
            if let Some(c) = cut.as_mut() {
                c.dwell = get('P');
            }
            continue;
        }
        if has(&gs, 10.0) {
            if get('L') != Some(20.0) || get('P') != Some(1.0) {
                issue("G10 other than L20 P1".into());
            }
            if torch {
                issue("G10 with the torch on".into());
            }
            if !at_contact {
                issue("G10 where the probe came to a stop, not where it touched".into());
            }
            if let Some(z) = get('Z') {
                pos[2] = z;
                zeroed = true;
            }
            continue;
        }
        for m in [0.0, 1.0, 2.0, 3.0, 38.2] {
            if has(&gs, m) {
                motion = m;
            }
        }
        let axes = [get('X'), get('Y'), get('Z')];
        if motion == 38.2 && axes[2].is_some() {
            xy_unsure = true;
        } else if axes[0].is_some() && axes[1].is_some() && (motion == 0.0 || motion == 1.0) {
            xy_unsure = false;
        } else if xy_unsure && (motion == 2.0 || motion == 3.0) {
            issue("arc after a probe without X and Y restated (error 33)".into());
        }
        if axes.iter().all(Option::is_none) {
            if get('I').is_some() || get('J').is_some() {
                issue("arc without end point (full circle)".into());
            }
            continue;
        }
        at_contact = false;
        if !moved && !(g17 && g21 && g90 && g94) {
            issue("motion before G17 G21 G90 G94".into());
        }
        moved = true;
        let mut to = pos;
        for k in 0..3 {
            if let Some(v) = axes[k] {
                to[k] = if absolute { v } else { pos[k] + v };
            }
        }
        let xy = ((pos[0], pos[1]), (to[0], to[1]));
        let xy_moved = dist(xy.0, xy.1) > 1e-9;
        if motion == 0.0 {
            if torch {
                issue("rapid with the torch on".into());
            }
            if xy_moved && pos[2] <= 0.0 {
                issue("drags over the sheet: not lifted after the probe".into());
            }
            if xy_moved {
                r.rapids.push(xy);
            }
            r.z_travel += (to[2] - pos[2]).abs();
        } else if motion == 38.2 {
            if xy_moved {
                issue("probe with XY".into());
            }
            if to[2] >= pos[2] || torch || feed <= 0.0 {
                issue("probe not downwards, without feed or with the torch on".into());
            }
            if to[2] < -TRAVEL_BELOW_SHEET {
                issue(format!("probe target Z{} below the Z travel", to[2]));
            }
            // It stops on the sheet; the G10 L20 that follows says where that is.
            to[2] = 0.0;
            r.probe_travel += pos[2];
            r.z_travel += pos[2];
            probed = true;
        } else if motion < 0.0 {
            issue("motion without a motion mode".into());
        } else {
            if feed <= 0.0 {
                issue("feed move without F".into());
            }
            r.z_travel += (to[2] - pos[2]).abs();
            if !xy_moved && (to[2] - pos[2]).abs() < 1e-9 {
                // Also an arc: start = end is a full circle to the controller.
                r.zero_moves += 1;
                issue("move to the current position".into());
            }
            if motion == 1.0 && !xy_moved {
                if let Some(c) = cut.as_mut() {
                    c.cut_z = Some(to[2]);
                }
            } else {
                if (to[2] - pos[2]).abs() > 1e-9 {
                    issue("XY move that changes Z".into());
                }
                let kind = if motion == 1.0 {
                    Kind::Line
                } else {
                    let (i, j) = (get('I'), get('J'));
                    if i.is_none() && j.is_none() {
                        issue("arc without I/J".into());
                    }
                    let c = (pos[0] + i.unwrap_or(0.0), pos[1] + j.unwrap_or(0.0));
                    let (r0, r1) = (dist(xy.0, c), dist(xy.1, c));
                    let dr = (r0 - r1).abs();
                    r.max_dr = r.max_dr.max(dr);
                    r.arcs += 1;
                    if dr > ARC_DR && (dr > ARC_DR_MAX || dr > 0.001 * r0) {
                        issue(format!("FluidNC rejects this arc: radius {r0} vs {r1}"));
                    }
                    if r0 > MAX_RADIUS {
                        issue(format!(
                            "arc radius {r0:.0} mm: too large for float32 in FluidNC"
                        ));
                    }
                    Kind::Arc {
                        cw: motion == 2.0,
                        c,
                    }
                };
                match cut.as_mut() {
                    Some(c) => c.moves.push(Mv {
                        from: xy.0,
                        to: xy.1,
                        kind,
                        feed,
                    }),
                    None => issue("feed move with the torch off".into()),
                }
            }
        }
        pos = to;
    }
    if let Some(c) = cut.take() {
        r.cuts.push(c);
    }
    r.torch_at_end = torch;
    r.thc_at_end = thc;
    r.end_z = pos[2];
    r
}

// ---------------------------------------------------------------------------------------------
// Geometry (independent of kerf_cam::geom)
// ---------------------------------------------------------------------------------------------

/// Signed sweep of a G2/G3 from `from` to `to` around `c`.
fn arc_sweep(from: P, to: P, c: P, cw: bool) -> f64 {
    let a0 = (from.1 - c.1).atan2(from.0 - c.0);
    let a1 = (to.1 - c.1).atan2(to.0 - c.0);
    let mut s = if cw { a0 - a1 } else { a1 - a0 }.rem_euclid(2.0 * PI);
    if s < 1e-12 {
        s = 2.0 * PI;
    }
    if cw { -s } else { s }
}

/// Points along a move, both ends included.
fn samples(m: &Mv) -> Vec<P> {
    match m.kind {
        Kind::Line => {
            let n = ((dist(m.from, m.to) / 0.25).ceil() as usize).clamp(1, 4000);
            (0..=n)
                .map(|k| {
                    let t = k as f64 / n as f64;
                    (
                        m.from.0 + (m.to.0 - m.from.0) * t,
                        m.from.1 + (m.to.1 - m.from.1) * t,
                    )
                })
                .collect()
        }
        Kind::Arc { cw, c } => {
            let (r0, r1) = (dist(m.from, c), dist(m.to, c));
            let sweep = arc_sweep(m.from, m.to, c, cw);
            let a0 = (m.from.1 - c.1).atan2(m.from.0 - c.0);
            let step = (0.25 / r0.max(1e-6)).min(2f64.to_radians());
            let n = ((sweep.abs() / step).ceil() as usize).clamp(2, 20000);
            (0..=n)
                .map(|k| {
                    let t = k as f64 / n as f64;
                    let (a, r) = (a0 + sweep * t, r0 + (r1 - r0) * t);
                    (c.0 + r * a.cos(), c.1 + r * a.sin())
                })
                .collect()
        }
    }
}

fn path_points(moves: &[Mv]) -> Vec<P> {
    let mut out: Vec<P> = Vec::new();
    for m in moves {
        let s = samples(m);
        let skip = usize::from(!out.is_empty());
        out.extend(s.into_iter().skip(skip));
    }
    out
}

fn shoelace(pts: &[P]) -> f64 {
    let n = pts.len();
    (0..n)
        .map(|i| {
            let (a, b) = (pts[i], pts[(i + 1) % n]);
            a.0 * b.1 - b.0 * a.1
        })
        .sum::<f64>()
        / 2.0
}

/// Centre and radius of the bulge arc from `a` to `b`.
fn bulge_centre(a: Vertex, b: Vertex) -> (P, f64) {
    let (dx, dy) = (b.x - a.x, b.y - a.y);
    let c = dx.hypot(dy);
    let s = a.b.abs() * c / 2.0;
    let r = (c * c / 4.0 + s * s) / (2.0 * s);
    let h = (r - s) * a.b.signum();
    let (nx, ny) = (-dy / c, dx / c);
    (((a.x + b.x) / 2.0 + nx * h, (a.y + b.y) / 2.0 + ny * h), r)
}

fn seg_dist(a: Vertex, b: Vertex, p: P) -> f64 {
    let (pa, pb) = ((a.x, a.y), (b.x, b.y));
    if a.b == 0.0 || dist(pa, pb) < 1e-12 {
        let (dx, dy) = (b.x - a.x, b.y - a.y);
        let l2 = dx * dx + dy * dy;
        let t = if l2 == 0.0 {
            0.0
        } else {
            (((p.0 - a.x) * dx + (p.1 - a.y) * dy) / l2).clamp(0.0, 1.0)
        };
        return dist(p, (a.x + dx * t, a.y + dy * t));
    }
    let (c, r) = bulge_centre(a, b);
    let sweep = 4.0 * a.b.atan();
    let a0 = (a.y - c.1).atan2(a.x - c.0);
    let d = (((p.1 - c.1).atan2(p.0 - c.0) - a0) * sweep.signum()).rem_euclid(2.0 * PI);
    if d <= sweep.abs() {
        (dist(p, c) - r).abs()
    } else {
        dist(p, pa).min(dist(p, pb))
    }
}

fn contour_dist(c: &Contour, p: P) -> f64 {
    let n = c.verts.len();
    (0..n)
        .map(|i| seg_dist(c.verts[i], c.verts[(i + 1) % n], p))
        .fold(f64::INFINITY, f64::min)
}

/// Points along a nominal contour: at most `step` apart, arcs within 0.001 mm.
fn contour_points(c: &Contour, step: f64) -> Vec<P> {
    let n = c.verts.len();
    let mut out = Vec::new();
    for i in 0..n {
        let (a, b) = (c.verts[i], c.verts[(i + 1) % n]);
        if a.b == 0.0 || dist((a.x, a.y), (b.x, b.y)) == 0.0 {
            let k = ((dist((a.x, a.y), (b.x, b.y)) / step).ceil() as usize).max(1);
            out.extend((0..k).map(|j| {
                let t = j as f64 / k as f64;
                (a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)
            }));
        } else {
            let (cc, r) = bulge_centre(a, b);
            let sweep = 4.0 * a.b.atan();
            let a0 = (a.y - cc.1).atan2(a.x - cc.0);
            let sag = if r > 0.001 {
                2.0 * (1.0 - 0.001 / r).acos()
            } else {
                PI
            };
            let da = (step / r).min(sag).max(1e-4);
            let k = ((sweep.abs() / da).ceil() as usize).max(1);
            out.extend((0..k).map(|j| {
                let t = a0 + sweep * j as f64 / k as f64;
                (cc.0 + r * t.cos(), cc.1 + r * t.sin())
            }));
        }
    }
    out
}

/// Cavalier's offset of the drawn contour by half the kerf, as a reference for the cut: every
/// piece, slivers left out, largest first (an outline's own path, then voids behind slots
/// narrower than the kerf). `None` if the offset itself does not keep half the kerf from the
/// drawing (the planner then uses a cleaned drawing).
fn reference(target: &Contour, outer: bool, k: f64) -> Option<Vec<Contour>> {
    let ccw = target.with_ccw(true);
    let mut pieces: Vec<Contour> = ccw
        .offset(if outer { -k } else { k })
        .into_iter()
        .filter(|p| p.area().abs() > 1e-3)
        .collect();
    pieces.sort_by(|a, b| b.area().abs().total_cmp(&a.area().abs()));
    let true_to_drawing = pieces.iter().all(|p| {
        contour_points(p, 0.5)
            .into_iter()
            .all(|q| (contour_dist(target, q) - k).abs() <= 0.01)
    });
    // An outline's offset is larger than the drawing (a sliver along one edge is no offset).
    let grows = !outer
        || pieces
            .first()
            .is_some_and(|p| p.area().abs() > target.area().abs());
    (!pieces.is_empty() && true_to_drawing && grows).then_some(pieces)
}

/// Points along one segment from `a` to `b` (line or bulge arc), both ends included.
fn open_points(a: Vertex, b: Vertex, step: f64) -> Vec<P> {
    let n = 1 + (seg_len(a, b) / step).ceil() as usize;
    if a.b == 0.0 || dist((a.x, a.y), (b.x, b.y)) == 0.0 {
        return (0..=n)
            .map(|k| {
                let t = k as f64 / n as f64;
                (a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)
            })
            .collect();
    }
    let (c, r) = bulge_centre(a, b);
    let a0 = (a.y - c.1).atan2(a.x - c.0);
    let sweep = 4.0 * a.b.atan();
    (0..=n)
        .map(|k| {
            let t = a0 + sweep * k as f64 / n as f64;
            (c.0 + r * t.cos(), c.1 + r * t.sin())
        })
        .collect()
}

fn seg_len(a: Vertex, b: Vertex) -> f64 {
    let chord = dist((a.x, a.y), (b.x, b.y));
    if a.b == 0.0 || chord == 0.0 {
        return chord;
    }
    bulge_centre(a, b).1 * (4.0 * a.b.atan()).abs()
}

fn inside(poly: &[P], p: P) -> bool {
    let n = poly.len();
    let mut c = false;
    for i in 0..n {
        let (a, b) = (poly[i], poly[(i + n - 1) % n]);
        if (a.1 > p.1) != (b.1 > p.1) && p.0 < (b.0 - a.0) * (p.1 - a.1) / (b.1 - a.1) + a.0 {
            c = !c;
        }
    }
    c
}

/// Distance from `q` to the polyline `pts` (closed when `closed`).
fn polyline_dist(pts: &[P], q: P, closed: bool) -> f64 {
    let n = pts.len();
    let last = if closed { n } else { n - 1 };
    (0..last)
        .map(|i| {
            let a = Vertex::new(pts[i].0, pts[i].1, 0.0);
            let b = Vertex::new(pts[(i + 1) % n].0, pts[(i + 1) % n].1, 0.0);
            seg_dist(a, b, q)
        })
        .fold(f64::INFINITY, f64::min)
}

/// A part as drawn, in sheet coordinates.
struct Nominal {
    shape: Shape,
    polys: Vec<Vec<P>>,
    /// Bounding box of the outline, grown by 5 mm.
    bbox: (f64, f64, f64, f64),
}

impl Nominal {
    fn new(p: &Placement) -> Self {
        let shape = placed(&p.shape, p);
        let polys: Vec<Vec<P>> = std::iter::once(&shape.outer)
            .chain(&shape.holes)
            .map(|c| contour_points(c, 1.0))
            .collect();
        let b = shape.outer.bbox();
        Self {
            shape,
            polys,
            bbox: (b.min_x - 5.0, b.min_y - 5.0, b.max_x + 5.0, b.max_y + 5.0),
        }
    }

    fn near(&self, q: P) -> bool {
        q.0 >= self.bbox.0 && q.1 >= self.bbox.1 && q.0 <= self.bbox.2 && q.1 <= self.bbox.3
    }

    /// In the part's material (inside the outline, outside every hole).
    fn material(&self, q: P) -> bool {
        self.near(q) && inside(&self.polys[0], q) && !self.polys[1..].iter().any(|h| inside(h, q))
    }

    /// Distance to the nearest drawn edge.
    fn edge(&self, q: P) -> f64 {
        std::iter::once(&self.shape.outer)
            .chain(&self.shape.holes)
            .map(|c| contour_dist(c, q))
            .fold(f64::INFINITY, f64::min)
    }
}

// ---------------------------------------------------------------------------------------------
// Audit
// ---------------------------------------------------------------------------------------------

struct Audit {
    plan: Plan,
    gcode: String,
    read: Read,
    faults: Vec<String>,
    /// Largest distance of a contour from the ideal kerf offset, minus half the kerf (mm).
    max_off: f64,
}

impl Audit {
    fn assert_clean(&self) {
        assert!(
            self.faults.is_empty(),
            "{} faults:\n{}",
            self.faults.len(),
            self.faults.join("\n")
        );
    }
}

/// The lines without their comments and blank lines, as they go to the controller.
fn machine_lines(g: &str) -> Vec<String> {
    g.lines()
        .map(|l| {
            let mut depth = 0;
            let code: String = l
                .chars()
                .filter(|&c| {
                    depth += i32::from(c == '(');
                    let keep = depth == 0;
                    depth -= i32::from(c == ')');
                    keep
                })
                .collect();
            code.split_whitespace().collect::<Vec<_>>().join(" ")
        })
        .filter(|l| !l.is_empty())
        .collect()
}

fn audit(parts: &[Placement], cut: &CutParams, o: &CamOptions) -> Audit {
    // The same job in the other language: the same machine lines, its comments as clean.
    let other = CamOptions {
        lang: o.lang.pick(Lang::En, Lang::De),
        ..o.clone()
    };
    let other_gcode = program("Audit", &plan(parts, cut, &other), cut, &other).expect("program");
    let other_read = read(&other_gcode);
    let plan = plan(parts, cut, o);
    let gcode = program("Audit", &plan, cut, o).expect("program");
    let read = read(&gcode);
    let mut f = read.issues.clone();
    f.extend(
        other_read
            .issues
            .iter()
            .map(|i| format!("{:?} program: {i}", other.lang)),
    );
    if machine_lines(&other_gcode) != machine_lines(&gcode) {
        f.push(format!(
            "{:?} program differs beyond its comments",
            other.lang
        ));
    }
    let k = cut.kerf / 2.0;
    let nominal: Vec<Nominal> = parts.iter().map(Nominal::new).collect();
    if read.cuts.len() != plan.toolpaths.len() || other_read.cuts.len() != plan.toolpaths.len() {
        f.push(format!(
            "{} cuts in the program ({} in the {:?} one), {} toolpaths planned",
            read.cuts.len(),
            other_read.cuts.len(),
            other.lang,
            plan.toolpaths.len()
        ));
        return Audit {
            plan,
            gcode,
            read,
            faults: f,
            max_off: 0.0,
        };
    }
    let mut max_off: f64 = 0.0;
    for (n, (c, tp)) in read.cuts.iter().zip(&plan.toolpaths).enumerate() {
        let tag = format!(
            "cut {n} (part {}, {:?}, line {})",
            tp.part + 1,
            tp.kind,
            c.line
        );
        let own = &nominal[tp.part];
        // Names beyond ASCII are spelled out in the program (see the byte check in `read`).
        let name = &parts[tp.part].name;
        for (lang, c) in [(o.lang, c), (other.lang, &other_read.cuts[n])] {
            let label = format!(
                "{} {}/{} - ",
                lang.pick("Kontur", "Contour"),
                n + 1,
                plan.toolpaths.len()
            );
            if !c.comment.starts_with(&label)
                || (name.is_ascii() && !c.comment[label.len()..].starts_with(&format!("{name}:")))
            {
                f.push(format!("{tag}: comment '{}' names another part", c.comment));
            }
        }
        if (c.pierce_z - cut.pierce_height).abs() > HALF_DIGIT {
            f.push(format!("{tag}: pierced at Z{}", c.pierce_z));
        }
        // An edge start fires at cut height: no move down to it.
        let cut_z = if cut.edge_start {
            c.cut_z.or(Some(c.pierce_z))
        } else {
            c.cut_z
        };
        if cut_z.is_none_or(|z| (z - cut.cut_height).abs() > HALF_DIGIT) {
            f.push(format!("{tag}: cut height {cut_z:?}"));
        }
        if c.dwell
            .is_none_or(|d| (d - cut.pierce_delay).abs() > HALF_DIGIT)
        {
            f.push(format!("{tag}: pierce delay {:?}", c.dwell));
        }
        let (n_in, n_body) = (tp.lead_in.len(), tp.path.verts.len());
        let n_out = tp.lead_out.len().saturating_sub(1);
        if c.moves.len() != n_in + n_body + n_out {
            f.push(format!(
                "{tag}: {} moves, {n_in}+{n_body}+{n_out} planned",
                c.moves.len()
            ));
            continue;
        }
        let (lead_in, rest) = c.moves.split_at(n_in);
        let (body, lead_out) = rest.split_at(n_body);
        let thc_ok = if tp.thc {
            c.thc_on == [n_in] && c.thc_off == [n_in + n_body]
        } else {
            c.thc_on.is_empty() && c.thc_off.is_empty()
        };
        if !thc_ok {
            f.push(format!(
                "{tag}: THC on at {:?}, off at {:?}",
                c.thc_on, c.thc_off
            ));
        }
        if dist(c.pierce, tp.pierce) > 0.001 {
            f.push(format!(
                "{tag}: pierce {:?}, planned {:?}",
                c.pierce, tp.pierce
            ));
        }
        if (c.moves[0].feed - tp.feed).abs() > HALF_DIGIT
            || body.iter().any(|m| (m.feed - tp.feed).abs() > HALF_DIGIT)
        {
            f.push(format!("{tag}: feed is not {}", tp.feed));
        }
        // Closed, in the right direction, with arcs in the sense of the drawing.
        if dist(body[0].from, body[n_body - 1].to) > 0.002 {
            f.push(format!("{tag}: contour does not close"));
        }
        for (i, m) in body.iter().enumerate() {
            let b = tp.path.verts[i].b;
            if let Kind::Arc { cw, .. } = m.kind
                && (b == 0.0 || (b < 0.0) != cw)
            {
                f.push(format!(
                    "{tag}: move {i} is G{} for bulge {b}",
                    if cw { 2 } else { 3 }
                ));
            }
        }
        let pts = path_points(body);
        let ccw = shoelace(&pts) > 0.0;
        if ccw != (tp.kind != PathKind::Outer) {
            f.push(format!("{tag}: runs {}", if ccw { "CCW" } else { "CW" }));
        }
        // The contour this cut compensates.
        // The contour this cut compensates: the outline, the drawn hole it lies in, or else the
        // outline again (a void behind a slot narrower than the kerf, outside the material).
        let hole = own
            .shape
            .holes
            .iter()
            .find(|h| h.contains(pts[0].0, pts[0].1));
        let target: &Contour = match (tp.kind, hole) {
            (PathKind::Outer, _) | (_, None) => &own.shape.outer,
            (_, Some(h)) => h,
        };
        let void = tp.kind != PathKind::Outer && hole.is_none();
        if void
            && !plan.warnings.iter().any(|w| {
                w.starts_with(&format!("{}:", parts[tp.part].name))
                    && w.contains(o.lang.pick(
                        "Schlitz schmaler als die Fuge",
                        "slot narrower than the kerf",
                    ))
            })
        {
            f.push(format!(
                "{tag}: inner loop outside the drawn holes without a warning"
            ));
        }
        // Where cavalier's offset of the drawing is wrong, the planner offsets a cleaned drawing
        // (µm edges and arcs removed) and promises 0.01 mm.
        let reference = reference(target, std::ptr::eq(target, &own.shape.outer), k);
        let tol = if reference.is_some() {
            TOL
        } else {
            CLEANED_TOL
        };
        let off = pts
            .iter()
            .map(|q| (contour_dist(target, *q) - k).abs())
            .fold(0.0, f64::max);
        max_off = max_off.max(off);
        if off > tol {
            f.push(format!(
                "{tag}: contour is up to {off:.4} mm off the kerf offset"
            ));
        }
        // The cut follows the reference offset all the way (also into corners and narrow
        // places as far as the kerf gets).
        if let Some(refs) = &reference
            && let Some(r) = refs
                .iter()
                .min_by(|a, b| contour_dist(a, pts[0]).total_cmp(&contour_dist(b, pts[0])))
            && let Some((q, d)) = contour_points(r, 0.5)
                .into_iter()
                .map(|q| (q, polyline_dist(&pts, q, true)))
                .find(|(_, d)| *d > 0.01)
        {
            f.push(format!(
                "{tag}: reference offset at {q:?} is {d:.3} mm from the cut"
            ));
        }
        // Body, lead-in and lead-out: never in material, kerf never on a drawn edge.
        let leads = [path_points(lead_in), path_points(lead_out)].concat();
        for (what, set) in [("contour", &pts), ("lead-in/out", &leads)] {
            for (pi, part) in nominal.iter().enumerate() {
                if let Some(q) = set.iter().find(|q| part.material(**q)) {
                    f.push(format!(
                        "{tag}: {what} in the material of part {} at {q:?}",
                        pi + 1
                    ));
                }
                let tol = if pi == tp.part { tol } else { TOL };
                if let Some((q, d)) = set
                    .iter()
                    .filter(|q| part.near(**q))
                    .map(|q| (q, part.edge(*q)))
                    .find(|(_, d)| *d < k - tol)
                {
                    f.push(format!(
                        "{tag}: {what} kerf cuts into part {} at {q:?} ({d:.3} mm from its edge)",
                        pi + 1
                    ));
                }
            }
        }
        // The pierce crater stays off the finished edges.
        if own.material(c.pierce) {
            f.push(format!("{tag}: pierce {:?} in the material", c.pierce));
        }
        if tp.kind != PathKind::SmallHole {
            let d = own.edge(c.pierce);
            if d < PIERCE_CLEAR - TOL {
                f.push(format!(
                    "{tag}: pierce clearance {d:.2} mm below {PIERCE_CLEAR} mm at {:?}",
                    c.pierce
                ));
            }
        }
    }
    // Every contour once, holes before their outline; a part the planner gave up on not at all.
    for (i, p) in parts.iter().enumerate() {
        let warned = |what: &str| {
            plan.warnings
                .iter()
                .filter(|w| w.starts_with(&format!("{}:", p.name)) && w.contains(what))
                .count()
        };
        let mine: Vec<(usize, &Toolpath)> = plan
            .toolpaths
            .iter()
            .enumerate()
            .filter(|(_, t)| t.part == i)
            .collect();
        if warned(
            o.lang
                .pick("Teil wird nicht geschnitten", "the part is not cut"),
        ) > 0
        {
            if !mine.is_empty() {
                f.push(format!("part {}: cut although given up", i + 1));
            }
            continue;
        }
        let outer: Vec<usize> = mine
            .iter()
            .filter(|m| m.1.kind == PathKind::Outer)
            .map(|m| m.0)
            .collect();
        if outer.len() != 1 {
            f.push(format!("part {}: {} outlines cut", i + 1, outer.len()));
        }
        if outer.first().is_some_and(|o| mine.iter().any(|m| m.0 > *o)) {
            f.push(format!("part {}: a hole is cut after the outline", i + 1));
        }
        // Drawn holes with a cut (a hole with a narrow neck is cut in pieces).
        let drawn = &nominal[i].shape.holes;
        let mut cut_holes: Vec<usize> = mine
            .iter()
            .filter(|m| m.1.kind != PathKind::Outer)
            .filter_map(|m| {
                let v = m.1.path.verts[0];
                (0..drawn.len()).find(|&h| drawn[h].contains(v.x, v.y))
            })
            .collect();
        let pieces = cut_holes.len();
        cut_holes.sort_unstable();
        cut_holes.dedup();
        // Holes left: smaller than the kerf, too small for a start hole, or all of them when
        // only the outlines are cut (a sheet too thick to pierce, chosen so in Schneiden).
        let skipped = if cut.edge_start && o.edge_holes == EdgeHoles::Skip {
            drawn.len()
        } else {
            warned(o.lang.pick("kleiner als die Fuge", "smaller than the kerf"))
                + warned(o.lang.pick(
                    "zu klein für eine Startbohrung",
                    "too small for a start hole",
                ))
        };
        if cut_holes.len() + skipped != drawn.len() {
            f.push(format!(
                "part {}: {} holes cut + {skipped} skipped of {}",
                i + 1,
                cut_holes.len(),
                drawn.len()
            ));
        }
        if pieces > cut_holes.len() && warned(o.lang.pick("Engstelle", "neck")) == 0 {
            f.push(format!(
                "part {}: a hole cut in pieces without a warning",
                i + 1
            ));
        }
    }
    // A part in another part's hole, at any depth, is cut before that hole frees its slug.
    for (i, ni) in nominal.iter().enumerate() {
        let Some(v) = ni.shape.outer.verts.first() else {
            continue;
        };
        let last = plan.toolpaths.iter().rposition(|t| t.part == i);
        for (n, tp) in plan.toolpaths.iter().enumerate() {
            if tp.part != i
                && tp.kind != PathKind::Outer
                && tp.path.contains(v.x, v.y)
                && last.is_some_and(|l| l > n)
            {
                f.push(format!(
                    "part {}: cut after the hole of part {} it lies in",
                    i + 1,
                    tp.part + 1
                ));
            }
        }
    }
    if read.torch_at_end || read.thc_at_end || read.end_z < o.safe_z - HALF_DIGIT {
        f.push(format!(
            "program ends with torch {}, THC {}, Z{}",
            read.torch_at_end, read.thc_at_end, read.end_z
        ));
    }
    Audit {
        plan,
        gcode,
        read,
        faults: f,
        max_off,
    }
}

fn job(parts: &[Placement]) -> Audit {
    audit(parts, &steel(3.0), &CamOptions::default())
}

// ---------------------------------------------------------------------------------------------
// Fidelity: what is cut is what was drawn
// ---------------------------------------------------------------------------------------------

#[test]
fn reader_accepts_only_clean_numbers() {
    for ok in ["0", "1.5", "-2.25", "1000", "38.2", "0.001"] {
        assert!(number_ok(ok), "{ok}");
    }
    for bad in [
        "-0", "-0.000", "1.500", "1e5", "+1", ".5", "1.2345", "01", "1,5", "",
    ] {
        assert!(!number_ok(bad), "{bad}");
    }
}

#[test]
fn rectangle() {
    let a = job(&[at(
        tpl(Template::Rect {
            w: 120.0,
            h: 60.0,
            r: 0.0,
        }),
        20.0,
        30.0,
        0.0,
        "Rechteck",
    )]);
    a.assert_clean();
    // Sheet frame: the cut outline is the placed box grown by half the kerf.
    let k = steel(3.0).kerf / 2.0;
    let n = a.plan.toolpaths[0].path.verts.len();
    let pts = path_points(&a.read.cuts[0].moves[1..1 + n]);
    let min_x = pts.iter().map(|p| p.0).fold(f64::INFINITY, f64::min);
    let max_y = pts.iter().map(|p| p.1).fold(f64::NEG_INFINITY, f64::max);
    assert!((min_x - (20.0 - k)).abs() < 1e-3, "{min_x}");
    assert!((max_y - (90.0 + k)).abs() < 1e-3, "{max_y}");
    // Area of the rectangle grown by k: w·h + 2k(w + h) + πk².
    let area = shoelace(&pts).abs();
    let want = 120.0 * 60.0 + 2.0 * k * 180.0 + PI * k * k;
    assert!((area - want).abs() < 0.05, "{area} vs {want}");
}

#[test]
fn circle_and_ring() {
    let a = job(&[
        at(
            tpl(Template::Circle { d: 80.0 }),
            20.0,
            20.0,
            0.0,
            "Scheibe",
        ),
        at(
            tpl(Template::Ring {
                d: 120.0,
                d_in: 60.0,
            }),
            150.0,
            20.0,
            0.0,
            "Ring",
        ),
    ]);
    a.assert_clean();
    // Circles stay arcs: no G1 in a contour body.
    for (c, tp) in a.read.cuts.iter().zip(&a.plan.toolpaths) {
        let body = &c.moves[tp.lead_in.len()..tp.lead_in.len() + tp.path.verts.len()];
        assert!(body.iter().all(|m| matches!(m.kind, Kind::Arc { .. })));
    }
}

#[test]
fn plates_with_big_and_small_holes() {
    let a = job(&[
        at(
            tpl(Template::HolePlate {
                w: 200.0,
                h: 120.0,
                r: 10.0,
                hole_d: 22.0,
                inset: 25.0,
                nx: 2,
                ny: 2,
            }),
            20.0,
            20.0,
            0.0,
            "Fußplatte",
        ),
        at(
            tpl(Template::HolePlate {
                w: 100.0,
                h: 60.0,
                r: 0.0,
                hole_d: 6.0,
                inset: 12.0,
                nx: 3,
                ny: 2,
            }),
            250.0,
            20.0,
            0.0,
            "Lochblech",
        ),
        at(
            tpl(Template::Flange {
                d: 220.0,
                d_in: 80.0,
                n: 8,
                pcd: 170.0,
                hole_d: 18.0,
            }),
            20.0,
            180.0,
            0.0,
            "Flansch",
        ),
    ]);
    a.assert_clean();
    assert!(
        a.plan
            .toolpaths
            .iter()
            .any(|t| t.kind == PathKind::SmallHole)
    );
}

/// Outline with a convex and a concave arc, a slot hole and a rounded-square hole.
fn arcs_both_ways() -> Shape {
    Shape {
        outer: poly(&[
            (0.0, 0.0, 0.0),
            (100.0, 0.0, 0.3),
            (100.0, 60.0, -0.25),
            (0.0, 60.0, 0.0),
        ]),
        holes: vec![
            // Slot, drawn clockwise on purpose.
            poly(&[
                (36.0, 22.0, 0.0),
                (54.0, 22.0, 1.0),
                (54.0, 38.0, 0.0),
                (36.0, 38.0, 1.0),
            ])
            .reversed(),
            tpl(Template::Rect {
                w: 16.0,
                h: 16.0,
                r: 4.0,
            })
            .outer
            .transformed(0.0, 74.0, 18.0),
        ],
    }
}

#[test]
fn arcs_in_both_directions() {
    let a = job(&[at(arcs_both_ways(), 30.0, 30.0, 0.0, "Bogen")]);
    a.assert_clean();
    let body_g = |g: &str| a.gcode.lines().filter(|l| l.starts_with(g)).count();
    assert!(body_g("G2 ") > 0 && body_g("G3 ") > 0);
}

#[test]
fn rotated_and_placed_parts() {
    let a = job(&[
        at(
            tpl(Template::Angle {
                a: 80.0,
                b: 60.0,
                t: 20.0,
            }),
            40.0,
            40.0,
            30.0,
            "Winkel",
        ),
        at(arcs_both_ways(), 200.0, 40.0, 90.0, "Bogen gedreht"),
        at(
            tpl(Template::Gusset {
                a: 120.0,
                b: 90.0,
                c: 15.0,
            }),
            320.0,
            40.0,
            -135.0,
            "Knotenblech",
        ),
        at(
            tpl(Template::Slot { l: 90.0, w: 30.0 }),
            40.0,
            250.0,
            17.5,
            "Langloch",
        ),
    ]);
    a.assert_clean();
}

fn dxf(entities: &str) -> String {
    format!(
        "0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n4\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n{entities}0\nENDSEC\n0\nEOF\n"
    )
}

fn dxf_line(x1: f64, y1: f64, x2: f64, y2: f64) -> String {
    format!("0\nLINE\n8\n0\n10\n{x1}\n20\n{y1}\n11\n{x2}\n21\n{y2}\n")
}

fn dxf_arc(x: f64, y: f64, r: f64, s: f64, t: f64) -> String {
    format!("0\nARC\n8\n0\n10\n{x}\n20\n{y}\n40\n{r}\n50\n{s}\n51\n{t}\n")
}

#[test]
fn dxf_part_with_lines_and_arcs() {
    // A tab: lines (one drawn backwards), a half-round end, a concave notch, a circle hole and a
    // hole made of two ARCs.
    let e = [
        dxf_line(0.0, 0.0, 30.0, 0.0),
        dxf_arc(35.0, 0.0, 5.0, 0.0, 180.0), // notch, bows into the part
        dxf_line(40.0, 0.0, 80.0, 0.0),
        dxf_arc(80.0, 25.0, 25.0, 270.0, 90.0), // round end
        dxf_line(0.0, 50.0, 80.0, 50.0),        // backwards
        dxf_line(0.0, 50.0, 0.0, 0.0),
        "0\nCIRCLE\n8\n0\n10\n20\n20\n25\n40\n8\n".to_string(),
        dxf_arc(70.0, 25.0, 9.0, 0.0, 180.0),
        dxf_arc(70.0, 25.0, 9.0, 180.0, 360.0),
    ]
    .concat();
    let imp = kerf_cam::dxf::import(&dxf(&e)).unwrap();
    assert_eq!(imp.parts.len(), 1, "{:?}", imp.warnings);
    let p = &imp.parts[0];
    assert_eq!(p.shape.holes.len(), 2);
    let a = job(&[
        at(p.shape.clone(), 30.0, 30.0, 0.0, "DXF"),
        at(p.shape.clone(), 200.0, 30.0, 45.0, "DXF gedreht"),
    ]);
    a.assert_clean();
}

#[test]
fn sketch_with_arcs_drawn_both_ways() {
    use kerf_cam::sketch::{SketchSeg, shapes};
    let s = |a: [f64; 2], z: [f64; 2], b: f64| SketchSeg { a, z, b };
    let segs = [
        s([0.0, 0.0], [60.0, 0.0], 0.0),
        // Quarter round corner drawn from its far end: negative bulge.
        s([80.0, 20.0], [60.0, 0.0], -(PI / 8.0).tan()),
        s([80.0, 20.0], [80.0, 70.0], 0.0),
        s([80.0, 70.0], [0.0, 70.0], 0.4),
        s([0.0, 0.0], [0.0, 70.0], 0.0),
        // Circle hole of two halves, one drawn the other way.
        s([30.0, 30.0], [50.0, 30.0], 1.0),
        s([30.0, 30.0], [50.0, 30.0], -1.0),
    ];
    let imp = shapes(&segs).unwrap();
    assert_eq!(imp.parts.len(), 1);
    assert_eq!(imp.parts[0].shape.holes.len(), 1);
    let a = job(&[at(imp.parts[0].shape.clone(), 25.0, 25.0, 0.0, "Skizze")]);
    a.assert_clean();
}

#[test]
fn text_letters() {
    let Ok(font) = std::fs::read("C:/Windows/Fonts/arial.ttf") else {
        return;
    };
    let imp = kerf_cam::text::text(
        &font,
        &kerf_cam::text::TextOptions {
            text: "BeSWag\nRK%".into(),
            height: 60.0,
            ..Default::default()
        },
    )
    .unwrap();
    let parts: Vec<Placement> = imp
        .parts
        .iter()
        .enumerate()
        .map(|(i, p)| {
            at(
                p.shape.clone(),
                30.0 + p.x,
                30.0 + p.y,
                0.0,
                &format!("Z{i}"),
            )
        })
        .collect();
    let a = job(&parts);
    a.assert_clean();
    let segs: usize = a.plan.toolpaths.iter().map(|t| t.path.verts.len()).sum();
    let arcs = a.read.arcs;
    let moves: Vec<&Mv> = a.read.cuts.iter().flat_map(|c| &c.moves).collect();
    let len = |m: &Mv| match m.kind {
        Kind::Line => dist(m.from, m.to),
        Kind::Arc { cw, c } => dist(m.from, c) * arc_sweep(m.from, m.to, c, cw).abs(),
    };
    let short = moves.iter().filter(|m| len(m) < 1.0).count();
    let k = steel(3.0).kerf / 2.0;
    // Offset corners of flattened curves: arcs of radius k turning a few degrees.
    let kinks = moves
        .iter()
        .filter(|m| match m.kind {
            Kind::Arc { cw, c } => {
                (dist(m.from, c) - k).abs() < 0.01
                    && arc_sweep(m.from, m.to, c, cw).abs() < 15f64.to_radians()
            }
            Kind::Line => false,
        })
        .count();
    let flat = moves
        .iter()
        .filter(|m| match m.kind {
            Kind::Arc { cw, c } => {
                let r = dist(m.from, c);
                r * (1.0 - (arc_sweep(m.from, m.to, c, cw) / 2.0).cos()) < 0.005
            }
            Kind::Line => false,
        })
        .count();
    println!(
        "  arcs with sagitta under 0.005 mm: {flat}; largest distance from the ideal offset {:.4} mm",
        a.max_off
    );
    let total: f64 = moves.iter().map(|m| len(m)).sum();
    println!(
        "text 'BeSWag RK%' 60 mm: {} contours, {segs} body segments, {arcs} arcs ({kinks} kink arcs r=k under 15°), {} lines, {} bytes; {short} of {} moves under 1 mm, mean {:.2} mm",
        a.plan.toolpaths.len(),
        a.read.sent,
        a.gcode.len(),
        moves.len(),
        total / moves.len() as f64
    );
}

#[test]
fn every_word_is_fluidnc_and_the_program_ends_safely() {
    let a = job(&demo_sheet());
    a.assert_clean();
    let g = &a.gcode;
    // Modes first, before any motion.
    let first_motion = g.lines().position(|l| l.starts_with("G0")).unwrap();
    let modes = g
        .lines()
        .position(|l| l.starts_with("G17 G21 G90 G94"))
        .unwrap();
    assert!(modes < first_motion);
    // No cutter compensation, path blending, inch mode, incremental moves or R arcs.
    for bad in ["G41", "G42", "G64", "G20", "G91"] {
        assert!(!g.contains(bad), "{bad}");
    }
    assert!(!a.read.torch_at_end && !a.read.thc_at_end);
    // Last torch off is followed by Z up and nothing else that moves.
    let tail: Vec<&str> = g.lines().rev().take(6).collect();
    assert_eq!(
        tail,
        [
            "%",
            "M30",
            "(Ende: 27 Konturen geschnitten)",
            "",
            "G0 Z15 (sichere Hoehe)",
            "M5 (Brenner aus)"
        ]
    );
    assert!(a.read.program_end);
    // Header: the THC set point and the summary first (the UI reads only the start of the
    // file), then material, thickness and parts.
    let head: Vec<&str> = g.lines().take(7).collect();
    assert!(head[1].starts_with("(THC-Soll:"), "{head:?}");
    assert!(head[2].starts_with(&format!(
        "(Zuendungen: {}, Schnittlaenge: ",
        a.plan.toolpaths.len()
    )));
    assert!(head[4].contains("Baustahl 3 mm"));
    assert_eq!(head[5], "(Teile: 8, Fuge 0,8 mm)");
    assert!(head[6].contains("Zuendhoehe 3,8 mm"));
    assert!(g.contains("(Kontur 1/27 - "));
}

// ---------------------------------------------------------------------------------------------
// Fixed bugs: found by this audit, kept as regression tests
// ---------------------------------------------------------------------------------------------

#[test]
fn outline_starting_at_a_notch_stays_in_the_scrap() {
    // Plate 100 × 60 with a round notch (r 3) in the bottom edge below a hole: the outline of the
    // last part starts nearest to where the last hole ended, at the notch corner. The lead-in
    // comes from below the plate.
    let shape = Shape {
        outer: poly(&[
            (0.0, 0.0, 0.0),
            (47.0, 0.0, -1.0),
            (53.0, 0.0, 0.0),
            (100.0, 0.0, 0.0),
            (100.0, 60.0, 0.0),
            (0.0, 60.0, 0.0),
        ]),
        holes: vec![Contour::circle(50.0, 30.0, 10.0)],
    };
    let a = job(&[at(shape, 20.0, 20.0, 0.0, "Kerbe")]);
    a.assert_clean();
}

/// The outline of the last part used to start nearest to its last hole: for an Arial "8" a
/// kink in the waist, and the lead-out ended inside the letter.
#[test]
fn text_lead_out_stays_out_of_the_letter() {
    let Ok(font) = std::fs::read("C:/Windows/Fonts/arial.ttf") else {
        return;
    };
    for ch in ["8", "&"] {
        let imp = kerf_cam::text::text(
            &font,
            &kerf_cam::text::TextOptions {
                text: ch.into(),
                height: 60.0,
                ..Default::default()
            },
        )
        .unwrap();
        let p = &imp.parts[0];
        let a = job(&[at(p.shape.clone(), 30.0, 30.0, 0.0, ch)]);
        assert!(a.faults.is_empty(), "{ch}: {:#?}", a.faults);
    }
}

/// The hole lead-in radius used to follow the box, not the curve: in round holes of 10–13 mm the
/// pierce sat 1.9–2.4 mm from the edge.
#[test]
fn round_hole_pierce_keeps_its_clearance() {
    for (t, d) in [2.0, 3.0, 6.0]
        .into_iter()
        .flat_map(|t| [10.0, 11.0, 12.0, 13.0].map(|d| (t, d)))
    {
        let plate = at(
            tpl(Template::HolePlate {
                w: 100.0,
                h: 60.0,
                r: 0.0,
                hole_d: d,
                inset: 20.0,
                nx: 2,
                ny: 1,
            }),
            20.0,
            20.0,
            0.0,
            "Platte",
        );
        let a = audit(&[plate], &steel(t), &CamOptions::default());
        assert!(a.faults.is_empty(), "{t} mm, Ø{d}: {:#?}", a.faults);
    }
}

/// A narrow leg of a big hole used to get the full 4 mm lead-in, 1.3 mm from the other wall.
#[test]
fn narrow_hole_pierce_keeps_its_clearance() {
    // L-shaped hole with 6 mm wide legs in a 100 × 100 plate.
    let shape = Shape {
        outer: tpl(Template::Rect {
            w: 100.0,
            h: 100.0,
            r: 0.0,
        })
        .outer,
        holes: vec![poly(&[
            (20.0, 20.0, 0.0),
            (80.0, 20.0, 0.0),
            (80.0, 26.0, 0.0),
            (26.0, 26.0, 0.0),
            (26.0, 80.0, 0.0),
            (20.0, 80.0, 0.0),
        ])],
    };
    let a = job(&[at(shape, 20.0, 20.0, 0.0, "L-Loch")]);
    a.assert_clean();
}

/// An almost straight arc (bulge 1e-7, a CAD export leftover) used to become G2 with a radius of
/// 2.5e8 mm, which FluidNC's 32-bit arc check rejects (error 33).
#[test]
fn nearly_straight_arcs_become_lines() {
    let shape = Shape {
        outer: poly(&[
            (0.0, 0.0, 1e-7),
            (100.0, 0.0, 0.0),
            (100.0, 50.0, 0.0),
            (0.0, 50.0, 0.0),
        ]),
        holes: vec![],
    };
    let a = job(&[at(shape, 20.0, 20.0, 0.0, "Fast gerade")]);
    a.assert_clean();
}

/// A line break in a name used to end the comment and leave text on a program line.
#[test]
fn names_cannot_break_out_of_a_comment() {
    let cut = steel(3.0);
    let o = CamOptions::default();
    let p = plan(
        &[at(tpl(Template::Circle { d: 50.0 }), 20.0, 20.0, 0.0, "x")],
        &cut,
        &o,
    );
    let g = program("Blech\nG0 X0 Y0; (x)", &p, &cut, &o).unwrap();
    let r = read(&g);
    assert!(r.issues.is_empty(), "{:#?}", r.issues);
    // Unicode line breaks and other control characters, and a very long name: the UI reads the
    // THC set point and the summary from the first 2000 characters.
    let p = plan(
        &[at(
            tpl(Template::Circle { d: 50.0 }),
            20.0,
            20.0,
            0.0,
            "Fußplatte\u{2028}G0 X0\u{2029}\u{85}\u{1b}",
        )],
        &cut,
        &o,
    );
    for (lang, thc) in [(Lang::De, "(THC-Soll: "), (Lang::En, "(THC target: ")] {
        let o = CamOptions { lang, ..o.clone() };
        let g = program(&"Ä".repeat(1200), &p, &cut, &o).unwrap();
        assert!(read(&g).issues.is_empty());
        assert!(
            !g.chars()
                .any(|c| c != '\n' && c.is_control() || matches!(c, '\u{2028}' | '\u{2029}'))
        );
        let head: String = g.chars().take(2000).collect();
        assert!(head.contains(thc), "{lang:?}");
        assert!(g.lines().all(|l| l.chars().count() <= 120), "names are cut");
    }
}

// ---------------------------------------------------------------------------------------------
// Options, nesting, DXF variants
// ---------------------------------------------------------------------------------------------

#[test]
fn option_variants() {
    let parts = demo_sheet();
    let no_lead_out = CamOptions {
        lead_out: 0.0,
        ..Default::default()
    };
    let long_leads = CamOptions {
        lead_in: 8.0,
        lead_out: 4.0,
        ..Default::default()
    };
    let few_small = CamOptions {
        hole_factor: 1.0,
        ..Default::default()
    };
    let many_small = CamOptions {
        hole_factor: 6.0,
        ..Default::default()
    };
    let english = CamOptions {
        lang: Lang::En,
        ..Default::default()
    };
    for (what, o) in [
        ("ohne Auslauf", &no_lead_out),
        ("lange Anschnitte", &long_leads),
        ("Lochfaktor 1", &few_small),
        ("Lochfaktor 6", &many_small),
        ("englisch", &english),
    ] {
        let a = audit(&parts, &steel(3.0), o);
        assert!(a.faults.is_empty(), "{what}: {:#?}", a.faults);
    }
    // Without lead-out the contour ends where it started.
    let a = audit(&parts, &steel(3.0), &no_lead_out);
    for t in a
        .plan
        .toolpaths
        .iter()
        .filter(|t| t.kind != PathKind::SmallHole)
    {
        assert!(t.lead_out.is_empty());
    }
    // Factor 6: every hole under 18 mm in 3 mm sheet is pierced in the middle.
    let a = audit(&parts, &steel(3.0), &many_small);
    let kerf = steel(3.0).kerf;
    for t in a.plan.toolpaths.iter().filter(|t| t.kind == PathKind::Hole) {
        assert!(t.path.circle_diameter().is_none_or(|d| d + kerf >= 18.0));
    }
    // 10 mm sheet: slow feed, wide kerf.
    let a = audit(&parts, &steel(10.0), &CamOptions::default());
    a.assert_clean();
    assert!(a.gcode.contains(" Z3.8 (Zuendhoehe)") && a.gcode.contains("F780"));
    let a = audit(&parts, &steel(10.0), &english);
    a.assert_clean();
    assert!(a.gcode.contains(" Z3.8 (pierce height)") && a.gcode.contains("F780"));
}

#[test]
fn part_in_the_hole_of_another_is_cut_first() {
    // A disc cut from the slug of a plate's big hole: the disc must be done before the hole
    // frees the slug. Nearest first would start with the hole: its pierce, on the right, is nearer the zero.
    let plate = at(
        tpl(Template::HolePlate {
            w: 200.0,
            h: 200.0,
            r: 0.0,
            hole_d: 140.0,
            inset: 71.0,
            nx: 1,
            ny: 1,
        }),
        -400.0,
        20.0,
        0.0,
        "Platte",
    );
    let disc = at(
        tpl(Template::Circle { d: 20.0 }),
        -355.0,
        110.0,
        0.0,
        "Scheibe",
    );
    for parts in [vec![plate.clone(), disc.clone()], vec![disc, plate]] {
        let a = job(&parts);
        a.assert_clean();
        let disc_part = parts.iter().position(|p| p.name == "Scheibe").unwrap();
        let last_disc = a
            .plan
            .toolpaths
            .iter()
            .rposition(|t| t.part == disc_part)
            .unwrap();
        let plate_hole = a
            .plan
            .toolpaths
            .iter()
            .position(|t| t.part != disc_part)
            .unwrap();
        assert!(
            last_disc < plate_hole,
            "{:?}",
            a.plan.toolpaths.iter().map(|t| t.part).collect::<Vec<_>>()
        );
    }
}

#[test]
fn mirrored_dxf_arc_and_old_polyline() {
    // A plate 20 × 20 from lines, closed on the left by an ARC whose plane is seen from below
    // (extrusion −Z): in its own frame it runs on the right, in the drawing on the left.
    let e = [
        dxf_line(0.0, -10.0, 20.0, -10.0),
        dxf_line(20.0, -10.0, 20.0, 10.0),
        dxf_line(20.0, 10.0, 0.0, 10.0),
        "0\nARC\n8\n0\n10\n0\n20\n0\n30\n0\n40\n10\n50\n270\n51\n90\n210\n0\n220\n0\n230\n-1\n"
            .to_string(),
    ]
    .concat();
    let imp = kerf_cam::dxf::import(&dxf(&e)).unwrap();
    let area = imp.parts[0].shape.outer.area().abs();
    assert!((area - (400.0 + 50.0 * PI)).abs() < 1e-6, "{area}");
    let mirrored = imp.parts[0].shape.clone();

    // Old-style POLYLINE with VERTEX entities and a bulge: 40 × 20 with a round right end.
    let pl = "0\nPOLYLINE\n8\n0\n66\n1\n70\n1\n\
              0\nVERTEX\n8\n0\n10\n0\n20\n0\n\
              0\nVERTEX\n8\n0\n10\n40\n20\n0\n42\n1\n\
              0\nVERTEX\n8\n0\n10\n40\n20\n20\n\
              0\nVERTEX\n8\n0\n10\n0\n20\n20\n\
              0\nSEQEND\n8\n0\n";
    let imp = kerf_cam::dxf::import(&dxf(pl)).unwrap();
    let area = imp.parts[0].shape.outer.area().abs();
    assert!((area - (800.0 + 50.0 * PI)).abs() < 1e-6, "{area}");
    let a = job(&[
        at(mirrored, 20.0, 20.0, 0.0, "Gespiegelt"),
        at(imp.parts[0].shape.clone(), 100.0, 20.0, 0.0, "Polylinie"),
    ]);
    a.assert_clean();
}

// ---------------------------------------------------------------------------------------------
// Robustness
// ---------------------------------------------------------------------------------------------

#[test]
fn hole_smaller_than_the_kerf_is_skipped_with_a_warning() {
    let a = job(&[at(
        tpl(Template::HolePlate {
            w: 60.0,
            h: 40.0,
            r: 0.0,
            hole_d: 0.6,
            inset: 10.0,
            nx: 2,
            ny: 1,
        }),
        20.0,
        20.0,
        0.0,
        "Mini",
    )]);
    a.assert_clean();
    assert_eq!(a.plan.toolpaths.len(), 1);
    assert_eq!(a.plan.warnings.len(), 2);
}

#[test]
fn hole_just_above_the_kerf_is_a_small_hole() {
    // 1.5 mm hole, 1.4 mm kerf: a 0.1 mm circle remains.
    let a = job(&[at(
        tpl(Template::HolePlate {
            w: 60.0,
            h: 40.0,
            r: 0.0,
            hole_d: 1.5,
            inset: 10.0,
            nx: 1,
            ny: 1,
        }),
        20.0,
        20.0,
        0.0,
        "Mini",
    )]);
    a.assert_clean();
    assert_eq!(a.plan.toolpaths[0].kind, PathKind::SmallHole);
}

#[test]
fn duplicate_points_and_zero_length_segments() {
    let shape = Shape {
        outer: poly(&[
            (0.0, 0.0, 0.0),
            (50.0, 0.0, 0.0),
            (50.0, 0.0, 0.0),
            (50.0, 30.0, 0.0),
            (50.0, 30.0, 0.5),
            (0.0, 30.0, 0.0),
        ]),
        holes: vec![],
    };
    let a = job(&[at(shape.clone(), 20.0, 20.0, 0.0, "Doppelt")]);
    a.assert_clean();
    assert_eq!(a.read.zero_moves, 0);
}

#[test]
fn zero_kerf_with_duplicate_points_still_gives_a_program() {
    // With kerf 0 the contour is not offset (and so not cleaned up): a repeated point must not
    // turn the lead-in tangent into NaN.
    let mut cut = steel(3.0);
    cut.kerf = 0.0;
    let shape = Shape {
        outer: poly(&[
            (0.0, 0.0, 0.0),
            (0.0, 0.0, 0.0),
            (50.0, 0.0, 0.0),
            (50.0, 30.0, 0.0),
            (0.0, 30.0, 0.0),
        ]),
        holes: vec![],
    };
    let p = plan(
        &[at(shape, 20.0, 20.0, 0.0, "Null")],
        &cut,
        &CamOptions::default(),
    );
    let g = program("Null", &p, &cut, &CamOptions::default());
    assert!(g.is_ok(), "{g:?}");
}

#[test]
fn nearly_closed_sketch_contour_is_closed() {
    use kerf_cam::sketch::{SketchSeg, shapes};
    let s = |a: [f64; 2], z: [f64; 2]| SketchSeg { a, z, b: 0.0 };
    let imp = shapes(&[
        s([0.0, 0.0], [80.0, 0.0]),
        s([80.0, 0.0], [80.0, 40.0]),
        s([80.0, 40.0], [0.0, 40.0]),
        s([0.0, 40.0], [0.0, 0.06]),
    ])
    .unwrap();
    assert!(imp.warnings.iter().any(|w| w.contains("Lücken")));
    job(&[at(imp.parts[0].shape.clone(), 20.0, 20.0, 0.0, "Lücke")]).assert_clean();
}

#[test]
fn very_small_arcs_keep_fluidnc_radius_tolerance() {
    // Fillets of 0.05 to 1 mm on a plate, at several angles.
    for (r, rot) in [(0.05, 0.0), (0.2, 13.0), (1.0, 47.0)] {
        let a = job(&[at(
            tpl(Template::Rect {
                w: 40.0,
                h: 25.0,
                r,
            }),
            20.0,
            20.0,
            rot,
            "Fein",
        )]);
        a.assert_clean();
        assert!(a.read.max_dr < 0.002, "r {r}: {}", a.read.max_dr);
    }
}

#[test]
fn huge_and_negative_coordinates() {
    let ring = tpl(Template::Ring {
        d: 60.0,
        d_in: 30.0,
    });
    let a = job(&[
        at(ring.clone(), 123_456.789, 98_765.432, 33.0, "Weit"),
        at(ring, -500.0, -250.0, 0.0, "Negativ"),
    ]);
    // The reader rejects exponents and long decimals in every word.
    a.assert_clean();
    assert!(a.gcode.contains("X123") && a.gcode.contains("X-"));
}

#[test]
fn parts_at_the_sheet_edge_pierce_on_the_sheet() {
    // The UI keeps parts lead-in + kerf + crater from the edge; with that margin every pierce and
    // every lead-in stays on the sheet. (The planner itself does not know the sheet.)
    let cut = steel(3.0);
    let o = CamOptions::default();
    let clearance = ((o.lead_in + cut.kerf + 1.5) * 10.0).ceil() / 10.0;
    let sheet = Sheet {
        w: 400.0,
        h: 300.0,
        margin: clearance,
        gap: clearance,
    };
    let shapes: Vec<(Shape, String)> = (0..6)
        .map(|i| {
            (
                tpl(Template::Rect {
                    w: 120.0,
                    h: 80.0,
                    r: 0.0,
                }),
                format!("P{i}"),
            )
        })
        .collect();
    let (parts, left) = arrange(&shapes, &sheet, false);
    assert!(left.len() < 6);
    let a = audit(&parts, &cut, &o);
    a.assert_clean();
    let on_sheet = |p: P| p.0 >= 0.0 && p.1 >= 0.0 && p.0 <= sheet.w && p.1 <= sheet.h;
    for c in &a.read.cuts {
        assert!(on_sheet(c.pierce), "{:?}", c.pierce);
        assert!(path_points(&c.moves).into_iter().all(on_sheet));
    }
}

#[test]
fn empty_sheet_gives_a_harmless_program() {
    let cut = steel(3.0);
    let o = CamOptions::default();
    let p = plan(&[], &cut, &o);
    let g = program("Leer", &p, &cut, &o).unwrap();
    let r = read(&g);
    assert!(r.issues.is_empty(), "{:#?}", r.issues);
    assert!(r.cuts.is_empty() && !g.contains("M3 "));
}

// ---------------------------------------------------------------------------------------------
// Efficiency
// ---------------------------------------------------------------------------------------------

/// The `?demo` sheet of the UI: 2 foot plates, a flange, 3 gussets, 2 rings, arranged in rows.
fn demo_sheet() -> Vec<Placement> {
    let mut shapes: Vec<(Shape, String)> = Vec::new();
    let mut add = |t: Template, name: &str, n: usize| {
        for i in 0..n {
            shapes.push((tpl(t.clone()), format!("{name} {}", i + 1)));
        }
    };
    add(
        Template::HolePlate {
            w: 200.0,
            h: 120.0,
            r: 10.0,
            hole_d: 14.0,
            inset: 20.0,
            nx: 2,
            ny: 2,
        },
        "Fußplatte",
        2,
    );
    add(
        Template::Flange {
            d: 220.0,
            d_in: 80.0,
            n: 8,
            pcd: 170.0,
            hole_d: 14.0,
        },
        "Flansch",
        1,
    );
    add(
        Template::Gusset {
            a: 150.0,
            b: 150.0,
            c: 15.0,
        },
        "Knotenblech",
        3,
    );
    add(
        Template::Ring {
            d: 120.0,
            d_in: 60.0,
        },
        "Ring",
        2,
    );
    let sheet = Sheet {
        w: 1000.0,
        h: 1500.0,
        margin: 10.0,
        gap: 10.0,
    };
    let (parts, left) = arrange(&shapes, &sheet, true);
    assert!(left.is_empty());
    parts
}

/// Rapid length of an order of toolpaths, from the work zero.
/// Rapid length in this order; `via`: through the planned ways around cut parts (only right in
/// the plan's own order).
fn rapid_len(order: &[&kerf_cam::cam::Toolpath], via: bool) -> f64 {
    let mut at = (0.0, 0.0);
    let mut len = 0.0;
    for t in order {
        if via {
            for &v in &t.via {
                len += dist(at, v);
                at = v;
            }
        }
        len += dist(at, t.pierce);
        at = t.end();
    }
    len
}

/// Plain nearest-neighbour over all contours (a part's outline only after its holes).
fn greedy(plan: &Plan) -> f64 {
    let mut left: Vec<&kerf_cam::cam::Toolpath> = plan.toolpaths.iter().collect();
    let mut order = Vec::new();
    let mut at = (0.0, 0.0);
    while !left.is_empty() {
        let ready = |t: &kerf_cam::cam::Toolpath| {
            t.kind != PathKind::Outer
                || !left
                    .iter()
                    .any(|h| h.part == t.part && h.kind != PathKind::Outer)
        };
        let k = (0..left.len())
            .filter(|&i| ready(left[i]))
            .min_by(|&a, &b| dist(at, left[a].pierce).total_cmp(&dist(at, left[b].pierce)))
            .unwrap();
        let t = left.swap_remove(k);
        at = t.end();
        order.push(t);
    }
    rapid_len(&order, false)
}

#[test]
fn demo_sheet_numbers() {
    let a = job(&demo_sheet());
    a.assert_clean();
    let rapid_g: f64 = a.read.rapids.iter().map(|(p, q)| dist(*p, *q)).sum();
    let planned: Vec<_> = a.plan.toolpaths.iter().collect();
    let kerf_order = rapid_len(&planned, true);
    let nn = greedy(&a.plan);
    let cut_len: f64 = a.plan.toolpaths.iter().map(|t| t.length()).sum();
    let secs = kerf_cam::cam::estimate_seconds(&a.plan, &steel(3.0), &CamOptions::default());
    println!(
        "demo sheet: {} pierces, {} lines sent, {} bytes, {} arcs, max arc radius error {:.4} mm",
        a.plan.toolpaths.len(),
        a.read.sent,
        a.gcode.len(),
        a.read.arcs,
        a.read.max_dr
    );
    println!(
        "  rapids {rapid_g:.0} mm (planned order {kerf_order:.0}, plain nearest-neighbour {nn:.0}), cut {cut_len:.0} mm, time ca. {secs:.0} s"
    );
    println!(
        "  Z travel {:.0} mm, of it probing {:.0} mm at {} mm/min; repeated F words {}",
        a.read.z_travel,
        a.read.probe_travel,
        CamOptions::default().probe_feed,
        a.read.same_f
    );
    println!("--- program head ---");
    for l in a.gcode.lines().take(26) {
        println!("{l}");
    }
    assert!((rapid_g - kerf_order).abs() < 1.0);
    // The part-wise order must not be much worse than a plain nearest-neighbour tour.
    assert!(kerf_order <= nn * 1.25, "{kerf_order} vs {nn}");
    // Arcs stay arcs: the demo sheet has only plates, rounds and gussets.
    assert!(a.read.sent < 40 * a.plan.toolpaths.len());
    assert_eq!(a.read.zero_moves, 0);
}

// ---------------------------------------------------------------------------------------------
// Leads among neighbouring parts
// ---------------------------------------------------------------------------------------------

/// About 195 letters in three lines, as in a sign or a nameplate set.
const SIGN_TEXT: &str = "Sehr geehrte Damen und Herren, wir bedanken uns fuer Ihre Anfrage.\nGrosse Mengen BBB888%%%@@@ werden hier geschnitten; Qualitaet 8 & 0\nabcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789&@%$";

fn letters(h: f64) -> Option<Vec<Placement>> {
    letters_at(SIGN_TEXT, h)
}

/// `text` in Arial, `h` high; `None` without the font (it ships with Windows).
fn letters_at(text: &str, h: f64) -> Option<Vec<Placement>> {
    let font = std::fs::read("C:/Windows/Fonts/arial.ttf").ok()?;
    let imp = kerf_cam::text::text(
        &font,
        &kerf_cam::text::TextOptions {
            text: text.into(),
            height: h,
            ..Default::default()
        },
    )
    .ok()?;
    Some(
        imp.parts
            .iter()
            .enumerate()
            .map(|(i, p)| {
                at(
                    p.shape.clone(),
                    30.0 + p.x,
                    30.0 + p.y,
                    0.0,
                    &format!("Z{i}"),
                )
            })
            .collect(),
    )
}

/// Toolpaths whose lead-in or lead-out brings the kerf onto another part (closer than half the
/// kerf to its drawn edge, or into it).
fn leads_on_other_parts(parts: &[Placement], plan: &Plan, k: f64) -> Vec<usize> {
    let nominal: Vec<Nominal> = parts.iter().map(Nominal::new).collect();
    let pts = |verts: &[Vertex], end: Vertex| -> Vec<P> {
        let mut out = Vec::new();
        for (i, a) in verts.iter().enumerate() {
            let b = verts.get(i + 1).copied().unwrap_or(end);
            out.extend(open_points(*a, b, 0.1));
        }
        out
    };
    plan.toolpaths
        .iter()
        .filter(|tp| {
            let mut q = pts(&tp.lead_in, tp.path.verts[0]);
            if let Some((end, rest)) = tp.lead_out.split_last() {
                q.extend(pts(rest, *end));
            }
            nominal.iter().enumerate().any(|(j, n)| {
                j != tp.part
                    && q.iter()
                        .any(|p| n.near(*p) && (n.material(*p) || n.edge(*p) < k - TOL))
            })
        })
        .map(|tp| tp.part)
        .collect()
}

/// FluidNC's arc check on the program text, in 32-bit floats as the controller computes it:
/// the largest difference of start and end radius, and the radius there.
fn f32_arc_check(g: &str) -> (f32, f32) {
    let (mut x, mut y) = (0f32, 0f32);
    let mut worst = (0f32, 0f32);
    for l in g.lines() {
        let code = l.split('(').next().unwrap_or("");
        let w: Vec<&str> = code.split_whitespace().collect();
        let get = |c: char| {
            w.iter()
                .find(|t| t.starts_with(c))
                .map(|t| t[1..].parse::<f32>().unwrap())
        };
        let (nx, ny) = (get('X').unwrap_or(x), get('Y').unwrap_or(y));
        if matches!(w.first(), Some(&"G2") | Some(&"G3")) {
            let (i, j) = (get('I').unwrap_or(0.0), get('J').unwrap_or(0.0));
            let r = i.hypot(j);
            let dr = ((nx - x - i).hypot(ny - y - j) - r).abs();
            if dr > worst.0 {
                worst = (dr, r);
            }
        }
        // Modal moves carry no G word; G10 sets no position here (it has no X/Y in Kerf's code).
        (x, y) = (nx, ny);
    }
    worst
}

/// Nearly straight arcs of up to 2 m, from just above the line limit (0.002 mm bulge) to radii
/// of 100 m: no arc above 10 m reaches the program, the rest passes FluidNC's check in 32-bit
/// floats, and the cut stays within the tolerance of the drawn edge.
#[test]
fn long_flat_arcs_pass_the_controller_check() {
    for (chord, sag) in [
        (100.0, 0.0021),
        (400.0, 0.0021),
        (1000.0, 0.0021),
        (1000.0, 0.01),
        (1000.0, 1.25),
        (2000.0, 0.03),
        (2000.0, 5.0),
        (2000.0, 50.0),
    ] {
        let r = chord * chord / (8.0 * sag) + sag / 2.0;
        let b: f64 = 2.0 * sag / chord;
        for (side, bulge) in [("out", -b), ("in", b)] {
            let s = Shape {
                outer: poly(&[
                    (0.0, 0.0, bulge),
                    (chord, 0.0, 0.0),
                    (chord, 80.0, 0.0),
                    (0.0, 80.0, 0.0),
                ]),
                holes: vec![],
            };
            let a = audit(
                &[at(s, 20.0, 1000.0, 0.0, "Flach")],
                &steel(3.0),
                &CamOptions::default(),
            );
            a.assert_clean();
            let (dr, at_r) = f32_arc_check(&a.gcode);
            assert!(
                dr <= 0.005 || dr <= 0.001 * at_r,
                "chord {chord}, sagitta {sag} ({side}, r {r:.0}): f32 radius error {dr} at r {at_r}"
            );
        }
    }
}

#[test]
fn parts_nested_three_deep_are_cut_inside_out() {
    // C: a plate with a round hole r120; B: a ring r100/r70 in it, A: a disc r15 in B's hole.
    // The first hole found around A is C's: A must still come before B's hole.
    for rot in [0.0, 90.0, 180.0, 270.0] {
        for (ax, ay) in [
            (185.0, 185.0),
            (115.0, 115.0),
            (185.0, 115.0),
            (115.0, 185.0),
            (150.0, 100.0),
        ] {
            let c = Shape {
                outer: poly(&[
                    (0.0, 0.0, 0.0),
                    (300.0, 0.0, 0.0),
                    (300.0, 300.0, 0.0),
                    (0.0, 300.0, 0.0),
                ]),
                holes: vec![Contour::circle(150.0, 150.0, 120.0)],
            };
            let b = Shape {
                outer: Contour::circle(100.0, 100.0, 100.0),
                holes: vec![Contour::circle(100.0, 100.0, 70.0)],
            };
            let a = Shape {
                outer: Contour::circle(15.0, 15.0, 15.0),
                holes: vec![],
            };
            for parts in [
                vec![
                    at(c.clone(), 0.0, 0.0, 0.0, "C"),
                    at(b.clone(), 50.0, 50.0, rot, "B"),
                    at(a.clone(), ax - 15.0, ay - 15.0, 0.0, "A"),
                ],
                vec![
                    at(a, ax - 15.0, ay - 15.0, 0.0, "A"),
                    at(b, 50.0, 50.0, rot, "B"),
                    at(c, 0.0, 0.0, 0.0, "C"),
                ],
            ] {
                let au = job(&parts);
                au.assert_clean();
                let order: Vec<&str> = au
                    .plan
                    .toolpaths
                    .iter()
                    .map(|t| parts[t.part].name.as_str())
                    .collect();
                assert_eq!(
                    order,
                    ["A", "B", "B", "C", "C"],
                    "rot {rot}, A at {ax},{ay}"
                );
            }
        }
    }
}

#[test]
fn disc_low_in_a_ring_hole_keeps_its_leads_off_the_ring() {
    // The disc sits 5 mm above the bottom of the ring's hole, where both would start by default:
    // the disc's lead-out and the hole's lead-in would cut into the other part.
    let ring = Shape {
        outer: Contour::circle(100.0, 100.0, 100.0),
        holes: vec![Contour::circle(100.0, 100.0, 70.0)],
    };
    let disc = Shape {
        outer: Contour::circle(15.0, 15.0, 15.0),
        holes: vec![],
    };
    for rot in [0.0, 90.0, 180.0, 270.0] {
        let parts = [
            at(ring.clone(), 50.0, 50.0, rot, "B"),
            at(disc.clone(), 135.0, 85.0, 0.0, "A"),
        ];
        let a = job(&parts);
        a.assert_clean();
        assert!(a.plan.warnings.is_empty(), "{:?}", a.plan.warnings);
    }
}

#[test]
fn no_room_for_a_lead_between_parts_gives_a_warning() {
    // A disc 2 mm smaller than the ring's hole: 0.6 mm between the two cut paths, less than
    // half a kerf on each side of a lead.
    let ring = Shape {
        outer: Contour::circle(30.0, 30.0, 30.0),
        holes: vec![Contour::circle(30.0, 30.0, 17.0)],
    };
    let disc = Shape {
        outer: Contour::circle(15.0, 15.0, 15.0),
        holes: vec![],
    };
    let parts = [
        at(ring, 100.0, 100.0, 0.0, "Ring"),
        at(disc, 115.0, 115.0, 0.0, "Scheibe"),
    ];
    let p = plan(&parts, &steel(3.0), &CamOptions::default());
    for w in [
        "Scheibe: Anschnitt berührt ein Nachbarteil",
        "Ring: Loch 1: Anschnitt berührt ein Nachbarteil",
    ] {
        assert!(
            p.warnings.iter().any(|x| x.starts_with(w)),
            "{:?}",
            p.warnings
        );
    }
}

/// A C-shaped part: an arc of 359.985° closed by a 0.005 mm line, as a part and as a hole. The
/// near-full arc used to lose its radius when a short segment next to it was dropped, and to be
/// written as a line.
#[test]
fn nearly_full_arc_keeps_its_radius() {
    let sweep = 359.985f64.to_radians();
    let r = 20.0;
    let c = |x: f64, y: f64| {
        poly(&[
            (x + r, y, (sweep / 4.0).tan()),
            (x + r * sweep.cos(), y + r * sweep.sin(), 0.0),
        ])
    };
    let part = Shape {
        outer: c(0.0, 0.0),
        holes: vec![],
    };
    job(&[at(part, 50.0, 50.0, 0.0, "C")]).assert_clean();
    let plate = Shape {
        outer: poly(&[
            (0.0, 0.0, 0.0),
            (100.0, 0.0, 0.0),
            (100.0, 100.0, 0.0),
            (0.0, 100.0, 0.0),
        ]),
        holes: vec![c(50.0, 50.0)],
    };
    let a = job(&[at(plate, 50.0, 50.0, 0.0, "Platte")]);
    a.assert_clean();
    assert_eq!(a.plan.toolpaths[0].kind, PathKind::Hole);
}

#[test]
fn letter_leads_stay_off_other_letters() {
    let cut = steel(3.0);
    let mut hit = Vec::new();
    for h in [20.0, 40.0, 80.0] {
        let Some(parts) = letters(h) else { return };
        let t = std::time::Instant::now();
        let p = plan(&parts, &cut, &CamOptions::default());
        let dt = t.elapsed();
        let hits = leads_on_other_parts(&parts, &p, cut.kerf / 2.0);
        let warned: Vec<&String> = p
            .warnings
            .iter()
            .filter(|w| w.contains("Anschnitt"))
            .collect();
        println!(
            "{h} mm: {} letters, {} toolpaths, plan {dt:?}, {} leads on other letters, {} warned",
            parts.len(),
            p.toolpaths.len(),
            hits.len(),
            warned.len()
        );
        hit.extend(
            hits.iter()
                .map(|&part| format!("{h} mm: {}", parts[part].name)),
        );
        assert!(warned.is_empty(), "{h} mm: {warned:?}");
    }
    assert!(hit.is_empty(), "leads on other letters: {hit:?}");
}

// ---------------------------------------------------------------------------------------------
// Minimal cases from the fuzz run: µm edges and arcs, small odd holes, short leads
// ---------------------------------------------------------------------------------------------

fn steel_kerf(t: f64, kerf: f64) -> CutParams {
    CutParams { kerf, ..steel(t) }
}

/// A part the planner gives up on is named in a warning and not cut; anything it cuts is right.
fn cut_right_or_warned(parts: &[Placement], cut: &CutParams, o: &CamOptions) -> Audit {
    let a = audit(parts, cut, o);
    a.assert_clean();
    a
}

#[test]
fn micro_arcs_and_edges_do_not_throw_the_offset_off() {
    let o = CamOptions::default();
    // A 1 µm fillet at a corner, as DXF exports leave them.
    let tri = poly(&[
        (0.0, 0.0, 0.0),
        (100.0, 0.0, 0.0),
        (100.0, 100.0, -0.9),
        (99.998, 99.9994, 0.0),
    ]);
    let a = cut_right_or_warned(
        &[at(
            Shape {
                outer: tri,
                holes: vec![],
            },
            10.0,
            10.0,
            0.0,
            "P1",
        )],
        &steel_kerf(3.0, 1.4),
        &o,
    );
    assert_eq!(a.plan.toolpaths.len(), 1, "{:?}", a.plan.warnings);
    // Its outline used to come out on the wrong side, far off.
    let outer = poly(&[
        (187.39982682866284, -93.69991341433142, 0.0),
        (187.39982682866284, 103.4592563493898, -0.8967181692926449),
        (187.39782682866283, 103.45867099389834, 0.0),
        (9.38833079309478, -17.20911540310533, 0.0),
        (9.383330793094785, -17.20911540310533, 0.0),
        (-9.38833079309478, 103.4592563493898, 0.0),
        (-55.41470339765041, -17.613402575335115, 0.0),
        (-55.41500339765042, -17.613402575335115, 0.0),
    ]);
    let a = cut_right_or_warned(
        &[at(
            Shape {
                outer,
                holes: vec![],
            },
            10.0,
            10.0,
            0.0,
            "P1",
        )],
        &steel_kerf(3.0, 1.84),
        &o,
    );
    assert_eq!(a.plan.toolpaths.len(), 1, "{:?}", a.plan.warnings);
    // A 5 µm edge in a hole.
    let hole = poly(&[
        (21.086402850887414, 1.154519795589657, 0.0),
        (21.083557894411676, 1.1743164170855376, 0.0),
        (20.764288484986015, 3.3959516890194994, 0.0),
        (16.844884933050878, 4.066588358991794, 0.0),
        (13.56494646995264, 3.703935609585919, 0.0),
        (11.783121836192043, 4.414399558634136, 0.0),
        (8.538247497542619, 1.6478107541356923, 0.3419659113291269),
        (9.912606389327394, 0.8020030215360436, 0.0),
        (9.907589510374132, 0.8015383990298055, 0.0),
        (8.651249836813983, 0.5254889616707317, 0.0),
        (8.83217860169104, 0.4402552709137165, 0.0),
        (20.400377915368246, -5.009405116628717, 0.0),
    ]);
    let plate = poly(&[
        (0.0, -20.0, 0.0),
        (40.0, -20.0, 0.0),
        (40.0, 20.0, 0.0),
        (0.0, 20.0, 0.0),
    ]);
    let a = cut_right_or_warned(
        &[at(
            Shape {
                outer: plate,
                holes: vec![hole],
            },
            10.0,
            10.0,
            0.0,
            "P1",
        )],
        &steel_kerf(3.0, 0.76),
        &o,
    );
    assert_eq!(a.plan.toolpaths.len(), 2, "{:?}", a.plan.warnings);
}

/// A part whose offset cannot be made right is not cut, but its neighbours' leads still keep
/// off it.
#[test]
fn a_part_given_up_on_still_blocks_leads() {
    // A bow tie (its outline crosses itself: no offset follows it) and a disc in its upper
    // notch, 1.9 mm from both flanks: only upwards is there room for the disc's leads.
    let bow = poly(&[
        (0.0, 0.0, 0.0),
        (40.0, 40.0, 0.0),
        (40.0, 0.0, 0.0),
        (0.0, 40.0, 0.0),
    ]);
    let disc = tpl(Template::Circle { d: 16.0 });
    let parts = [
        at(
            Shape {
                outer: bow,
                holes: vec![],
            },
            100.0,
            100.0,
            0.0,
            "Fliege",
        ),
        at(disc, 112.0, 126.0, 0.0, "Scheibe"),
    ];
    let a = audit(&parts, &steel(3.0), &CamOptions::default());
    assert!(
        a.plan
            .warnings
            .iter()
            .any(|w| w.starts_with("Fliege:") && w.contains("Teil wird nicht geschnitten")),
        "{:?}",
        a.plan.warnings
    );
    assert_eq!(a.plan.toolpaths.len(), 1);
    a.assert_clean();
}

#[test]
fn small_l_shaped_hole_is_pierced_inside() {
    let l = poly(&[
        (20.0, 20.0, 0.0),
        (44.0, 20.0, 0.0),
        (44.0, 28.0, 0.0),
        (28.0, 28.0, 0.0),
        (28.0, 44.0, 0.0),
        (20.0, 44.0, 0.0),
    ]);
    let plate = poly(&[
        (0.0, 0.0, 0.0),
        (80.0, 0.0, 0.0),
        (80.0, 80.0, 0.0),
        (0.0, 80.0, 0.0),
    ]);
    let a = cut_right_or_warned(
        &[at(
            Shape {
                outer: plate,
                holes: vec![l],
            },
            10.0,
            10.0,
            0.0,
            "P1",
        )],
        &steel_kerf(10.0, 1.7),
        &CamOptions::default(),
    );
    assert_eq!(a.plan.toolpaths[0].kind, PathKind::SmallHole);
}

#[test]
fn short_lead_in_keeps_the_pierce_clearance() {
    // A lead-in of 1 mm: the outline pierces on a half arc (2 mm out), like holes do.
    for lead_in in [0.5, 1.0, 1.5] {
        let o = CamOptions {
            lead_in,
            ..Default::default()
        };
        cut_right_or_warned(
            &[at(
                tpl(Template::Ring {
                    d: 80.0,
                    d_in: 40.0,
                }),
                10.0,
                10.0,
                0.0,
                "P1",
            )],
            &steel(3.0),
            &o,
        );
    }
}

#[test]
fn hole_with_a_neck_narrower_than_the_kerf_is_cut_in_pieces() {
    let dumbbell = poly(&[
        (10.0, 10.0, 0.0),
        (30.0, 10.0, 0.0),
        (30.0, 19.7, 0.0),
        (40.0, 19.7, 0.0),
        (40.0, 10.0, 0.0),
        (60.0, 10.0, 0.0),
        (60.0, 30.0, 0.0),
        (40.0, 30.0, 0.0),
        (40.0, 20.3, 0.0),
        (30.0, 20.3, 0.0),
        (30.0, 30.0, 0.0),
        (10.0, 30.0, 0.0),
    ]);
    let plate = poly(&[
        (0.0, 0.0, 0.0),
        (80.0, 0.0, 0.0),
        (80.0, 80.0, 0.0),
        (0.0, 80.0, 0.0),
    ]);
    let a = cut_right_or_warned(
        &[at(
            Shape {
                outer: plate,
                holes: vec![dumbbell],
            },
            10.0,
            10.0,
            0.0,
            "P1",
        )],
        &steel(3.0),
        &CamOptions::default(),
    );
    assert_eq!(a.plan.toolpaths.len(), 3);
    assert!(a.plan.warnings.iter().any(|w| w.contains("Engstelle")));
}

/// The probe stays at Z-20; kerf-sim's `thick_sheets_probe_inside_the_travel` runs these
/// programs with soft limits on.
#[test]
fn thick_sheets_probe_inside_the_travel() {
    let ring = tpl(Template::Ring {
        d: 80.0,
        d_in: 40.0,
    });
    for t in [16.0, 25.0] {
        let cut = CutParams {
            thickness: t,
            ..steel(12.0)
        };
        let a = audit(
            &[at(ring.clone(), 20.0, 20.0, 0.0, "Ring")],
            &cut,
            &CamOptions::default(),
        );
        a.assert_clean();
        assert!(a.gcode.contains("G38.2 Z-20 F"), "{t} mm");
    }
}

/// A 60 mm square ring open to the top through a 1 mm slot; kerf 1.4 closes the slot. The
/// cavity runs from 15 to 45.
fn slotted_ring() -> Contour {
    poly(&[
        (0.0, 0.0, 0.0),
        (60.0, 0.0, 0.0),
        (60.0, 60.0, 0.0),
        (30.5, 60.0, 0.0),
        (30.5, 45.0, 0.0),
        (45.0, 45.0, 0.0),
        (45.0, 15.0, 0.0),
        (15.0, 15.0, 0.0),
        (15.0, 45.0, 0.0),
        (29.5, 45.0, 0.0),
        (29.5, 60.0, 0.0),
        (0.0, 60.0, 0.0),
    ])
}

#[test]
fn part_in_a_void_is_cut_before_the_void() {
    // A disc in the cavity of the slotted ring: the void cut frees the slug the disc lies on.
    let ring = at(
        Shape {
            outer: slotted_ring(),
            holes: vec![],
        },
        20.0,
        20.0,
        0.0,
        "Rahmen",
    );
    // Upper right in the cavity: nearest first would cut the void before the disc.
    let disc = at(
        tpl(Template::Circle { d: 10.0 }),
        52.0,
        52.0,
        0.0,
        "Scheibe",
    );
    for parts in [vec![ring.clone(), disc.clone()], vec![disc, ring]] {
        let a = audit(&parts, &steel_kerf(3.0, 1.4), &CamOptions::default());
        a.assert_clean();
        let disc_part = parts.iter().position(|p| p.name == "Scheibe").unwrap();
        let order: Vec<_> = a.plan.toolpaths.iter().map(|t| (t.part, t.kind)).collect();
        let last_disc = order.iter().rposition(|t| t.0 == disc_part).unwrap();
        let void = order
            .iter()
            .position(|t| t.0 != disc_part && t.1 == PathKind::Hole)
            .expect("the void is cut");
        assert!(last_disc < void, "{order:?}");
    }
}

#[test]
fn void_behind_a_slot_narrower_than_the_kerf_is_cut_separately() {
    let cut = steel_kerf(3.0, 1.4);
    let a = audit(
        &[at(
            Shape {
                outer: slotted_ring(),
                holes: vec![],
            },
            20.0,
            20.0,
            0.0,
            "Rahmen",
        )],
        &cut,
        &CamOptions::default(),
    );
    a.assert_clean();
    assert_eq!(a.plan.toolpaths.len(), 2, "{:?}", a.plan.warnings);
    assert_eq!(a.plan.toolpaths[0].kind, PathKind::Hole);
    assert_eq!(a.plan.toolpaths[1].kind, PathKind::Outer);
    assert!(
        a.plan
            .warnings
            .iter()
            .any(|w| w.starts_with("Rahmen: Schlitz schmaler als die Fuge")),
        "{:?}",
        a.plan.warnings
    );
    assert!(a.gcode.contains("Rahmen: Innenform"), "{}", a.gcode);
    // Arial "e" and "s" at 12 mm close the same way (one at a time: as text they stand closer
    // than the kerf, which the UI warns about).
    for letter in ["e", "s"] {
        if let Some(parts) = letters_at(letter, 12.0) {
            let a = audit(&parts, &steel(3.0), &CamOptions::default());
            a.assert_clean();
            if letter == "e" {
                assert!(
                    a.plan.toolpaths.iter().any(|t| t.kind != PathKind::Outer),
                    "{:?}",
                    a.plan.warnings
                );
            }
        }
    }
}

// ---------------------------------------------------------------------------------------------
// Edge start: a sheet too thick to pierce (Entwurf Kanten-Anschnitt)
// ---------------------------------------------------------------------------------------------

/// Hole plates, a flange, gussets and rings arranged on a 1000 × 1500 sheet, as on the `?demo`
/// sheet, and that sheet as the outline the planner gets.
fn thick_sheet() -> (Vec<Placement>, Vec<P>) {
    let mut shapes: Vec<(Shape, String)> = Vec::new();
    let mut add = |t: Template, name: &str, n: usize| {
        for i in 0..n {
            shapes.push((tpl(t.clone()), format!("{name} {}", i + 1)));
        }
    };
    add(
        Template::HolePlate {
            w: 200.0,
            h: 120.0,
            r: 10.0,
            hole_d: 14.0,
            inset: 20.0,
            nx: 2,
            ny: 2,
        },
        "Fußplatte",
        2,
    );
    add(
        Template::Flange {
            d: 220.0,
            d_in: 80.0,
            n: 8,
            pcd: 170.0,
            hole_d: 14.0,
        },
        "Flansch",
        1,
    );
    add(
        Template::Gusset {
            a: 150.0,
            b: 150.0,
            c: 15.0,
        },
        "Knotenblech",
        3,
    );
    add(
        Template::Ring {
            d: 120.0,
            d_in: 60.0,
        },
        "Ring",
        2,
    );
    let sheet = Sheet {
        w: 1000.0,
        h: 1500.0,
        margin: 10.0,
        gap: 10.0,
    };
    let (parts, left) = arrange(&shapes, &sheet, true);
    assert!(left.is_empty());
    (
        parts,
        vec![(0.0, 0.0), (1000.0, 0.0), (1000.0, 1500.0), (0.0, 1500.0)],
    )
}

fn edge_options(sheet: &[P], holes: EdgeHoles) -> CamOptions {
    CamOptions {
        sheet: Some(sheet.to_vec()),
        edge_holes: holes,
        ..CamOptions::default()
    }
}

fn on_rect_edge(p: P) -> bool {
    p.0.abs() < 1e-6
        || p.1.abs() < 1e-6
        || (p.0 - 1000.0).abs() < 1e-6
        || (p.1 - 1500.0).abs() < 1e-6
}

#[test]
fn thick_sheet_outlines_start_at_the_sheet_edge() {
    let cut = steel(20.0);
    assert!(cut.edge_start && cut.pierce_height == cut.cut_height);
    let (parts, sheet) = thick_sheet();
    let a = audit(&parts, &cut, &edge_options(&sheet, EdgeHoles::Drill));
    a.assert_clean();
    let outers: Vec<&Toolpath> = a
        .plan
        .toolpaths
        .iter()
        .filter(|t| t.kind == PathKind::Outer)
        .collect();
    assert_eq!(outers.len(), parts.len());
    for t in &outers {
        assert_eq!(t.start, Start::Edge);
        assert!(on_rect_edge(t.pierce), "{:?}", t.pierce);
        // Probed on the sheet, on the lead-in, at most 10 mm in.
        let q = t.probe.expect("probe point");
        assert!(
            q.0 > 0.0 && q.1 > 0.0 && q.0 < 1000.0 && q.1 < 1500.0,
            "{q:?}"
        );
        assert!(dist(q, t.pierce) <= 10.0 + 1e-9);
        // A straight lead from the edge.
        assert_eq!(t.lead_in.len(), 1);
    }
    // No pierce anywhere: the torch fires at cut height and waits there.
    assert!(!a.gcode.contains("(Einstechen)") && !a.gcode.contains("(Zuendhoehe)"));
    assert!(
        a.gcode
            .contains("G4 P1.5 (warten, bis die Kante durch ist)")
    );
    assert!(
        a.gcode
            .contains("kein Einstechen: Anschnitt an der Blechkante")
    );
    // Parts along the sheet edge start straight from it; the rings in the second row have other
    // parts in the way, reach the edge through a gap and say so.
    for t in &outers {
        let b = t.path.bbox();
        let near = b
            .min_x
            .min(b.min_y)
            .min(1000.0 - b.max_x)
            .min(1500.0 - b.max_y);
        let lead = dist(t.pierce, (t.path.verts[0].x, t.path.verts[0].y));
        let warned = a.plan.warnings.iter().any(|w| {
            w.starts_with(&format!("{}:", parts[t.part].name)) && w.contains("näher an die Kante")
        });
        assert_eq!(lead > 50.0, warned, "{}: {lead}", parts[t.part].name);
        if near < 20.0 {
            assert!(lead < 20.0, "{}: {lead}", parts[t.part].name);
        }
    }
}

#[test]
fn thick_sheet_holes_start_over_drilled_holes() {
    let cut = steel(20.0);
    let (parts, sheet) = thick_sheet();
    let a = audit(&parts, &cut, &edge_options(&sheet, EdgeHoles::Drill));
    a.assert_clean();
    let holes: Vec<&Toolpath> = a
        .plan
        .toolpaths
        .iter()
        .filter(|t| t.kind != PathKind::Outer)
        .collect();
    assert!(!holes.is_empty());
    for t in &holes {
        assert_eq!(t.start, Start::Drill);
        // The drill (⌀ 8) keeps 1 mm off the cut path.
        let d = t.path.nearest_point(t.pierce).2;
        assert!(d >= DRILL_DIAMETER / 2.0 + 1.0 - 1e-6, "{d}");
        // Probed on solid sheet, off every hole of every part.
        let q = t.probe.expect("probe point");
        assert!(
            a.plan
                .toolpaths
                .iter()
                .filter(|h| h.kind != PathKind::Outer)
                .all(|h| !h.path.contains(q.0, q.1) || std::ptr::eq(h, *t)),
            "{q:?}"
        );
    }
    // The holes to drill are listed in the header, from the sheet corner.
    assert!(a.gcode.contains(&format!(
        "(Vorher bohren: {} Startbohrungen D8 mm, Mass ab Tafelecke)",
        holes.len()
    )));
    let first = holes[0].pierce;
    let listed = a.gcode.lines().any(|l| {
        l.starts_with("(Startbohrung ")
            && l.contains(&format!(
                "X{}",
                format!("{:.3}", first.0)
                    .trim_end_matches('0')
                    .trim_end_matches('.')
                    .replace('.', ",")
            ))
    });
    assert!(listed, "{}", &a.gcode[..1500.min(a.gcode.len())]);
}

#[test]
fn thick_sheet_outline_only_leaves_the_holes() {
    let cut = steel(20.0);
    let (parts, sheet) = thick_sheet();
    let a = audit(&parts, &cut, &edge_options(&sheet, EdgeHoles::Skip));
    a.assert_clean();
    assert!(a.plan.toolpaths.iter().all(|t| t.kind == PathKind::Outer));
    assert!(!a.gcode.contains("Startbohrung"));
    // Chosen in Schneiden: no warning to confirm about the holes.
    assert!(
        !a.plan.warnings.iter().any(|w| w.contains("Loch")),
        "{:?}",
        a.plan.warnings
    );
}

#[test]
fn thick_sheet_hole_too_small_for_a_drill_is_left() {
    let cut = steel(20.0);
    // A plate with 8 mm holes: no room for a ⌀ 8 start hole and 1 mm to the cut.
    let plate = tpl(Template::HolePlate {
        w: 120.0,
        h: 80.0,
        r: 5.0,
        hole_d: 8.0,
        inset: 20.0,
        nx: 2,
        ny: 1,
    });
    let sheet = vec![(0.0, 0.0), (500.0, 0.0), (500.0, 500.0), (0.0, 500.0)];
    let a = audit(
        &[at(plate, 20.0, 20.0, 0.0, "Platte")],
        &cut,
        &edge_options(&sheet, EdgeHoles::Drill),
    );
    a.assert_clean();
    assert_eq!(a.plan.toolpaths.len(), 1);
    assert_eq!(
        a.plan
            .warnings
            .iter()
            .filter(|w| w.contains("zu klein für eine Startbohrung"))
            .count(),
        2
    );
}

#[test]
fn thick_sheet_part_far_from_the_edge_warns() {
    let cut = steel(20.0);
    let ring = tpl(Template::Ring {
        d: 80.0,
        d_in: 40.0,
    });
    let sheet = vec![(0.0, 0.0), (500.0, 0.0), (500.0, 500.0), (0.0, 500.0)];
    let a = audit(
        &[at(ring.clone(), 200.0, 200.0, 0.0, "Ring")],
        &cut,
        &edge_options(&sheet, EdgeHoles::Drill),
    );
    a.assert_clean();
    assert!(
        a.plan
            .warnings
            .iter()
            .any(|w| w.starts_with("Ring:") && w.contains("näher an die Kante")),
        "{:?}",
        a.plan.warnings
    );
    // Two such rings: one warning naming both lengths.
    let a = audit(
        &[
            at(ring.clone(), 200.0, 200.0, 0.0, "Ring"),
            at(ring, 320.0, 300.0, 0.0, "Ring"),
        ],
        &cut,
        &edge_options(&sheet, EdgeHoles::Drill),
    );
    a.assert_clean();
    let long: Vec<&String> = a
        .plan
        .warnings
        .iter()
        .filter(|w| w.contains("Blechkante"))
        .collect();
    assert_eq!(long.len(), 1, "{:?}", a.plan.warnings);
    assert!(
        long[0].starts_with("2 × Ring: Weg von der Blechkante ") && long[0].contains(" und "),
        "{long:?}"
    );
}

#[test]
fn thick_sheet_without_a_sheet_plans_nothing() {
    let cut = steel(20.0);
    let ring = tpl(Template::Ring {
        d: 80.0,
        d_in: 40.0,
    });
    let p = plan(
        &[at(ring, 20.0, 20.0, 0.0, "Ring")],
        &cut,
        &CamOptions::default(),
    );
    assert!(p.toolpaths.is_empty());
    assert!(
        p.warnings
            .iter()
            .any(|w| w.contains("Blechkante unbekannt"))
    );
}

#[test]
fn thick_sheet_free_shape_starts_on_its_slanted_edge() {
    let cut = steel(16.0);
    // A sheet cut off at a slant on the right: the ring nearest that side starts there.
    let sheet = vec![(0.0, 0.0), (300.0, 0.0), (200.0, 300.0), (0.0, 300.0)];
    let ring = tpl(Template::Ring {
        d: 60.0,
        d_in: 20.0,
    });
    // Ring centre (205, 100); the slanted side runs from (300,0) to (200,300).
    let a = audit(
        &[at(ring, 175.0, 70.0, 0.0, "Ring")],
        &cut,
        &edge_options(&sheet, EdgeHoles::Skip),
    );
    a.assert_clean();
    let t = &a.plan.toolpaths[0];
    let (x, y) = t.pierce;
    // On the line 3x + y = 900.
    assert!((3.0 * x + y - 900.0).abs() < 1e-6, "{:?}", t.pierce);
}

#[test]
fn thick_sheet_lead_goes_round_an_area_cut_before() {
    let cut = steel(20.0);
    let ring = tpl(Template::Ring {
        d: 60.0,
        d_in: 20.0,
    });
    let sheet = vec![(0.0, 0.0), (500.0, 0.0), (500.0, 500.0), (0.0, 500.0)];
    // The ring sits 20 mm from the lower edge; below it the sheet was cut away before.
    let o = CamOptions {
        avoid: vec![(0.0, 0.0, 200.0, 15.0)],
        ..edge_options(&sheet, EdgeHoles::Skip)
    };
    let a = audit(&[at(ring, 50.0, 20.0, 0.0, "Ring")], &cut, &o);
    a.assert_clean();
    let t = &a.plan.toolpaths[0];
    assert!(t.pierce.1 > 1e-6, "{:?}", t.pierce);
    assert!(
        t.pierce.0.abs() < 1e-6,
        "from the left edge: {:?}",
        t.pierce
    );
}

// ---------------------------------------------------------------------------------------------
// Endurance: random jobs
// ---------------------------------------------------------------------------------------------

/// Rapids over parts that are cut free although a way round them at `keep` from their cut line
/// exists. The way is searched on a grid here, independent of the planner's own search.
fn needless_rapids_over_parts(plan: &Plan, o: &CamOptions, keep: f64) -> Vec<String> {
    const CELL: f64 = 3.0;
    let mut out = Vec::new();
    let mut free: Vec<(usize, Vec<P>)> = Vec::new();
    let area = |f: fn(f64, f64) -> f64, x: bool, s: f64| {
        plan.toolpaths
            .iter()
            .flat_map(|t| {
                let b = t.path.bbox();
                let v = if x {
                    [b.min_x, b.max_x]
                } else {
                    [b.min_y, b.max_y]
                };
                let p = if x { t.pierce.0 } else { t.pierce.1 };
                [v[0], v[1], p]
            })
            .chain(o.sheet.iter().flatten().map(|p| if x { p.0 } else { p.1 }))
            .fold(s, f)
    };
    let (x0, x1) = (
        area(f64::min, true, f64::INFINITY),
        area(f64::max, true, f64::NEG_INFINITY),
    );
    let (y0, y1) = (
        area(f64::min, false, f64::INFINITY),
        area(f64::max, false, f64::NEG_INFINITY),
    );
    for (i, tp) in plan.toolpaths.iter().enumerate() {
        if i > 0 {
            let from = plan.toolpaths[i - 1].end();
            let to = tp.probe.unwrap_or(tp.pierce);
            let mut at = from;
            let mut over = None;
            for &q in tp.via.iter().chain([&to]) {
                let n = (dist(at, q) / 0.5).ceil().max(1.0) as usize;
                for k in 0..=n {
                    let f = k as f64 / n as f64;
                    let p = (at.0 + (q.0 - at.0) * f, at.1 + (q.1 - at.1) * f);
                    over = over.or(free.iter().find(|(_, c)| inside(c, p)).map(|(j, _)| *j));
                }
                at = q;
            }
            if let Some(j) = over {
                // Flood from the start: cells far enough from every free part, or near the ends.
                let (nx, ny) = (
                    ((x1 - x0) / CELL) as usize + 1,
                    ((y1 - y0) / CELL) as usize + 1,
                );
                let cell = |p: P| {
                    (
                        (((p.0 - x0) / CELL).round().max(0.0) as usize).min(nx - 1),
                        (((p.1 - y0) / CELL).round().max(0.0) as usize).min(ny - 1),
                    )
                };
                let open = |c: (usize, usize)| {
                    let p = (x0 + c.0 as f64 * CELL, y0 + c.1 as f64 * CELL);
                    free.iter()
                        .all(|(_, f)| !inside(f, p) && polyline_dist(f, p, true) > keep)
                };
                let (a, b) = (cell(from), cell(to));
                let mut seen = vec![false; nx * ny];
                let mut todo = vec![a];
                while let Some(c) = todo.pop() {
                    for (dx, dy) in [(1i64, 0i64), (-1, 0), (0, 1), (0, -1)] {
                        let (u, v) = (c.0 as i64 + dx, c.1 as i64 + dy);
                        if u < 0 || v < 0 || u >= nx as i64 || v >= ny as i64 {
                            continue;
                        }
                        let d = (u as usize, v as usize);
                        if !seen[d.0 * ny + d.1] && open(d) {
                            seen[d.0 * ny + d.1] = true;
                            todo.push(d);
                        }
                    }
                }
                if seen[b.0 * ny + b.1] {
                    out.push(format!(
                        "rapid to cut {i} from {from:?} to {to:?} goes over cut {j}, a way round exists"
                    ));
                }
            }
        }
        let b = tp.path.bbox();
        if tp.kind == PathKind::Outer
            || (o.slat_spacing > 0.0 && b.width().min(b.height()) > o.slat_spacing)
        {
            free.push((i, contour_points(&tp.path, 2.0)));
        }
    }
    out
}

/// Random jobs through the whole audit. `KERF_SEEDS=from..to` runs others than the usual ones.
#[test]
fn random_jobs() {
    let (from, to) = std::env::var("KERF_SEEDS")
        .ok()
        .and_then(|s| {
            let (a, b) = s.split_once("..")?;
            Some((a.parse().ok()?, b.parse().ok()?))
        })
        .unwrap_or((0u64, 60u64));
    let threads = std::thread::available_parallelism().map_or(4, |n| n.get().min(8)) as u64;
    let faults: Vec<String> = std::thread::scope(|s| {
        let all: Vec<_> = (0..threads)
            .map(|t| {
                s.spawn(move || {
                    let mut out = Vec::new();
                    for seed in (from..to).filter(|n| n % threads == t) {
                        let done = std::panic::catch_unwind(|| {
                            let j = random::job(seed);
                            let a = audit(&j.parts, &j.cut, &j.options);
                            let mut f = a.faults.clone();
                            // Pierced at cut height the move down to it is none; it does no harm.
                            if j.cut.pierce_height == j.cut.cut_height {
                                f.retain(|t| !t.contains("move to the current position"));
                            }
                            // A web narrower than the kerf cannot be cut clean; the plan says so.
                            for p in &j.parts {
                                let web = |w: &String| w.starts_with(&format!("{}: Steg", p.name));
                                if a.plan.warnings.iter().any(web) {
                                    let i = j.parts.iter().position(|q| q.name == p.name).unwrap();
                                    f.retain(|t| {
                                        !(t.contains(&format!("(part {},", i + 1))
                                            && t.contains(&format!("cuts into part {} ", i + 1))
                                            || t.contains(&format!("(part {},", i + 1))
                                                && t.contains("pierce clearance"))
                                    });
                                }
                            }
                            if j.options.rapid_clearance > 0.0 {
                                f.extend(needless_rapids_over_parts(&a.plan, &j.options, 9.0));
                            }
                            f
                        });
                        match done {
                            Ok(f) => out.extend(f.into_iter().map(|t| format!("seed {seed}: {t}"))),
                            Err(_) => out.push(format!("seed {seed}: panics")),
                        }
                    }
                    out
                })
            })
            .collect();
        all.into_iter().flat_map(|t| t.join().unwrap()).collect()
    });
    assert!(
        faults.is_empty(),
        "{} faults:\n{}",
        faults.len(),
        faults.join("\n")
    );
}

/// A disc in the hole of a ring that counts as small (below 2.5 times the thickness, or as set) used to be pierced
/// in its middle.
#[test]
fn small_hole_with_a_part_in_it_starts_beside_the_part() {
    let parts = vec![
        at(
            tpl(Template::Ring {
                d: 160.0,
                d_in: 38.0,
            }),
            20.0,
            20.0,
            0.0,
            "Ring",
        ),
        at(
            tpl(Template::Circle { d: 14.0 }),
            93.0,
            93.0,
            0.0,
            "Scheibe",
        ),
    ];
    let o = CamOptions {
        hole_factor: 5.0,
        ..CamOptions::default()
    };
    let a = audit(&parts, &steel(10.0), &o);
    a.assert_clean();
    assert_eq!(a.read.cuts.len(), 3);
}

/// Two kerfs with less than a kerf between them: nothing stays there, and the plan says so.
#[test]
fn webs_narrower_than_the_kerf_are_named() {
    let plate = |x: f64| {
        let mut s = tpl(Template::Rect {
            w: 100.0,
            h: 60.0,
            r: 0.0,
        });
        s.holes = vec![
            Contour::circle(x, 30.0, 10.0),
            Contour::circle(60.0, 30.0, 10.0),
        ];
        vec![at(s, 20.0, 20.0, 0.0, "Platte")]
    };
    let webs = |x: f64| {
        let mut w = plan(&plate(x), &steel(3.0), &CamOptions::default()).warnings;
        w.retain(|w| w.contains("Steg"));
        w
    };
    assert_eq!(
        webs(10.5),
        ["Platte: Steg zwischen Loch 1 und dem Rand nur 0,5 mm, schmaler als die Fuge, brennt weg"]
    );
    assert_eq!(
        webs(39.6),
        ["Platte: Steg zwischen Loch 1 und Loch 2 nur 0,4 mm, schmaler als die Fuge, brennt weg"]
    );
    assert_eq!(webs(25.0), [""; 0]);
}
