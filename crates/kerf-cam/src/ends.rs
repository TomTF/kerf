//! Open ends in a drawing: where they are, what is missing because of them, and what closes them.
//!
//! The spots are always found in the drawing as it is in the file, so their numbers stay the same
//! whatever the operator chose. Only then the chosen ones are repaired. A repair is offered only
//! where it closes an outline: a chain of lines whose ends all find a partner.

use crate::dxf::{Seg, apart, join, turned};
use crate::gcode::num;
use crate::geom::{Contour, Vertex, arc_center, point_on};
use kerf_i18n::pick;
use serde::{Deserialize, Serialize};
use std::f64::consts::PI;

type P = (f64, f64);

/// Points closer than this join (mm).
pub(crate) const JOIN: f64 = 0.01;
/// Second try for drawings with small gaps (mm): closed without asking.
pub(crate) const JOIN_LOOSE: f64 = 0.1;
/// Gaps up to this are repaired together with one button (mm).
const GAP: f64 = 1.0;
/// Gaps up to this one by one: they may be meant (mm).
const GAP_SINGLE: f64 = 5.0;
/// A line that reaches this far beyond the corner is cut back (mm).
const OVER: f64 = 2.0;
/// A gap larger than this share of the outline is no slip: together, and one by one.
const SHARE: f64 = 0.1;
const SHARE_SINGLE: f64 = 0.3;
/// More open lines than this are not searched for repairs.
const MANY: usize = 4000;

