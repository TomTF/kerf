//! DXF import (ASCII, as Onshape, Fusion and most CAD programs write it).
//!
//! Reads LINE, ARC, CIRCLE, LWPOLYLINE, POLYLINE, SPLINE and ELLIPSE from the ENTITIES section,
//! joins loose segments into closed contours, and sorts them into parts: a contour inside a part
//! is a hole, a contour inside a hole is a part again. Arcs stay arcs; splines and ellipses
//! become short line segments. Everything else (text, dimensions, hatches, blocks) is skipped
//! and named in the warnings.

use crate::Shape;
use crate::ends::{Choice, Closes, Rest, Ring, close_up, mend};
use crate::geom::{Contour, Inside, Vertex};
use kerf_i18n::pick;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap};
use std::f64::consts::PI;

/// A part found in the drawing: the shape moved so its box starts at (0, 0), and where it was.
#[derive(Debug, Clone, Serialize)]
pub struct ImportedPart {
    pub shape: Shape,
    pub x: f64,
    pub y: f64,
    /// Holes of the part whose outline is open in the drawing: they are not cut.
    #[serde(skip_serializing_if = "is_zero")]
    pub missing: usize,
}

fn is_zero(n: &usize) -> bool {
    *n == 0
}

#[derive(Debug, Clone, Serialize)]
pub struct Import {
    pub parts: Vec<ImportedPart>,
    /// For the operator, in German.
    pub warnings: Vec<String>,
    /// Unit the drawing declared, e.g. "mm" or "Zoll".
    pub unit: String,
}

/// A DXF drawing: the parts and whether the file says what its numbers are.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DxfImport {
    #[serde(flatten)]
    pub import: Import,
    #[serde(flatten)]
    pub rest: Rest,
    /// The drawing names a unit Kerf knows. If not, the operator says whether it is mm or inches.
    pub unit_stated: bool,
}

/// Splines and ellipses: largest deviation of the line segments from the curve (mm).
const CHORD: f64 = 0.02;

/// One group: code and value.
type Pair<'a> = (i32, &'a str);

fn pairs(text: &str) -> Result<Vec<Pair<'_>>, String> {
    let lines: Vec<&str> = text.lines().collect();
    if lines.len() < 2 {
        return Err(pick(
            "Die Datei ist leer oder keine DXF-Datei",
            "The file is empty or not a DXF file",
        )
        .into());
    }
    let mut out = Vec::with_capacity(lines.len() / 2);
    for (k, ch) in lines.chunks(2).enumerate() {
        let [code, value] = ch else { break };
        let code: i32 = code.trim().parse().map_err(|_| {
            if k == 0 && text.starts_with("AutoCAD Binary DXF") {
                pick(
                    "Binäre DXF-Dateien werden nicht gelesen. Bitte als ASCII-DXF speichern.",
                    "Binary DXF files are not read. Please save as ASCII DXF.",
                )
                .to_string()
            } else {
                pick(
                    format!("Keine lesbare DXF-Datei (Zeile {})", 2 * k + 1),
                    format!("Not a readable DXF file (line {})", 2 * k + 1),
                )
            }
        })?;
        out.push((code, value.trim()));
    }
    Ok(out)
}

/// An entity: its type and groups.
struct Entity<'a> {
    kind: &'a str,
    groups: Vec<Pair<'a>>,
}

impl Entity<'_> {
    fn f(&self, code: i32) -> Option<f64> {
        self.groups
            .iter()
            .find(|g| g.0 == code)
            .and_then(|g| g.1.parse().ok())
    }
    fn all(&self, code: i32) -> Vec<f64> {
        self.groups
            .iter()
            .filter(|g| g.0 == code)
            .filter_map(|g| g.1.parse().ok())
            .collect()
    }
    fn flags(&self) -> i64 {
        self.f(70).unwrap_or(0.0) as i64
    }
    /// The entity's plane is seen from below (extrusion −Z): X is mirrored.
    fn mirrored(&self) -> bool {
        self.f(230).is_some_and(|z| z < 0.0)
    }
}

/// Header unit, ENTITIES as entities.
fn sections<'a>(p: &[Pair<'a>]) -> (Option<i64>, Vec<Entity<'a>>) {
    let mut unit = None;
    let mut ents = Vec::new();
    let mut section = "";
    let mut i = 0;
    while i < p.len() {
        let (code, value) = p[i];
        if code == 0 && value == "SECTION" {
            section = p.get(i + 1).filter(|g| g.0 == 2).map_or("", |g| g.1);
            i += 2;
            continue;
        }
        if code == 0 && value == "ENDSEC" {
            section = "";
        } else if section == "HEADER" && code == 9 && value == "$INSUNITS" {
            unit = p.get(i + 1).and_then(|g| g.1.parse().ok());
        } else if section == "ENTITIES" && code == 0 {
            let start = i + 1;
            let mut end = start;
            while end < p.len() && p[end].0 != 0 {
                end += 1;
            }
            ents.push(Entity {
                kind: value,
                groups: p[start..end].to_vec(),
            });
            i = end;
            continue;
        }
        i += 1;
    }
    (unit, ents)
}

/// A segment between two points; `b` is the bulge (0 = line).
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub(crate) struct Seg {
    pub a: (f64, f64),
    pub z: (f64, f64),
    pub b: f64,
}

impl Seg {
    /// Straight from end to end.
    fn length(&self) -> f64 {
        apart(self.a, self.z)
    }
}

pub(crate) fn apart(p: (f64, f64), q: (f64, f64)) -> f64 {
    (p.0 - q.0).hypot(p.1 - q.1)
}

#[derive(Default)]
struct Found {
    /// CHORD in the drawing's unit.
    chord: f64,
    /// Open lines and curves, each as one piece however many segments it has.
    pieces: Vec<Vec<Seg>>,
    closed: Vec<Contour>,
    skipped: BTreeMap<String, usize>,
}

impl Found {
    /// A chain of points with bulges, open or closed.
    fn chain(&mut self, verts: Vec<Vertex>, closed: bool) {
        let mut verts: Vec<Vertex> = verts
            .into_iter()
            .filter(|v| v.x.is_finite() && v.y.is_finite())
            .collect();
        // A closed chain that repeats its first point.
        if verts.len() > 2 {
            let (f, l) = (verts[0], verts[verts.len() - 1]);
            if (f.x - l.x).hypot(f.y - l.y) < 1e-9 {
                verts.pop();
                return self.chain(verts, true);
            }
        }
        if closed && verts.len() >= 2 {
            self.closed.push(Contour { verts });
            return;
        }
        let piece: Vec<Seg> = verts
            .windows(2)
            .map(|w| Seg {
                a: (w[0].x, w[0].y),
                z: (w[1].x, w[1].y),
                b: w[0].b,
            })
            .filter(|s| s.length() > 1e-9)
            .collect();
        if !piece.is_empty() {
            self.pieces.push(piece);
        }
    }

    fn seg(&mut self, a: (f64, f64), z: (f64, f64), b: f64) {
        let s = Seg { a, z, b };
        if s.length() > 1e-9 {
            self.pieces.push(vec![s]);
        }
    }

    fn points(&mut self, pts: Vec<(f64, f64)>, closed: bool) {
        self.chain(
            pts.into_iter()
                .map(|(x, y)| Vertex::new(x, y, 0.0))
                .collect(),
            closed,
        );
    }
}

fn mx(m: bool, x: f64) -> f64 {
    if m { -x } else { x }
}