/// What the operator chose, by the numbers of the spots.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct Choice {
    pub repair: Vec<usize>,
    /// "So lassen": an outline left open is no part, and what lies in it is.
    pub leave: Vec<usize>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum SpotKind {
    /// Two ends that do not reach each other.
    Gap,
    /// A line reaches beyond the corner.
    Over,
    /// One line or curve that belongs to no shape.
    Line,
    /// Several lines in a row that do not close.
    Run,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Fix {
    /// Small and with no other way to close it.
    Auto,
    /// Larger, or with a second way: only one by one.
    Single,
    None,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Closes {
    Hole,
    Part,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum SpotState {
    Open,
    Done,
    Left,
}

/// A place in the drawing to look at (drawing coordinates, mm).
#[derive(Debug, Clone, Serialize)]
pub struct Spot {
    pub id: usize,
    pub kind: SpotKind,
    pub fix: Fix,
    pub state: SpotState,
    /// What there is once its outline is closed.
    pub closes: Option<Closes>,
    /// The gap, how far the line reaches over, or the length of the open line (mm).
    pub size: f64,
    pub x: f64,
    pub y: f64,
    /// Open lines as the repair adds them, and what it cuts off.
    pub add: Vec<Contour>,
    pub cut: Vec<Contour>,
}

/// What a drawing holds besides its parts.
#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Rest {
    /// What was put right without asking, for the operator.
    pub notes: Vec<String>,
    pub spots: Vec<Spot>,
    /// Lines that are not cut, each open from its first to its last vertex.
    pub lines: Vec<Contour>,
    /// How many of `lines`, from the first on, belong to no shape.
    pub loose: usize,
    /// Closed outlines within an open one: neither parts nor holes until it is closed.
    pub stranded: Vec<Contour>,
    /// Outlines still open that would be parts.
    pub missing_parts: usize,
}

/// An outline that would close.
pub(crate) struct Ring {
    pub contour: Contour,
    pub repaired: bool,
    pub left: bool,
    /// Places in `Rest::spots`.
    pub spots: Vec<usize>,
}

fn verts(s: &Seg) -> (Vertex, Vertex) {
    (
        Vertex::new(s.a.0, s.a.1, s.b),
        Vertex::new(s.z.0, s.z.1, 0.0),
    )
}

fn length(s: &Seg) -> f64 {
    if s.b == 0.0 {
        return apart(s.a, s.z);
    }
    let (a, z) = verts(s);
    arc_center(a, z).1 * (4.0 * s.b.atan()).abs()
}

fn long(chain: &[Seg]) -> f64 {
    chain.iter().map(length).sum()
}

/// An open run as a contour that is not closed.
fn line_of(chain: &[Seg]) -> Contour {
    let mut v: Vec<Vertex> = chain.iter().map(|s| verts(s).0).collect();
    if let Some(l) = chain.last() {
        v.push(Vertex::new(l.z.0, l.z.1, 0.0));
    }
    Contour { verts: v }
}

fn ring_of(chain: &[Seg]) -> Contour {
    Contour {
        verts: chain.iter().map(|s| verts(s).0).collect(),
    }
}

/// The line or circle a segment lies on.
enum Track {
    Line { d: P },
    Circle { c: P, r: f64, turn: f64 },
}

fn track(s: &Seg) -> Track {
    if s.b == 0.0 {
        let l = apart(s.a, s.z).max(1e-12);
        return Track::Line {
            d: ((s.z.0 - s.a.0) / l, (s.z.1 - s.a.1) / l),
        };
    }
    let (a, z) = verts(s);
    let (c, r) = arc_center(a, z);
    Track::Circle {
        c,
        r,
        turn: s.b.signum(),
    }
}

/// How far `p`, a point on the track of `s`, lies beyond its end (mm along it, negative: before it).
fn beyond(s: &Seg, p: P) -> f64 {
    match track(s) {
        Track::Line { d } => (p.0 - s.z.0) * d.0 + (p.1 - s.z.1) * d.1,
        Track::Circle { c, r, turn } => {
            let angle = |q: P| (q.1 - c.1).atan2(q.0 - c.0);
            let d = ((angle(p) - angle(s.z)) * turn).rem_euclid(2.0 * PI);
            r * if d > PI { d - 2.0 * PI } else { d }
        }
    }
}

/// Where the tracks of two segments meet.
fn meet(s: &Seg, t: &Seg) -> Vec<P> {
    match (track(s), track(t)) {
        (Track::Line { d: d1 }, Track::Line { d: d2 }) => {
            let den = d1.0 * d2.1 - d1.1 * d2.0;
            if den.abs() < 1e-3 {
                return Vec::new();
            }
            let k = ((t.z.0 - s.z.0) * d2.1 - (t.z.1 - s.z.1) * d2.0) / den;
            vec![(s.z.0 + d1.0 * k, s.z.1 + d1.1 * k)]
        }
        (Track::Line { d }, Track::Circle { c, r, .. }) => on_circle(s.z, d, c, r),
        (Track::Circle { c, r, .. }, Track::Line { d }) => on_circle(t.z, d, c, r),
        (Track::Circle { c, r, .. }, Track::Circle { c: c2, r: r2, .. }) => {
            let l = apart(c, c2);
            if l < 1e-3 {
                return Vec::new();
            }
            let u = ((c2.0 - c.0) / l, (c2.1 - c.1) / l);
            let x = (l * l + r * r - r2 * r2) / (2.0 * l);
            let h2 = r * r - x * x;
            if h2 < 0.0 {
                return Vec::new();
            }
            let (h, m) = (h2.sqrt(), (c.0 + u.0 * x, c.1 + u.1 * x));
            vec![
                (m.0 - u.1 * h, m.1 + u.0 * h),
                (m.0 + u.1 * h, m.1 - u.0 * h),
            ]
        }
    }
}

fn on_circle(p: P, d: P, c: P, r: f64) -> Vec<P> {
    let k = (c.0 - p.0) * d.0 + (c.1 - p.1) * d.1;
    let foot = (p.0 + d.0 * k, p.1 + d.1 * k);
    let h2 = r * r - apart(foot, c).powi(2);
    if h2 < 0.0 {
        return Vec::new();
    }
    let h = h2.sqrt();
    vec![
        (foot.0 + d.0 * h, foot.1 + d.1 * h),
        (foot.0 - d.0 * h, foot.1 - d.1 * h),
    ]
}

/// The part of an arc or line of `len` mm (signed: against its travel) as a bulge.
fn bulge(s: &Seg, len: f64) -> f64 {
    match track(s) {
        Track::Line { .. } => 0.0,
        Track::Circle { r, turn, .. } => (turn * len / r / 4.0).tan(),
    }
}

/// `s` ending at `p` instead, and the piece cut off or added from `p` on.
fn ending_at(s: &Seg, p: P) -> (Seg, Seg) {
    let d = beyond(s, p);
    let kept = Seg {
        a: s.a,
        z: p,
        b: bulge(s, length(s) + d),
    };
    let rest = if d < 0.0 {
        Seg {
            a: p,
            z: s.z,
            b: bulge(s, -d),
        }
    } else {
        Seg {
            a: s.z,
            z: p,
            b: bulge(s, d),
        }
    };
    (kept, rest)
}

/// How two ends would meet. Each side is seen from its own chain, which runs towards the end.
struct Pairing {
    a: usize,
    b: usize,
    over: bool,
    size: f64,
    cost: f64,
    /// Which segment of the side is cut, counted from its end, and where.
    trim: [Option<(usize, P)>; 2],
    /// From end `a` to end `b`, after the trims.
    bridge: Vec<Seg>,
    at: P,
    /// Another end lies about as near.
    doubt: bool,
}

/// The segments of a chain near one end, running towards it, each with the way left to the end.
fn tail(segs: &[Seg], reach: f64) -> Vec<(Seg, f64)> {
    let mut out = Vec::new();
    let mut left = 0.0;
    for s in segs.iter().rev() {
        out.push((*s, left));
        left += length(s);
        if left > reach {
            break;
        }
    }
    out
}

fn pairing(ta: &[(Seg, f64)], tb: &[(Seg, f64)], reach: f64) -> Option<Pairing> {
    let plain = |over, size, cost, at| Pairing {
        a: 0,
        b: 0,
        over,
        size,
        cost,
        trim: [None, None],
        bridge: Vec::new(),
        at,
        doubt: false,
    };
    // Lines that cross, or touch, shortly before their ends.
    let mut best: Option<Pairing> = None;
    for (i, (sa, da)) in ta.iter().enumerate() {
        for (j, (sb, db)) in tb.iter().enumerate() {
            for p in meet(sa, sb) {
                let (ba, bb) = (beyond(sa, p), beyond(sb, p));
                let on = |b: f64, s: &Seg| b <= JOIN_LOOSE && b >= -length(s) - 1e-6;
                if !on(ba, sa) || !on(bb, sb) {
                    continue;
                }
                let (oa, ob) = ((da - ba).max(0.0), (db - bb).max(0.0));
                let cost = oa + ob;
                if oa > reach || ob > reach || cost < JOIN_LOOSE / 2.0 {
                    continue;
                }
                if best.as_ref().is_none_or(|b| cost < b.cost) {
                    best = Some(Pairing {
                        trim: [Some((i, p)), Some((j, p))],
                        ..plain(true, oa.max(ob), cost, p)
                    });
                }
            }
        }
    }
    if best.is_some() {
        return best;
    }

    let (sa, sb) = (&ta[0].0, &tb[0].0);
    let gap = apart(sa.z, sb.z);
    if gap > GAP_SINGLE {
        return None;
    }
    let at = ((sa.z.0 + sb.z.0) / 2.0, (sa.z.1 + sb.z.1) / 2.0);
    // A bit missing in one circle is filled along it.
    if let (
        Track::Circle { c, r, turn },
        Track::Circle {
            c: c2,
            r: r2,
            turn: t2,
        },
    ) = (track(sa), track(sb))
        && apart(c, c2) < 0.02
        && (r - r2).abs() < 0.02
        && turn != t2
        && beyond(sa, sb.z) > 0.0
    {
        let mut add = ending_at(sa, sb.z).1;
        add.z = sb.z;
        return Some(Pairing {
            bridge: vec![add],
            ..plain(false, gap, gap, at)
        });
    }
    // Both lines carried on to the corner; one of them may reach a little over it.
    let corner = meet(sa, sb)
        .into_iter()
        .map(|p| (beyond(sa, p), beyond(sb, p), p))
        .filter(|(ea, eb, _)| {
            let far = |e: f64, s: &Seg| e < -reach.min(length(s));
            !far(*ea, sa) && !far(*eb, sb) && ea.max(*eb) > 0.0 && ea.abs() + eb.abs() <= 2.2 * gap
        })
        .min_by(|a, b| (a.0.abs() + a.1.abs()).total_cmp(&(b.0.abs() + b.1.abs())));
    let Some((ea, eb, p)) = corner else {
        return Some(Pairing {
            bridge: vec![Seg {
                a: sa.z,
                z: sb.z,
                b: 0.0,
            }],
            ..plain(false, gap, gap, at)
        });
    };
    let mut bridge = Vec::new();
    let mut trim = [None, None];
    if ea > 1e-9 {
        bridge.push(ending_at(sa, p).1);
    } else {
        trim[0] = Some((0, p));
    }
    if eb > 1e-9 {
        bridge.extend(turned(&[ending_at(sb, p).1]));
    } else {
        trim[1] = Some((0, p));
    }
    let size = if ea.min(eb) < -JOIN_LOOSE {
        ea.max(eb)
    } else {
        gap
    };
    Some(Pairing {
        trim,
        bridge,
        ..plain(false, size, gap, if ea.min(eb) < 0.0 { p } else { at })
    })
}

/// Cuts a run that ends at its last segment back to `p` on segment `k` from the end.
fn cut_back(run: &mut Vec<Seg>, k: usize, p: P) -> Vec<Seg> {
    let keep = run.len().saturating_sub(k).max(1);
    let mut off = run.split_off(keep);
    if let Some(last) = run.pop() {
        let (kept, rest) = ending_at(&last, p);
        if beyond(&last, p) < -1e-9 {
            off.insert(0, rest);
        }
        run.push(kept);
    }
    off
}

/// Drops lines drawn twice, one over the other. Returns how many.
fn drop_doubles(pieces: &mut Vec<Vec<Seg>>) -> usize {
    let middle = |p: &[Seg]| {
        let (a, z) = verts(&p[p.len() / 2]);
        if p.len().is_multiple_of(2) {
            (a.x, a.y)
        } else {
            point_on(a, z, 0.5)
        }
    };
    let ends = |p: &[Seg]| (p[0].a, p[p.len() - 1].z);
    let left = |p: &[Seg]| ends(p).0.0.min(ends(p).1.0);
    pieces.sort_by(|a, b| left(a).total_cmp(&left(b)));
    let mut double = vec![false; pieces.len()];
    for i in 0..pieces.len() {
        if double[i] {
            continue;
        }
        let (p, l) = (&pieces[i], long(&pieces[i]));
        let tol = JOIN.min(l / 10.0);
        let near = |a: P, b: P| apart(a, b) <= tol;
        for j in i + 1..pieces.len() {
            let q = &pieces[j];
            if left(q) - left(p) > tol {
                break;
            }
            let ((a, z), (c, d)) = (ends(p), ends(q));
            let same = (near(a, c) && near(z, d)) || (near(a, d) && near(z, c));
            // The middle of a curve cut in the same way lies at the same point, up to its steps.
            if same && (long(q) - l).abs() <= tol && apart(middle(p), middle(q)) <= 2.0 * tol {
                double[j] = true;
            }
        }
    }
    let n = double.iter().filter(|d| **d).count();
    let mut d = double.into_iter();
    pieces.retain(|_| !d.next().unwrap_or(false));
    n
}

/// Of outlines drawn twice one stays. Returns how many went.
fn drop_double_contours(contours: &mut Vec<Contour>) -> usize {
    let before = contours.len();
    let mut kept: Vec<(Contour, f64)> = Vec::new();
    for c in contours.drain(..) {
        let (b, area) = (c.bbox(), c.area().abs());
        let twin = kept.iter().any(|(k, a)| {
            (a - area).abs() <= 1e-3 * area.max(1e-3) && {
                let o = k.bbox();
                [
                    b.min_x - o.min_x,
                    b.min_y - o.min_y,
                    b.max_x - o.max_x,
                    b.max_y - o.max_y,
                ]
                .iter()
                .all(|d| d.abs() <= JOIN)
                    && (c.length() - k.length()).abs() <= 1e-3 * k.length()
                    && c.verts
                        .iter()
                        .all(|v| k.nearest_point((v.x, v.y)).2 <= 2.0 * JOIN)
            }
        });
        if !twin {
            kept.push((c, area));
        }
    }
    contours.extend(kept.into_iter().map(|k| k.0));
    before - contours.len()
}

/// An outline that closes on itself with a line hanging on: the outline is one, the line stays.
fn untie(chain: Vec<Seg>, closed: &mut Vec<Contour>) -> Vec<Seg> {
    for run in [chain.clone(), turned(&chain)] {
        let end = run[run.len() - 1].z;
        for k in 1..run.len().saturating_sub(1) {
            if apart(run[k].a, end) <= JOIN {
                let c = ring_of(&run[k..]);
                if c.area().abs() > 0.01 {
                    closed.push(c);
                    return run[..k].to_vec();
                }
            }
        }
    }
    chain
}

fn count(
    n: usize,
    one: (&'static str, &'static str),
    many: (&'static str, &'static str),
) -> String {
    let (de, en) = if n == 1 { one } else { many };
    format!("{n} {}", pick(de, en))
}

/// Joins loose pieces into closed contours: exactly, then across gaps too small to matter. Adds
/// them to `contours` and says in `notes` what was put right. Returns the chains still open.
pub(crate) fn close_up(
    mut pieces: Vec<Vec<Seg>>,
    contours: &mut Vec<Contour>,
    notes: &mut Vec<String>,
) -> Vec<Vec<Seg>> {
    let doubles = drop_doubles(&mut pieces) + drop_double_contours(contours);
    let (joined, open) = join(pieces, JOIN);
    contours.extend(joined);
    let open = open.into_iter().map(|c| untie(c, contours)).collect();
    let (joined, open) = join(open, JOIN_LOOSE);
    if !joined.is_empty() {
        let (n, gap) = (joined.len(), num(JOIN_LOOSE));
        notes.push(pick(
            format!(
                "{n} Kontur{} mit kleinen Lücken (bis {} mm) geschlossen",
                if n == 1 { "" } else { "en" },
                gap.replace('.', ",")
            ),
            format!(
                "{n} contour{} with small gaps (up to {gap} mm) closed",
                if n == 1 { "" } else { "s" }
            ),
        ));
    }
    contours.extend(joined);
    if doubles > 0 {
        notes.push(count(
            doubles,
            ("doppelte Linie weggelassen", "line drawn twice, taken once"),
            (
                "doppelte Linien weggelassen",
                "lines drawn twice, taken once",
            ),
        ));
    }
    let before = contours.len();
    contours.retain(|c| c.verts.len() >= 2 && c.area().abs() > 1e-6);
    if contours.len() < before {
        notes.push(count(
            before - contours.len(),
            (
                "Kontur ohne Fläche weggelassen",
                "contour without area left out",
            ),
            (
                "Konturen ohne Fläche weggelassen",
                "contours without area left out",
            ),
        ));
    }
    open
}

/// Finds the spots in the open chains and repairs the chosen ones. Outlines closed that way go to
/// `contours`; all outlines that would close come back as rings.
pub(crate) fn mend(
    chains: Vec<Vec<Seg>>,
    choice: &Choice,
    contours: &mut Vec<Contour>,
    rest: &mut Rest,
) -> Vec<Ring> {
    // So many loose lines are no drawing with a slip in it; they are only listed.
    let n = chains.len();
    let look = n <= MANY;
    // Side 2i is the start of chain i, side 2i + 1 its end.
    let side = |e: usize| {
        if e % 2 == 1 {
            chains[e / 2].clone()
        } else {
            turned(&chains[e / 2])
        }
    };
    let lengths: Vec<f64> = chains.iter().map(|c| long(c)).collect();
    let ends: Vec<P> = (0..2 * n)
        .map(|e| {
            let c = &chains[e / 2];
            if e % 2 == 1 { c[c.len() - 1].z } else { c[0].a }
        })
        .collect();
    let reach = |e: usize| OVER.min(lengths[e / 2] / 3.0);
    let tails: Vec<Vec<(Seg, f64)>> = (0..2 * n).map(|e| tail(&side(e), reach(e))).collect();

    let mut pairs: Vec<Pairing> = Vec::new();
    for a in 0..if look { 2 * n } else { 0 } {
        for b in a + 1..2 * n {
            if apart(ends[a], ends[b]) > GAP_SINGLE + OVER {
                continue;
            }
            if let Some(p) = pairing(&tails[a], &tails[b], reach(a).min(reach(b))) {
                pairs.push(Pairing { a, b, ..p });
            }
        }
    }
    pairs.sort_by(|p, q| p.cost.total_cmp(&q.cost));
    let mut link: Vec<Option<usize>> = vec![None; 2 * n];
    // The two nearest partners of every end.
    let mut near: Vec<Vec<(usize, f64)>> = vec![Vec::new(); 2 * n];
    for (k, p) in pairs.iter().enumerate() {
        for e in [p.a, p.b] {
            if near[e].len() < 2 {
                near[e].push((k, p.cost));
            }
        }
    }
    for (k, p) in pairs.iter_mut().enumerate() {
        if link[p.a].is_some() || link[p.b].is_some() {
            continue;
        }
        p.doubt = (near[p.a].iter().chain(&near[p.b]))
            .any(|(other, c)| *other != k && *c < 1.5 * p.cost + JOIN_LOOSE);
        link[p.a] = Some(k);
        link[p.b] = Some(k);
    }

    // Rounds of chains whose ends all found a partner.
    let mut seen = vec![false; n];
    let mut rounds: Vec<Vec<(usize, usize)>> = Vec::new(); // (side it leaves by, pairing there)
    for first in 0..n {
        if seen[first] {
            continue;
        }
        let mut round = Vec::new();
        let mut out = 2 * first + 1;
        let closes = loop {
            let Some(k) = link[out] else { break false };
            round.push((out, k));
            let into = if pairs[k].a == out {
                pairs[k].b
            } else {
                pairs[k].a
            };
            if into == 2 * first {
                break true;
            }
            // Never back into a chain of this round.
            if into / 2 == first || round.len() > n {
                break false;
            }
            out = into ^ 1;
        };
        let around: f64 = round.iter().map(|(e, _)| lengths[e / 2]).sum();
        let small = |k: &usize| {
            let p = &pairs[*k];
            p.size <= if p.over { OVER } else { GAP_SINGLE } && p.size <= SHARE_SINGLE * around
        };
        if closes && round.iter().all(|(_, k)| small(k)) {
            for (e, k) in &round {
                seen[e / 2] = true;
                let p = &mut pairs[*k];
                p.doubt |= p.size > SHARE * around;
            }
            rounds.push(round);
        }
    }

    // The spots, those that can be repaired first, each group in reading order.
    struct Draft {
        rank: usize,
        spot: Spot,
        /// Round and place in it.
        from: Option<(usize, usize)>,
    }
    let mut drafts: Vec<Draft> = Vec::new();
    for (r, round) in rounds.iter().enumerate() {
        for (s, (_, k)) in round.iter().enumerate() {
            let p = &pairs[*k];
            let auto = !p.doubt && (p.over || p.size <= GAP);
            let mut cut = Vec::new();
            for (e, t) in [(p.a, p.trim[0]), (p.b, p.trim[1])] {
                if let Some((i, q)) = t {
                    let off = cut_back(&mut side(e), i, q);
                    if !off.is_empty() {
                        cut.push(line_of(&off));
                    }
                }
            }
            drafts.push(Draft {
                rank: usize::from(!auto),
                from: Some((r, s)),
                spot: Spot {
                    id: 0,
                    kind: if p.over {
                        SpotKind::Over
                    } else {
                        SpotKind::Gap
                    },
                    fix: if auto { Fix::Auto } else { Fix::Single },
                    state: SpotState::Open,
                    closes: None,
                    size: p.size,
                    x: p.at.0,
                    y: p.at.1,
                    add: if p.bridge.is_empty() {
                        Vec::new()
                    } else {
                        vec![line_of(&p.bridge)]
                    },
                    cut,
                },
            });
        }
    }
    for (i, chain) in chains.iter().enumerate() {
        if seen[i] {
            continue;
        }
        let mut half = lengths[i] / 2.0;
        let mut at = chain[0].a;
        for s in chain {
            let l = length(s);
            if half <= l {
                let (a, z) = verts(s);
                at = point_on(a, z, half / l.max(1e-12));
                break;
            }
            half -= l;
        }
        rest.lines.push(line_of(chain));
        rest.loose += 1;
        // A curve comes in many short lines; it is one line all the same.
        let bends = chain.windows(2).any(|w| {
            let (a, b) = (end_dir(&w[0]), start_dir(&w[1]));
            a.0 * b.0 + a.1 * b.1 < 0.9
        });
        drafts.push(Draft {
            rank: 2,
            from: None,
            spot: Spot {
                id: 0,
                kind: if bends { SpotKind::Run } else { SpotKind::Line },
                fix: Fix::None,
                state: SpotState::Open,
                closes: None,
                size: lengths[i],
                x: at.0,
                y: at.1,
                add: Vec::new(),
                cut: Vec::new(),
            },
        });
    }
    // Reading order: row by row from the top. What lies hardly lower stands in the same row.
    drafts.sort_by(|a, b| (a.rank.cmp(&b.rank)).then(b.spot.y.total_cmp(&a.spot.y)));
    let (low, high) =
        (ends.iter()).fold((f64::MAX, f64::MIN), |(l, h), p| (l.min(p.1), h.max(p.1)));
    let row = 0.04 * (high - low);
    let mut from = 0;
    while from < drafts.len() {
        let (rank, top) = (drafts[from].rank, drafts[from].spot.y);
        let n = (drafts[from..].iter())
            .take_while(|d| d.rank == rank && top - d.spot.y <= row)
            .count();
        drafts[from..from + n].sort_by(|a, b| a.spot.x.total_cmp(&b.spot.x));
        from += n;
    }
    let mut id_of: Vec<Vec<usize>> = rounds.iter().map(|r| vec![0; r.len()]).collect();
    for (id, d) in drafts.iter_mut().enumerate() {
        d.spot.id = id;
        if d.spot.fix != Fix::None {
            if choice.repair.contains(&id) {
                d.spot.state = SpotState::Done;
            } else if choice.leave.contains(&id) {
                d.spot.state = SpotState::Left;
            }
        }
        if let Some((r, s)) = d.from {
            id_of[r][s] = id;
        }
    }
    rest.spots = drafts.into_iter().map(|d| d.spot).collect();

    let mut rings = Vec::new();
    for (r, round) in rounds.iter().enumerate() {
        let done = |s: usize| rest.spots[id_of[r][s]].state == SpotState::Done;
        // Each chain with the bridge after it, once all repaired, once only the chosen ones.
        let build = |all: bool| -> Vec<(Vec<Seg>, bool)> {
            (0..round.len())
                .map(|s| {
                    let (out, k) = round[s];
                    let before = (s + round.len() - 1) % round.len();
                    let mut run = side(out);
                    let trim = |k: usize, e: usize| {
                        let p = &pairs[k];
                        if p.a == e { p.trim[0] } else { p.trim[1] }
                    };
                    let joined = all || done(s);
                    if joined && let Some((i, p)) = trim(k, out) {
                        cut_back(&mut run, i, p);
                    }
                    if (all || done(before))
                        && let Some((i, p)) = trim(round[before].1, out ^ 1)
                    {
                        run = turned(&run);
                        cut_back(&mut run, i, p);
                        run = turned(&run);
                    }
                    if joined {
                        let p = &pairs[k];
                        run.extend(if p.a == out {
                            p.bridge.clone()
                        } else {
                            turned(&p.bridge)
                        });
                    }
                    (run, joined)
                })
                .collect()
        };
        let whole: Vec<Seg> = build(true).into_iter().flat_map(|b| b.0).collect();
        let contour = ring_of(&whole);
        let repaired = (0..round.len()).all(done);
        if repaired {
            contours.push(contour.clone());
        } else {
            let mut runs = build(false);
            // Start behind an open spot, so that each run is one line.
            let open = runs.iter().position(|b| !b.1).unwrap_or(0);
            let len = runs.len();
            runs.rotate_left((open + 1) % len);
            let mut line = Vec::new();
            for (run, joined) in runs {
                line.extend(run);
                if !joined {
                    rest.lines.push(line_of(&std::mem::take(&mut line)));
                }
            }
        }
        rings.push(Ring {
            contour,
            repaired,
            left: id_of[r]
                .iter()
                .any(|i| rest.spots[*i].state == SpotState::Left),
            spots: id_of[r].clone(),
        });
    }
    rings
}

fn start_dir(s: &Seg) -> P {
    crate::geom::start_tangent(&line_of(&[*s]), 0)
}

fn end_dir(s: &Seg) -> P {
    crate::geom::end_tangent(&line_of(&[*s]), 0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::dxf::{DxfImport, import_in};

    fn dxf(ents: &[String]) -> String {
        format!(
            "0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n4\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n{}0\nENDSEC\n0\nEOF\n",
            ents.concat()
        )
    }
    fn line(x1: f64, y1: f64, x2: f64, y2: f64) -> String {
        format!("0\nLINE\n8\n0\n10\n{x1}\n20\n{y1}\n11\n{x2}\n21\n{y2}\n")
    }
    /// Counter-clockwise from `s` to `t` degrees.
    fn arc(x: f64, y: f64, r: f64, s: f64, t: f64) -> String {
        format!("0\nARC\n8\n0\n10\n{x}\n20\n{y}\n40\n{r}\n50\n{s}\n51\n{t}\n")
    }
    fn circle(x: f64, y: f64, r: f64) -> String {
        format!("0\nCIRCLE\n8\n0\n10\n{x}\n20\n{y}\n40\n{r}\n")
    }
    fn rect(x: f64, y: f64, w: f64, h: f64) -> Vec<String> {
        vec![
            line(x, y, x + w, y),
            line(x + w, y, x + w, y + h),
            line(x + w, y + h, x, y + h),
            line(x, y + h, x, y),
        ]
    }
    fn read(ents: &[String], repair: &[usize], leave: &[usize]) -> DxfImport {
        let choice = Choice {
            repair: repair.to_vec(),
            leave: leave.to_vec(),
        };
        import_in(&dxf(ents), false, &choice).unwrap()
    }
    fn kinds(d: &DxfImport) -> Vec<(SpotKind, Fix, Option<Closes>)> {
        d.rest
            .spots
            .iter()
            .map(|s| (s.kind, s.fix, s.closes))
            .collect()
    }
    fn near(a: f64, b: f64) -> bool {
        (a - b).abs() < 1e-6
    }
    fn holes(d: &DxfImport) -> Vec<f64> {
        let mut a: Vec<f64> = (d.import.parts.iter())
            .flat_map(|p| p.shape.holes.iter().map(|h| h.area().abs()))
            .collect();
        a.sort_by(f64::total_cmp);
        a
    }

    /// The plate of the draft (N1): a D-shaped hole with a gap of 0.8 mm, a slot whose upper line
    /// reaches 1.2 mm over, a line that belongs to nothing.
    fn plate() -> Vec<String> {
        let mut e = rect(0.0, 0.0, 96.0, 68.0);
        e.push(arc(28.0, 34.0, 10.0, 60.0, 300.0));
        let y = 10.0 * 60f64.to_radians().sin();
        e.push(line(33.0, 34.0 - y, 33.0, 34.0 + y - 0.8));
        e.push(line(56.0, 39.0, 83.2, 39.0));
        e.push(line(82.0, 39.0, 82.0, 29.0));
        e.push(line(82.0, 29.0, 56.0, 29.0));
        e.push(line(56.0, 29.0, 56.0, 39.0));
        e.push(line(35.0, 14.0, 49.0, 14.0));
        e
    }
    fn d_area() -> f64 {
        // The segment left of the chord at x = 33: circle less the cap of 120°.
        let cap = 50.0 * (2.0 * PI / 3.0 - (2.0 * PI / 3.0).sin());
        PI * 100.0 - cap
    }

    #[test]
    fn a_gap_and_a_line_over_the_corner_are_found_and_repaired() {
        let d = read(&plate(), &[], &[]);
        use {Closes::*, Fix::*, SpotKind::*};
        assert_eq!(
            kinds(&d),
            [
                (Gap, Auto, Some(Hole)),
                (Over, Auto, Some(Hole)),
                (Line, None, Option::None)
            ]
        );
        let s = &d.rest.spots;
        assert!(near(s[0].size, 0.8) && near(s[1].size, 1.2) && near(s[2].size, 14.0));
        assert!(near(s[1].x, 82.0) && near(s[1].y, 39.0) && near(s[2].x, 42.0));
        assert!(near(s[0].add[0].bbox().height(), 0.8) && s[0].cut.is_empty());
        assert!(near(s[1].cut[0].bbox().width(), 1.2) && s[1].add.is_empty());
        assert_eq!(
            (
                d.import.parts.len(),
                d.import.parts[0].missing,
                d.rest.lines.len()
            ),
            (1, 2, 3)
        );
        // The loose line comes first, the two open holes after it.
        assert!(d.rest.loose == 1 && near(d.rest.lines[0].bbox().width(), 14.0));
        assert!(holes(&d).is_empty());

        let d = read(&plate(), &[0, 1], &[]);
        assert_eq!((d.import.parts[0].missing, d.rest.lines.len()), (0, 1));
        let h = holes(&d);
        assert!(near(h[0], d_area()) && near(h[1], 260.0), "{h:?}");
        assert_eq!(d.rest.spots[0].state, SpotState::Done);
        assert_eq!(d.rest.spots[0].closes, Some(Hole));

        // One of them, the other left: its hole stays missing.
        let d = read(&plate(), &[1], &[0]);
        assert_eq!((holes(&d).len(), d.import.parts[0].missing), (1, 1));
        assert_eq!(d.rest.spots[0].state, SpotState::Left);
    }

    #[test]
    fn the_order_and_the_direction_of_the_lines_do_not_matter() {
        let e = plate();
        let want = kinds(&read(&e, &[], &[]));
        for k in 0..e.len() {
            let mut r = e.clone();
            r.rotate_left(k);
            if k % 2 == 1 {
                r.reverse();
            }
            assert_eq!(kinds(&read(&r, &[], &[])), want, "{k}");
            let h = holes(&read(&r, &[0, 1], &[]));
            assert!(near(h[0], d_area()) && near(h[1], 260.0), "{k} {h:?}");
        }
    }

    #[test]
    fn an_open_outline_is_no_part_and_its_holes_are_none_either() {
        let mut e = rect(0.0, 0.0, 96.0, 68.0);
        e[2] = line(95.4, 68.0, 0.0, 68.0);
        e.push(circle(20.0, 20.0, 5.0));
        e.push(circle(70.0, 20.0, 5.0));
        let d = read(&e, &[], &[]);
        assert_eq!(kinds(&d), [(SpotKind::Gap, Fix::Auto, Some(Closes::Part))]);
        assert_eq!(
            (
                d.import.parts.len(),
                d.rest.missing_parts,
                d.rest.stranded.len()
            ),
            (0, 1, 2)
        );
        let d = read(&e, &[0], &[]);
        assert_eq!((d.import.parts.len(), d.rest.missing_parts), (1, 0));
        assert!(near(d.import.parts[0].shape.outer.area(), 96.0 * 68.0));
        assert_eq!(holes(&d).len(), 2);
        assert!(d.rest.lines.is_empty() && d.rest.stranded.is_empty());
        // Left as it is, the circles are what there is to cut.
        let d = read(&e, &[], &[0]);
        assert_eq!((d.import.parts.len(), d.rest.missing_parts), (2, 0));
        assert_eq!(d.rest.spots[0].closes, Some(Closes::Part));
    }

    #[test]
    fn corners_are_carried_on_and_circles_go_round() {
        // Both lines end 0.5 mm before the corner.
        let mut e = rect(0.0, 0.0, 40.0, 30.0);
        e[0] = line(0.0, 0.0, 39.5, 0.0);
        e[1] = line(40.0, 0.5, 40.0, 30.0);
        let d = read(&e, &[0], &[]);
        assert!(near(d.import.parts[0].shape.outer.area(), 1200.0));
        // A line that stops short of one that reaches over.
        e[0] = line(0.0, 0.0, 41.0, 0.0);
        let d = read(&e, &[], &[]);
        assert_eq!(kinds(&d)[0].0, SpotKind::Gap);
        assert!(near(d.rest.spots[0].size, 0.5) && d.rest.spots[0].cut.len() == 1);
        let d = read(&e, &[0], &[]);
        assert!(near(d.import.parts[0].shape.outer.area(), 1200.0));
        // A circle with a bit missing.
        let d = read(&[arc(0.0, 0.0, 20.0, 2.0, 360.0)], &[0], &[]);
        assert!(near(d.import.parts[0].shape.outer.area(), PI * 400.0));
        // An arc that runs over the line it ends at.
        let y = 10.0 * 60f64.to_radians().sin();
        let e = [
            arc(28.0, 34.0, 10.0, 54.0, 300.0),
            line(33.0, 34.0 - y, 33.0, 34.0 + y),
        ];
        let d = read(&e, &[], &[]);
        assert_eq!(kinds(&d), [(SpotKind::Over, Fix::Auto, Some(Closes::Part))]);
        let d = read(&e, &[0], &[]);
        assert!(near(d.import.parts[0].shape.outer.area(), d_area()));
    }

    #[test]
    fn two_gaps_in_one_outline_are_two_spots() {
        let mut e = rect(0.0, 0.0, 40.0, 30.0);
        e[0] = line(0.0, 0.0, 39.4, 0.0);
        e[2] = line(40.0, 30.0, 0.6, 30.0);
        let d = read(&e, &[], &[]);
        assert_eq!((d.rest.spots.len(), d.rest.missing_parts), (2, 1));
        for (one, other) in [(0, 1), (1, 0)] {
            let d = read(&e, &[one], &[]);
            assert_eq!((d.import.parts.len(), d.rest.missing_parts), (0, 1));
            assert_eq!(d.rest.lines.len(), 1);
            assert_eq!(d.rest.spots[other].state, SpotState::Open);
        }
        let d = read(&e, &[0, 1], &[]);
        assert!(near(d.import.parts[0].shape.outer.area(), 1200.0));
    }

    #[test]
    fn what_may_be_meant_is_never_repaired_with_the_rest() {
        // 3.4 mm open.
        let mut e = rect(0.0, 0.0, 40.0, 30.0);
        e[2] = line(36.6, 30.0, 0.0, 30.0);
        assert_eq!(
            kinds(&read(&e, &[], &[])),
            [(SpotKind::Gap, Fix::Single, Some(Closes::Part))]
        );
        assert_eq!(read(&e, &[0], &[]).import.parts.len(), 1);
        // 8 mm: an open run.
        e[2] = line(32.0, 30.0, 0.0, 30.0);
        assert_eq!(
            kinds(&read(&e, &[], &[])),
            [(SpotKind::Run, Fix::None, None)]
        );
        // Two lines end beside the same corner: which one is it?
        let mut e = rect(0.0, 0.0, 40.0, 30.0);
        e[2] = line(39.4, 30.0, 0.0, 30.0);
        e.push(line(40.0, 30.7, 60.0, 30.7));
        assert_eq!(kinds(&read(&e, &[], &[]))[0].1, Fix::Single);
        // Lines that only cross, or end near each other, are no shape.
        for e in [
            vec![line(0.0, 0.0, 10.0, 0.0), line(5.0, -5.0, 5.0, 5.0)],
            vec![line(0.0, 0.0, 10.0, 0.0), line(10.5, 0.0, 20.0, 0.0)],
            vec![line(0.0, 0.0, 0.0, 3.0)],
        ] {
            let d = read(&e, &[0], &[]);
            assert!(d.rest.spots.iter().all(|s| s.fix == Fix::None), "{e:?}");
            assert!(d.import.parts.is_empty());
        }
    }

    #[test]
    fn lines_drawn_twice_count_once_and_a_line_hanging_on_stays_out() {
        let mut e = rect(0.0, 0.0, 40.0, 30.0);
        e.push(line(40.0, 0.0, 0.0, 0.0));
        e.push(arc(20.0, 15.0, 5.0, 0.0, 180.0));
        e.push(arc(20.0, 15.0, 5.0, 180.0, 0.0));
        e.push(arc(20.0, 15.0, 5.0, 0.0, 180.0));
        e.push(circle(8.0, 8.0, 2.0));
        e.push(circle(8.0, 8.0, 2.0));
        let d = read(&e, &[], &[]);
        assert_eq!(d.rest.notes, ["3 doppelte Linien weggelassen"]);
        assert!(d.rest.spots.is_empty());
        assert_eq!((d.import.parts.len(), holes(&d).len()), (1, 2));

        // A line from the corner outwards.
        for k in 0..5 {
            let mut e = rect(0.0, 0.0, 40.0, 30.0);
            e.push(line(40.0, 30.0, 60.0, 50.0));
            e.rotate_left(k);
            let d = read(&e, &[], &[]);
            assert_eq!(d.import.parts.len(), 1, "{k}");
            assert_eq!(kinds(&d), [(SpotKind::Line, Fix::None, None)], "{k}");
        }
    }

    #[test]
    fn small_gaps_close_without_asking_and_say_so() {
        let mut e = rect(0.0, 0.0, 10.0, 10.0);
        e[3] = line(0.0, 10.0, 0.0, 0.05);
        let d = read(&e, &[], &[]);
        assert_eq!(
            d.rest.notes,
            ["1 Kontur mit kleinen Lücken (bis 0,1 mm) geschlossen"]
        );
        assert!(d.rest.spots.is_empty() && d.import.warnings.is_empty());
    }

    #[test]
    fn many_open_lines_take_no_long_time() {
        // Just within what is searched, and beyond it.
        for n in [3900, 6000] {
            let e: Vec<String> = (0..n)
                .map(|k| {
                    let (x, y) = (f64::from(k % 100) * 3.0, f64::from(k / 100) * 3.0);
                    line(x, y, x + 2.5, y + 0.5)
                })
                .collect();
            let t = std::time::Instant::now();
            let d = read(&e, &[], &[]);
            println!("{n} lines: {:?}", t.elapsed());
            assert_eq!(d.rest.spots.len(), n as usize);
            assert!(t.elapsed().as_secs() < 20, "{:?}", t.elapsed());
        }
    }
}