fn read_entity(e: &Entity, polyline: Option<&mut Vec<Vertex>>, f: &mut Found) {
    let m = e.mirrored();
    match e.kind {
        "LINE" => {
            let (Some(x1), Some(y1), Some(x2), Some(y2)) = (e.f(10), e.f(20), e.f(11), e.f(21))
            else {
                return;
            };
            f.seg((mx(m, x1), y1), (mx(m, x2), y2), 0.0);
        }
        "CIRCLE" => {
            let (Some(x), Some(y), Some(r)) = (e.f(10), e.f(20), e.f(40)) else {
                return;
            };
            if r > 0.0 {
                f.closed.push(Contour::circle(mx(m, x), y, r));
            }
        }
        "ARC" => {
            let (Some(x), Some(y), Some(r), Some(s), Some(t)) =
                (e.f(10), e.f(20), e.f(40), e.f(50), e.f(51))
            else {
                return;
            };
            // Counter-clockwise from s to t; seen from below it runs the other way round.
            let (s, t) = if m { (180.0 - t, 180.0 - s) } else { (s, t) };
            let x = mx(m, x);
            let mut sweep = (t - s).rem_euclid(360.0);
            if sweep < 1e-9 {
                sweep = 360.0;
            }
            let p = |deg: f64| {
                (
                    x + r * deg.to_radians().cos(),
                    y + r * deg.to_radians().sin(),
                )
            };
            if sweep >= 360.0 - 1e-9 {
                f.closed.push(Contour::circle(x, y, r));
            } else if sweep > 180.0 {
                // Two halves keep the bulge small.
                f.seg(p(s), p(s + sweep / 2.0), (sweep / 8.0).to_radians().tan());
                f.seg(p(s + sweep / 2.0), p(t), (sweep / 8.0).to_radians().tan());
            } else {
                f.seg(p(s), p(t), (sweep / 4.0).to_radians().tan());
            }
        }
        "LWPOLYLINE" => {
            // Vertices: each 10 starts one; 20 and 42 belong to the last.
            let mut verts: Vec<Vertex> = Vec::new();
            for &(code, v) in &e.groups {
                let v: f64 = v.parse().unwrap_or(f64::NAN);
                match code {
                    10 => verts.push(Vertex::new(mx(m, v), f64::NAN, 0.0)),
                    20 => {
                        if let Some(last) = verts.last_mut() {
                            last.y = v;
                        }
                    }
                    42 => {
                        if let Some(last) = verts.last_mut() {
                            last.b = if m { -v } else { v };
                        }
                    }
                    _ => {}
                }
            }
            f.chain(verts, e.flags() & 1 != 0);
        }
        "VERTEX" => {
            // Part of a POLYLINE; spline frame points (flag 16) are not on the curve.
            if let (Some(list), Some(x), Some(y)) = (polyline, e.f(10), e.f(20))
                && e.flags() & 16 == 0
            {
                let b = e.f(42).unwrap_or(0.0);
                list.push(Vertex::new(mx(m, x), y, if m { -b } else { b }));
            }
        }
        "SPLINE" => {
            let degree = e.f(71).unwrap_or(3.0) as usize;
            let knots = e.all(40);
            let weights = e.all(41);
            let (cx, cy) = (e.all(10), e.all(20));
            let ctrl: Vec<(f64, f64)> = cx.iter().zip(&cy).map(|(&x, &y)| (mx(m, x), y)).collect();
            let closed = e.flags() & 1 != 0;
            if ctrl.len() > degree && knots.len() == ctrl.len() + degree + 1 {
                f.points(nurbs(degree, &knots, &weights, &ctrl, f.chord), closed);
            } else {
                // Fit points only: joined by lines.
                let (fx, fy) = (e.all(11), e.all(21));
                let fit: Vec<(f64, f64)> =
                    fx.iter().zip(&fy).map(|(&x, &y)| (mx(m, x), y)).collect();
                if fit.len() >= 2 {
                    f.points(fit, closed);
                } else {
                    *f.skipped
                        .entry("SPLINE (unvollständig)".into())
                        .or_default() += 1;
                }
            }
        }
        "ELLIPSE" => {
            let (Some(x), Some(y), Some(ax), Some(ay), Some(ratio)) =
                (e.f(10), e.f(20), e.f(11), e.f(21), e.f(40))
            else {
                return;
            };
            let (s, t) = (e.f(41).unwrap_or(0.0), e.f(42).unwrap_or(2.0 * PI));
            let mut sweep = (t - s).rem_euclid(2.0 * PI);
            let full = sweep < 1e-9 || (sweep - 2.0 * PI).abs() < 1e-9;
            if full {
                sweep = 2.0 * PI;
            }
            let major = ax.hypot(ay).max(1e-6);
            // With equal parameter steps du the chord error is at most major · du² / 8.
            let step = (8.0 * f.chord / major).sqrt();
            let n = ((sweep / step).ceil() as usize).clamp(8, 4000);
            let pts: Vec<(f64, f64)> = (0..=n)
                .take(if full { n } else { n + 1 })
                .map(|k| {
                    let u = s + sweep * k as f64 / n as f64;
                    let px = x + ax * u.cos() - ay * ratio * u.sin();
                    let py = y + ay * u.cos() + ax * ratio * u.sin();
                    (mx(m, px), py)
                })
                .collect();
            f.points(pts, full);
        }
        other => {
            *f.skipped.entry(other.to_string()).or_default() += 1;
        }
    }
}

/// Points along a NURBS curve, dense enough for plasma (CHORD tolerance on typical sizes).
pub(crate) fn nurbs(
    p: usize,
    knots: &[f64],
    weights: &[f64],
    ctrl: &[(f64, f64)],
    chord: f64,
) -> Vec<(f64, f64)> {
    let w = |i: usize| weights.get(i).copied().filter(|w| *w > 0.0).unwrap_or(1.0);
    let (u0, u1) = (knots[p], knots[ctrl.len()]);
    // Control polygon length decides the sample count: steps of 25 × the chord tolerance.
    let poly: f64 = ctrl
        .windows(2)
        .map(|s| (s[1].0 - s[0].0).hypot(s[1].1 - s[0].1))
        .sum();
    // A curve hardly longer than the tolerance needs no more than its shape.
    let least = if poly < 5.0 * chord { 4 } else { 16 };
    let n = ((poly / (25.0 * chord)).ceil() as usize).clamp(least, 4000);
    (0..=n)
        .map(|k| {
            let u = u0 + (u1 - u0) * k as f64 / n as f64;
            let [x, y] = nurbs_at(p, knots, w, |i| [ctrl[i].0, ctrl[i].1], ctrl.len(), u);
            (x, y)
        })
        .collect()
}

/// The point at `u` of a spline of degree `p` with `n` control points.
pub(crate) fn nurbs_at<const D: usize>(
    p: usize,
    knots: &[f64],
    w: impl Fn(usize) -> f64,
    ctrl: impl Fn(usize) -> [f64; D],
    n: usize,
    u: f64,
) -> [f64; D] {
    let mut span = p;
    while span < n - 1 && u >= knots[span + 1] {
        span += 1;
    }
    // de Boor in homogeneous coordinates.
    let mut d: Vec<([f64; D], f64)> = (0..=p)
        .map(|j| {
            let i = span + j - p;
            (ctrl(i).map(|c| c * w(i)), w(i))
        })
        .collect();
    for r in 1..=p {
        for j in (r..=p).rev() {
            let i = span + j - p;
            let den = knots[i + p + 1 - r] - knots[i];
            let a = if den == 0.0 {
                0.0
            } else {
                (u - knots[i]) / den
            };
            let (from, to) = (d[j - 1], d[j]);
            d[j] = (
                std::array::from_fn(|k| (1.0 - a) * from.0[k] + a * to.0[k]),
                (1.0 - a) * from.1 + a * to.1,
            );
        }
    }
    d[p].0.map(|c| c / d[p].1)
}

/// The same way from the other end.
pub(crate) fn turned(piece: &[Seg]) -> Vec<Seg> {
    piece
        .iter()
        .rev()
        .map(|s| Seg {
            a: s.z,
            z: s.a,
            b: -s.b,
        })
        .collect()
}

/// Numbers that are none to be sorted by: there are no contours without an area.
#[derive(PartialEq)]
struct Ordered(f64);
impl Eq for Ordered {}
impl Ord for Ordered {
    fn cmp(&self, o: &Self) -> std::cmp::Ordering {
        self.0.total_cmp(&o.0)
    }
}
impl PartialOrd for Ordered {
    fn partial_cmp(&self, o: &Self) -> Option<std::cmp::Ordering> {
        Some(self.cmp(o))
    }
}

/// Pieces still to be joined, found by where they end.
struct Loose {
    tol: f64,
    /// With the number under which `ends` has them.
    pieces: Vec<(usize, Vec<Seg>)>,
    /// Where each is in `pieces`, once taken nowhere.
    place: Vec<Option<usize>>,
    ends: HashMap<(i64, i64), Vec<(usize, bool)>>,
}

impl Loose {
    fn of(pieces: Vec<Vec<Seg>>, tol: f64) -> Loose {
        let mut l = Loose {
            tol,
            place: (0..pieces.len()).map(Some).collect(),
            pieces: pieces.into_iter().enumerate().collect(),
            ends: HashMap::new(),
        };
        for (id, p) in &l.pieces {
            for (at, last) in [(p[0].a, false), (p[p.len() - 1].z, true)] {
                l.ends.entry(l.cell(at)).or_default().push((*id, last));
            }
        }
        l
    }
    fn cell(&self, p: (f64, f64)) -> (i64, i64) {
        let size = self.tol.max(1e-6);
        ((p.0 / size).floor() as i64, (p.1 / size).floor() as i64)
    }
    fn pop(&mut self) -> Option<Vec<Seg>> {
        let last = self.pieces.len().checked_sub(1)?;
        Some(self.take(last))
    }
    fn take(&mut self, k: usize) -> Vec<Seg> {
        let (id, p) = self.pieces.swap_remove(k);
        self.place[id] = None;
        if let Some((moved, _)) = self.pieces.get(k) {
            self.place[*moved] = Some(k);
        }
        p
    }
    /// The nearest end within the tolerance: how far, of which piece, and whether its last one.
    fn nearest(&self, p: (f64, f64)) -> Option<(f64, usize, bool)> {
        let (x, y) = self.cell(p);
        (-1..=1)
            .flat_map(|i| (-1..=1).map(move |j| (x + i, y + j)))
            .filter_map(|c| self.ends.get(&c))
            .flatten()
            .filter_map(|&(id, last)| {
                let k = self.place[id]?;
                let piece = &self.pieces[k].1;
                let at = if last {
                    piece[piece.len() - 1].z
                } else {
                    piece[0].a
                };
                Some((apart(at, p), k, last))
            })
            .filter(|n| n.0 <= self.tol)
            .min_by(|a, b| a.0.total_cmp(&b.0).then((a.1, a.2).cmp(&(b.1, b.2))))
    }
}

/// Joins pieces (a line, an arc, a whole curve) into closed contours; returns them and the chains
/// that stay open. The nearest end within `tol` is the neighbour: a drawing can hold curves
/// shorter than `tol`, and any other end within reach may be the far end of such a curve.
pub(crate) fn join(pieces: Vec<Vec<Seg>>, tol: f64) -> (Vec<Contour>, Vec<Vec<Seg>>) {
    let mut pieces = Loose::of(pieces, tol);
    let mut closed = Vec::new();
    let mut open = Vec::new();
    while let Some(mut chain) = pieces.pop() {
        let mut length: f64 = chain.iter().map(Seg::length).sum();
        let mut other_end_done = false;
        loop {
            let (start, end) = (chain[0].a, chain[chain.len() - 1].z);
            let next = pieces.nearest(end);
            // Its own start, unless the chain is itself no longer than the gap.
            let own = apart(start, end);
            if own <= tol && length > 4.0 * own && next.is_none_or(|n| own <= n.0) {
                closed.push(Contour {
                    verts: chain
                        .iter()
                        .map(|s| Vertex::new(s.a.0, s.a.1, s.b))
                        .collect(),
                });
                break;
            }
            if let Some((_, k, from_its_end)) = next {
                let p = pieces.take(k);
                length += p.iter().map(Seg::length).sum::<f64>();
                chain.extend(if from_its_end { turned(&p) } else { p });
            } else if !other_end_done {
                chain = turned(&chain);
                other_end_done = true;
            } else {
                // A speck shorter than the tolerance is nothing to cut and nothing to report.
                if length > tol {
                    open.push(chain);
                }
                break;
            }
        }
    }
    (closed, open)
}

/// Reads a DXF drawing in the unit it states, else in mm.
pub fn import(text: &str) -> Result<Import, String> {
    import_in(text, false, &Choice::default()).map(|d| d.import)
}

/// Reads a DXF drawing in the unit it states; without one its numbers are inches (`inch`) or mm.
/// `choice`: what to repair of the open ends found in it.
pub fn import_in(text: &str, inch: bool, choice: &Choice) -> Result<DxfImport, String> {
    let p = pairs(text)?;
    let (unit, ents) = sections(&p);
    if ents.is_empty() {
        return Err(pick(
            "Die Zeichnung enthält keine Elemente (Abschnitt ENTITIES fehlt oder ist leer)",
            "The drawing has no elements (section ENTITIES is missing or empty)",
        )
        .into());
    }
    let mut warnings = Vec::new();
    let inches = (25.4, pick("Zoll", "inch"));
    let stated = match unit {
        Some(1) => Some(inches),
        Some(2) => Some((304.8, pick("Fuß", "feet"))),
        Some(5) => Some((10.0, "cm")),
        Some(6) => Some((1000.0, "m")),
        Some(4) => Some((1.0, "mm")),
        _ => None,
    };
    let (scale, unit) = stated.unwrap_or(if inch { inches } else { (1.0, "mm") });

    let mut f = Found {
        chord: CHORD / scale,
        ..Found::default()
    };
    let mut poly: Option<(Vec<Vertex>, bool)> = None;
    for e in &ents {
        match e.kind {
            "POLYLINE" => poly = Some((Vec::new(), e.flags() & 1 != 0)),
            "VERTEX" => read_entity(e, poly.as_mut().map(|p| &mut p.0), &mut f),
            "SEQEND" => {
                if let Some((verts, closed)) = poly.take() {
                    f.chain(verts, closed);
                }
            }
            _ => read_entity(e, None, &mut f),
        }
    }

    let scale_c = |c: Contour| Contour {
        verts: c
            .verts
            .into_iter()
            .map(|v| Vertex::new(v.x * scale, v.y * scale, v.b))
            .collect(),
    };
    let scale_s = |s: &Seg| Seg {
        a: (s.a.0 * scale, s.a.1 * scale),
        z: (s.z.0 * scale, s.z.1 * scale),
        b: s.b,
    };
    let pieces: Vec<Vec<Seg>> = f
        .pieces
        .iter()
        .map(|p| p.iter().map(scale_s).collect())
        .collect();
    let mut contours: Vec<Contour> = f.closed.into_iter().map(scale_c).collect();
    let mut rest = Rest::default();
    let open = close_up(pieces, &mut contours, &mut rest.notes);
    let rings = mend(open, choice, &mut contours, &mut rest);
    if !f.skipped.is_empty() {
        let list: Vec<String> = f
            .skipped
            .iter()
            .map(|(k, n)| format!("{n} × {}", plain_kind(k)))
            .collect();
        warnings.push(format!(
            "{}: {}",
            pick("Nicht geschnitten", "Not cut"),
            list.join(", ")
        ));
    }
    // With open lines there is something to show, and maybe to repair.
    if contours.is_empty() && rest.spots.is_empty() {
        return Err(pick(
            "Keine geschlossene Kontur gefunden. Kerf schneidet nur geschlossene Formen.",
            "No closed contour found. Kerf cuts closed shapes only.",
        )
        .into());
    }

    Ok(DxfImport {
        import: Import {
            parts: parts_of(contours, &rings, &mut rest),
            warnings,
            unit: unit.into(),
        },
        rest,
        unit_stated: stated.is_some(),
    })
}

/// Outlines and their holes by nesting depth: even depth = part, odd = hole of its parent.
pub(crate) fn sort_into_parts(contours: Vec<Contour>) -> Vec<ImportedPart> {
    parts_of(contours, &[], &mut Rest::default())
}

/// As `sort_into_parts`, with the outlines that are still open in their places: a hole that is
/// missing is counted at its part, and what lies in an open outline is no part of its own.
pub(crate) fn parts_of(
    contours: Vec<Contour>,
    rings: &[Ring],
    rest: &mut Rest,
) -> Vec<ImportedPart> {
    let ghosts: Vec<&Ring> = rings.iter().filter(|r| !r.repaired).collect();
    // What each ring is: a part or a hole.
    for r in rings {
        let (area, v) = (r.contour.area().abs(), r.contour.verts[0]);
        let depth = (contours.iter())
            .chain(ghosts.iter().map(|g| &g.contour))
            .filter(|c| c.area().abs() > area * 1.000_001 && c.contains(v.x, v.y))
            .count();
        let closes = if depth.is_multiple_of(2) {
            Closes::Part
        } else {
            Closes::Hole
        };
        for s in &r.spots {
            rest.spots[*s].closes = Some(closes);
        }
    }
    let is_part = |r: &Ring| rest.spots[r.spots[0]].closes == Some(Closes::Part);
    // An outline the operator leaves open is none.
    let mut all: Vec<(Contour, bool)> = (ghosts.iter())
        .filter(|r| !(r.left && is_part(r)))
        .map(|r| (r.contour.clone(), true))
        .collect();
    all.extend(contours.into_iter().map(|c| (c, false)));
    all.sort_by_cached_key(|a| std::cmp::Reverse(Ordered(a.0.area().abs())));
    let inside: Vec<Inside> = all.iter().map(|c| Inside::of(&c.0)).collect();
    // Parent: the smallest larger contour containing this one's first vertex.
    let parent: Vec<Option<usize>> = (0..all.len())
        .map(|i| {
            let v = all[i].0.verts[0];
            (0..i).rev().find(|&j| inside[j].holds((v.x, v.y)))
        })
        .collect();
    let depth = |mut i: usize| {
        let mut d = 0;
        while let Some(p) = parent[i] {
            d += 1;
            i = p;
        }
        d
    };
    let mut parts = Vec::new();
    let mut within: Vec<Vec<usize>> = vec![vec![]; all.len()];
    for (j, p) in parent.iter().enumerate() {
        if let Some(p) = p {
            within[*p].push(j);
        }
    }
    for (i, within) in within.into_iter().enumerate() {
        if depth(i) % 2 != 0 {
            continue;
        }
        let (open, holes): (Vec<usize>, Vec<usize>) = within.into_iter().partition(|&j| all[j].1);
        let holes = holes.iter().map(|&j| &all[j].0);
        if all[i].1 {
            rest.missing_parts += 1;
            rest.stranded.extend(holes.cloned());
            continue;
        }
        let b = all[i].0.bbox();
        let shape = Shape {
            outer: all[i].0.with_ccw(true).transformed(0.0, -b.min_x, -b.min_y),
            holes: holes
                .map(|h| h.with_ccw(true).transformed(0.0, -b.min_x, -b.min_y))
                .collect(),
        };
        parts.push(ImportedPart {
            shape,
            x: b.min_x,
            y: b.min_y,
            missing: open.len(),
        });
    }
    in_rows(&mut parts);
    parts
}

/// Reading order: bottom row first, each from the left. A part belongs to a row when its middle
/// lies beside the lowest part of it, so parts of different height stay in one row.
fn in_rows(parts: &mut [ImportedPart]) {
    parts.sort_by(|a, b| a.y.total_cmp(&b.y).then(a.x.total_cmp(&b.x)));
    let mut from = 0;
    while from < parts.len() {
        let top = parts[from].y + parts[from].shape.outer.bbox().height();
        let middle = |p: &ImportedPart| p.y + p.shape.outer.bbox().height() / 2.0;
        // The parts of the row to the front, the others behind keep their order.
        parts[from..].sort_by_key(|p| middle(p) > top);
        let n = parts[from..]
            .iter()
            .take_while(|p| middle(p) <= top)
            .count();
        // (at least the lowest part itself)
        let to = from + n.max(1);
        parts[from..to].sort_by(|a, b| a.x.total_cmp(&b.x));
        from = to;
    }
}

/// The drawing element in the user's words instead of the DXF name.
fn plain_kind(k: &str) -> &str {
    match k {
        "TEXT" | "MTEXT" | "ATTRIB" | "ATTDEF" => "Text",
        "DIMENSION" | "LEADER" | "MLEADER" => pick("Bemaßung", "dimension"),
        "HATCH" | "SOLID" => pick("Schraffur", "hatch"),
        "INSERT" => "Block",
        "POINT" => pick("Punkt", "point"),
        "IMAGE" => pick("Bild", "image"),
        "3DFACE" | "3DSOLID" | "MESH" | "BODY" | "REGION" => pick("3D-Element", "3D element"),
        "SPLINE (unvollständig)" => pick("unvollständige Kurve", "incomplete curve"),
        other => other,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dxf(header: &str, entities: &str) -> String {
        format!(
            "0\nSECTION\n2\nHEADER\n{header}0\nENDSEC\n0\nSECTION\n2\nENTITIES\n{entities}0\nENDSEC\n0\nEOF\n"
        )
    }

    fn line(x1: f64, y1: f64, x2: f64, y2: f64) -> String {
        format!("0\nLINE\n8\n0\n10\n{x1}\n20\n{y1}\n11\n{x2}\n21\n{y2}\n")
    }

    fn read(text: &str) -> DxfImport {
        import_in(text, false, &Choice::default()).unwrap()
    }

    const MM: &str = "9\n$INSUNITS\n70\n4\n";

    #[test]
    fn lines_and_a_circle_make_a_plate_with_a_hole() {
        // Lines in mixed directions, as CAD programs write them.
        let e = [
            line(0.0, 0.0, 100.0, 0.0),
            line(100.0, 50.0, 100.0, 0.0),
            line(100.0, 50.0, 0.0, 50.0),
            line(0.0, 0.0, 0.0, 50.0),
        ]
        .concat()
            + "0\nCIRCLE\n8\n0\n10\n50\n20\n25\n40\n10\n0\nTEXT\n8\n0\n1\nHallo\n";
        let r = import(&dxf(MM, &e)).unwrap();
        assert_eq!(r.parts.len(), 1);
        let p = &r.parts[0];
        assert!((p.shape.outer.area() - 5000.0).abs() < 1e-9);
        assert_eq!(p.shape.holes.len(), 1);
        assert_eq!(r.warnings, vec!["Nicht geschnitten: 1 × Text".to_string()]);
    }

    #[test]
    fn polyline_bulges_arcs_and_inches() {
        // Slot 2" × 1" as LWPOLYLINE with two half circles, in inches.
        let lw = "0\nLWPOLYLINE\n8\n0\n90\n4\n70\n1\n10\n0.5\n20\n0\n10\n1.5\n20\n0\n42\n1\n10\n1.5\n20\n1\n10\n0.5\n20\n1\n42\n1\n";
        let r = import(&dxf("9\n$INSUNITS\n70\n1\n", lw)).unwrap();
        let a = r.parts[0].shape.outer.area();
        let expect = (25.4 * 25.4) * (1.0 + PI * 0.25);
        assert!((a - expect).abs() < 1e-6, "{a} {expect}");
        assert_eq!(r.unit, "Zoll");
        // A unit the file states holds, whatever the operator chose for the drawing before.
        let same = import_in(&dxf(MM, lw), true, &Choice::default()).unwrap();
        assert!(same.unit_stated);
        assert_eq!(same.import.unit, "mm");
        // Without one: mm, or inches on request.
        for (header, inch, want) in [
            ("", false, 1.0),
            ("", true, 25.4),
            ("9\n$INSUNITS\n70\n0\n", true, 25.4),
        ] {
            let r = import_in(&dxf(header, lw), inch, &Choice::default()).unwrap();
            assert!(!r.unit_stated && r.import.warnings.is_empty(), "{r:?}");
            let a = r.import.parts[0].shape.outer.area();
            assert!((a - want * want * (1.0 + PI * 0.25)).abs() < 1e-6, "{a}");
            assert_eq!(r.import.unit, if inch { "Zoll" } else { "mm" });
        }

        // A D-shape from a line and an ARC (90° → 270°, counter-clockwise on the left).
        let e =
            line(0.0, -10.0, 0.0, 10.0) + "0\nARC\n8\n0\n10\n0\n20\n0\n40\n10\n50\n90\n51\n270\n";
        let r = import(&dxf(MM, &e)).unwrap();
        let a = r.parts[0].shape.outer.area();
        assert!((a - PI * 50.0).abs() < 1e-6, "{a}");
    }

    #[test]
    fn islands_become_parts_and_gaps_are_reported() {
        // Ring with a disc in its hole: two parts. Plus an open line.
        let e = "0\nCIRCLE\n10\n0\n20\n0\n40\n50\n0\nCIRCLE\n10\n0\n20\n0\n40\n30\n0\nCIRCLE\n10\n0\n20\n0\n40\n20\n".to_string()
            + &line(200.0, 0.0, 300.0, 0.0);
        let d = read(&dxf(MM, &e));
        let r = d.import;
        assert_eq!(r.parts.len(), 2);
        assert_eq!(
            r.parts.iter().map(|p| p.shape.holes.len()).sum::<usize>(),
            1
        );
        assert_eq!((d.rest.spots.len(), d.rest.lines.len()), (1, 1));

        // A square with a 0,05 mm gap closes on the second try.
        let e = [
            line(0.0, 0.0, 10.0, 0.0),
            line(10.0, 0.0, 10.0, 10.0),
            line(10.0, 10.0, 0.0, 10.0),
            line(0.0, 10.0, 0.0, 0.05),
        ]
        .concat();
        let d = read(&dxf(MM, &e));
        assert_eq!(d.import.parts.len(), 1);
        assert!(d.rest.notes[0].contains("Lücken"));
    }

    #[test]
    fn splines_and_ellipses_follow_the_curve() {
        // Quadratic B-spline (clamped) from (0,0) over (10,10) to (20,0), closed by a line.
        let sp = "0\nSPLINE\n8\n0\n70\n8\n71\n2\n72\n6\n73\n3\n40\n0\n40\n0\n40\n0\n40\n1\n40\n1\n40\n1\n10\n0\n20\n0\n10\n10\n20\n10\n10\n20\n20\n0\n";
        let r = import(&dxf(MM, &(sp.to_string() + &line(20.0, 0.0, 0.0, 0.0)))).unwrap();
        // Area under a quadratic Bézier with control height 10 over 20: 2/3 · 20 · 5.
        let a = r.parts[0].shape.outer.area().abs();
        assert!((a - 200.0 / 3.0).abs() < 0.5, "{a}");

        let el = "0\nELLIPSE\n8\n0\n10\n0\n20\n0\n11\n40\n21\n0\n40\n0.5\n41\n0\n42\n6.283185307179586\n";
        let r = import(&dxf(MM, el)).unwrap();
        let a = r.parts[0].shape.outer.area().abs();
        assert!((a - PI * 40.0 * 20.0).abs() / a < 0.002, "{a}");
    }

    /// Every order the elements can stand in the file.
    fn orders(items: &[String]) -> Vec<String> {
        if items.len() < 2 {
            return vec![items.concat()];
        }
        (0..items.len())
            .flat_map(|k| {
                let mut rest = items.to_vec();
                let first = rest.remove(k);
                orders(&rest).into_iter().map(move |r| first.clone() + &r)
            })
            .collect()
    }

    #[test]
    fn curves_shorter_than_the_tolerance_are_no_gap() {
        // Letters from Onshape hold curves of 0.027 mm. Every end meets the next one exactly.
        let curve = |a: (f64, f64), m: (f64, f64), z: (f64, f64)| {
            format!(
                "0\nSPLINE\n70\n8\n71\n2\n72\n6\n73\n3\n40\n0\n40\n0\n40\n0\n40\n1\n40\n1\n40\n1\n\
                 10\n{}\n20\n{}\n10\n{}\n20\n{}\n10\n{}\n20\n{}\n",
                a.0, a.1, m.0, m.1, z.0, z.1
            )
        };
        let ents = [
            line(0.0, 0.0, 2.0, 0.0),
            line(2.0, 0.0, 2.0, 1.0),
            curve((2.0, 1.0), (2.0, 1.014), (1.99, 1.023)),
            curve((1.985, 1.026), (1.988, 1.026), (1.99, 1.023)),
            line(0.0, 1.0, 1.985, 1.026),
            line(0.0, 1.0, 0.0, 0.0),
        ];
        for order in orders(&ents) {
            let d = read(&dxf(MM, &order));
            assert!(d.rest.notes.is_empty() && d.rest.spots.is_empty());
            let d = d.import;
            assert_eq!(d.parts.len(), 1);
            let area = d.parts[0].shape.outer.area().abs();
            assert!((area - 2.026).abs() < 0.01, "{area}");
        }
    }

    #[test]
    fn an_open_run_counts_once() {
        let ents = [
            line(0.0, 0.0, 10.0, 0.0),
            line(10.0, 0.0, 20.0, 0.0),
            line(20.0, 0.0, 20.0, 10.0),
            line(30.0, 10.0, 20.0, 10.0),
        ];
        for order in orders(&ents) {
            let circle = "0\nCIRCLE\n10\n50\n20\n50\n40\n5\n";
            let d = read(&dxf(MM, &(order + circle)));
            assert_eq!((d.import.parts.len(), d.rest.spots.len()), (1, 1));
        }
    }

    #[test]
    fn refuses_what_it_cannot_read() {
        assert!(import("").is_err());
        assert!(import("hello\nworld\n").is_err());
        assert!(import(&dxf(MM, "0\nTEXT\n8\n0\n1\nHallo\n")).is_err());
        // An open line alone is no part, but there is something to show.
        let d = read(&dxf(MM, &line(0.0, 0.0, 1.0, 1.0)));
        assert_eq!((d.import.parts.len(), d.rest.spots.len()), (0, 1));
    }
}
