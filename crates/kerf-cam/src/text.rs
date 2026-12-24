//! Text from a TrueType or OpenType font: letters as single parts, or a sign plate with the
//! letters cut out. On a sign, the inner forms of letters (the middle of an O or A) would drop
//! out, so the letter is split by bridges ("Stege") that hold them, as on a stencil.

use crate::Shape;
use crate::dxf::{Import, ImportedPart, sort_into_parts};
use crate::geom::{Contour, Vertex};
use crate::templates::Template;
use cavalier_contours::polyline::{BooleanOp, PlineSource};
use kerf_i18n::pick;
use serde::Deserialize;
use ttf_parser::{Face, OutlineBuilder};

/// Curves become lines at most this far off (mm).
const TOLERANCE: f64 = 0.02;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TextMode {
    /// Every letter is a part; inner forms are holes.
    Letters,
    /// A plate with the text cut out, inner forms held by bridges.
    Plate,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TextOptions {
    pub text: String,
    /// Height of the capital letters (mm).
    pub height: f64,
    /// Extra space between letters (mm).
    pub spacing: f64,
    pub mode: TextMode,
    /// Plate: material around the text (mm).
    pub margin: f64,
    /// Plate: corner radius (mm).
    pub radius: f64,
    /// Plate: width of the bridges (mm).
    pub bridge: f64,
}

impl Default for TextOptions {
    fn default() -> Self {
        Self {
            text: String::new(),
            height: 50.0,
            spacing: 0.0,
            mode: TextMode::Letters,
            margin: 20.0,
            radius: 5.0,
            bridge: 4.0,
        }
    }
}

/// The family name stored in the font, if it can be read.
pub fn font_name(data: &[u8]) -> Option<String> {
    let face = Face::parse(data, 0).ok()?;
    let mut best = None;
    for n in face.names() {
        // 4 = full name with the style, 16 = typographic family, 1 = family.
        if !matches!(n.name_id, 4 | 1 | 16) || !n.is_unicode() {
            continue;
        }
        let Some(s) = n.to_string() else { continue };
        if n.name_id == 4 {
            return Some(s);
        }
        best.get_or_insert(s);
    }
    best
}

/// Collects a glyph's outline as polygons (font units, Y up), curves split into lines.
struct Outline {
    tol: f64,
    dx: f64,
    dy: f64,
    k: f64,
    loops: Vec<Vec<(f64, f64)>>,
    cur: Vec<(f64, f64)>,
}

impl Outline {
    fn at(&self, x: f32, y: f32) -> (f64, f64) {
        (
            self.dx + f64::from(x) * self.k,
            self.dy + f64::from(y) * self.k,
        )
    }
    fn last(&self) -> (f64, f64) {
        *self.cur.last().unwrap_or(&(self.dx, self.dy))
    }
}

impl OutlineBuilder for Outline {
    fn move_to(&mut self, x: f32, y: f32) {
        self.close();
        let p = self.at(x, y);
        self.cur.push(p);
    }
    fn line_to(&mut self, x: f32, y: f32) {
        let p = self.at(x, y);
        self.cur.push(p);
    }
    fn quad_to(&mut self, x1: f32, y1: f32, x: f32, y: f32) {
        let (p0, p1, p2) = (self.last(), self.at(x1, y1), self.at(x, y));
        let d = (p0.0 - 2.0 * p1.0 + p2.0).hypot(p0.1 - 2.0 * p1.1 + p2.1);
        let n = ((d / (4.0 * self.tol)).sqrt().ceil() as usize).clamp(1, 64);
        for i in 1..=n {
            let t = i as f64 / n as f64;
            let u = 1.0 - t;
            self.cur.push((
                u * u * p0.0 + 2.0 * u * t * p1.0 + t * t * p2.0,
                u * u * p0.1 + 2.0 * u * t * p1.1 + t * t * p2.1,
            ));
        }
    }
    fn curve_to(&mut self, x1: f32, y1: f32, x2: f32, y2: f32, x: f32, y: f32) {
        let (p0, p1, p2, p3) = (self.last(), self.at(x1, y1), self.at(x2, y2), self.at(x, y));
        let d = (p0.0 - 2.0 * p1.0 + p2.0)
            .hypot(p0.1 - 2.0 * p1.1 + p2.1)
            .max((p1.0 - 2.0 * p2.0 + p3.0).hypot(p1.1 - 2.0 * p2.1 + p3.1));
        let n = ((0.75 * d / self.tol).sqrt().ceil() as usize).clamp(1, 64);
        for i in 1..=n {
            let t = i as f64 / n as f64;
            let u = 1.0 - t;
            let (a, b, c, e) = (u * u * u, 3.0 * u * u * t, 3.0 * u * t * t, t * t * t);
            self.cur.push((
                a * p0.0 + b * p1.0 + c * p2.0 + e * p3.0,
                a * p0.1 + b * p1.1 + c * p2.1 + e * p3.1,
            ));
        }
    }
    fn close(&mut self) {
        let mut pts = std::mem::take(&mut self.cur);
        pts.dedup_by(|a, b| (a.0 - b.0).hypot(a.1 - b.1) < 1e-6);
        if pts.len() > 1 {
            let (f, l) = (pts[0], pts[pts.len() - 1]);
            if (f.0 - l.0).hypot(f.1 - l.1) < 1e-6 {
                pts.pop();
            }
        }
        if pts.len() >= 3 {
            self.loops.push(pts);
        }
    }
}

/// Drops points that lie on the line between their neighbours.
fn simplify(pts: Vec<(f64, f64)>) -> Contour {
    let n = pts.len();
    let mut verts = Vec::with_capacity(n);
    for i in 0..n {
        let (a, p, c) = (pts[(i + n - 1) % n], pts[i], pts[(i + 1) % n]);
        let cross = (p.0 - a.0) * (c.1 - a.1) - (p.1 - a.1) * (c.0 - a.0);
        let len = (c.0 - a.0).hypot(c.1 - a.1);
        if len == 0.0 || cross.abs() / len > 1e-4 {
            verts.push(Vertex::new(p.0, p.1, 0.0));
        }
    }
    Contour { verts }
}

/// Text as parts (letters) or as one plate. Positions in mm, the text's lower left near (0, 0).
pub fn text(font: &[u8], o: &TextOptions) -> Result<Import, String> {
    let face = Face::parse(font, 0).map_err(|_| {
        pick(
            "Die Schriftdatei lässt sich nicht lesen",
            "The font file cannot be read",
        )
        .to_string()
    })?;
    if o.text.trim().is_empty() {
        return Err(pick("Bitte einen Text eingeben", "Please enter a text").into());
    }
    if !o.height.is_finite() || o.height <= 0.0 {
        return Err(pick(
            "Schrifthöhe muss größer als 0 sein",
            "Text height must be greater than 0",
        )
        .into());
    }
    let cap = face
        .capital_height()
        .filter(|&h| h > 0)
        .map(f64::from)
        .unwrap_or_else(|| f64::from(face.ascender()) * 0.7);
    let k = o.height / cap;
    let line =
        (f64::from(face.ascender()) - f64::from(face.descender()) + f64::from(face.line_gap())) * k;

    let mut warnings = Vec::new();
    let mut missing = String::new();
    // Glyph outlines per line, then the lines centred under each other.
    let mut lines: Vec<(f64, Vec<Vec<Contour>>)> = Vec::new();
    for (row, text) in o.text.lines().enumerate() {
        let mut x = 0.0;
        let mut glyphs = Vec::new();
        for ch in text.chars() {
            let Some(id) = face.glyph_index(ch) else {
                if !ch.is_whitespace() && !missing.contains(ch) {
                    missing.push(ch);
                }
                x += o.height * 0.5 + o.spacing;
                continue;
            };
            let mut b = Outline {
                tol: TOLERANCE,
                dx: x,
                dy: -(row as f64) * line,
                k,
                loops: Vec::new(),
                cur: Vec::new(),
            };
            face.outline_glyph(id, &mut b);
            b.close();
            let loops: Vec<Contour> = b
                .loops
                .into_iter()
                .map(simplify)
                .filter(|c| c.verts.len() >= 3 && c.area().abs() > 1e-6)
                .collect();
            if !loops.is_empty() {
                glyphs.push(loops);
            }
            x += f64::from(face.glyph_hor_advance(id).unwrap_or(0)) * k + o.spacing;
        }
        lines.push((x - o.spacing, glyphs));
    }
    if !missing.is_empty() {
        warnings.push(pick(
            format!("Diese Zeichen fehlen in der Schrift: {missing}"),
            format!("These characters are missing in the font: {missing}"),
        ));
    }
    let widest = lines.iter().map(|l| l.0).fold(0.0, f64::max);
    let glyphs: Vec<Vec<Contour>> = lines
        .into_iter()
        .flat_map(|(w, g)| {
            let dx = (widest - w) / 2.0;
            g.into_iter().map(move |cs| {
                cs.into_iter()
                    .map(|c| c.transformed(0.0, dx, 0.0))
                    .collect::<Vec<_>>()
            })
        })
        .collect();
    if glyphs.is_empty() {
        return Err(pick(
            "Die Schrift hat für diesen Text keine Umrisse",
            "The font has no outlines for this text",
        )
        .into());
    }

    // Each letter on its own: its outer forms with their inner forms as holes.
    let letters = merge_overlapping(glyphs.into_iter().flat_map(sort_into_parts).collect());
    let parts = match o.mode {
        TextMode::Letters => letters,
        TextMode::Plate => vec![plate(&letters, o, &mut warnings)?],
    };
    Ok(Import {
        parts,
        warnings,
        unit: "mm".into(),
    })
}

/// Parts whose outlines overlap become one: variable fonts draw a letter from strokes on top of
/// each other, and negative spacing pushes letters into each other.
fn merge_overlapping(mut parts: Vec<ImportedPart>) -> Vec<ImportedPart> {
    let abs = |p: &ImportedPart, c: &Contour| c.transformed(0.0, p.x, p.y);
    let mut i = 0;
    while i < parts.len() {
        let mut merged = false;
        for j in i + 1..parts.len() {
            let (a, b) = (&parts[i], &parts[j]);
            let oa = abs(a, &a.shape.outer).with_ccw(true);
            let ob = abs(b, &b.shape.outer).with_ccw(true);
            let (ba, bb) = (oa.bbox(), ob.bbox());
            if ba.max_x < bb.min_x
                || bb.max_x < ba.min_x
                || ba.max_y < bb.min_y
                || bb.max_y < ba.min_y
            {
                continue;
            }
            let u = oa.to_pline().boolean(&ob.to_pline(), BooleanOp::Or);
            // Two results: they do not touch.
            if u.pos_plines.len() != 1 {
                continue;
            }
            // The union's outline, the openings the overlap closes (the counter of an A made of
            // strokes), and the holes both had.
            let mut cs = vec![Contour::from_pline(&u.pos_plines[0].pline)];
            cs.extend(u.neg_plines.iter().map(|q| Contour::from_pline(&q.pline)));
            cs.extend(a.shape.holes.iter().map(|h| abs(a, h)));
            cs.extend(b.shape.holes.iter().map(|h| abs(b, h)));
            let mut one = sort_into_parts(cs);
            if one.len() != 1 {
                continue;
            }
            parts[i] = one.remove(0);
            parts.remove(j);
            merged = true;
            break;
        }
        // After a merge the grown part is checked against the rest again.
        if !merged {
            i += 1;
        }
    }
    parts
}

/// The sign: a plate around the letters, every letter a hole, split by bridges where it has
/// inner forms.
fn plate(
    letters: &[ImportedPart],
    o: &TextOptions,
    warnings: &mut Vec<String>,
) -> Result<ImportedPart, String> {
    if o.bridge.is_nan() || o.bridge <= 0.0 {
        return Err(pick(
            "Stegbreite muss größer als 0 sein",
            "Bridge width must be greater than 0",
        )
        .into());
    }
    let mut holes = Vec::new();
    let (mut x0, mut y0, mut x1, mut y1) = (
        f64::INFINITY,
        f64::INFINITY,
        f64::NEG_INFINITY,
        f64::NEG_INFINITY,
    );
    let mut loose = 0;
    let mut narrow = 0;
    for l in letters {
        let at = |c: &Contour| c.transformed(0.0, l.x, l.y);
        let outer = at(&l.shape.outer);
        let b = outer.bbox();
        (x0, y0, x1, y1) = (
            x0.min(b.min_x),
            y0.min(b.min_y),
            x1.max(b.max_x),
            y1.max(b.max_y),
        );
        if l.shape.holes.is_empty() {
            holes.push(outer);
            continue;
        }
        let mut pieces = vec![outer.with_ccw(true).to_pline()];
        for inner in &l.shape.holes {
            let inner = at(inner).with_ccw(true);
            let ib = inner.bbox();
            let cx = (ib.min_x + ib.max_x) / 2.0;
            let w = o.bridge.min(ib.width() * 0.8);
            if w < o.bridge {
                narrow += 1;
            }
            // One upright strip through the inner form, past the letter at both ends.
            let strip = Contour {
                verts: vec![
                    Vertex::new(cx - w / 2.0, b.min_y - 1.0, 0.0),
                    Vertex::new(cx + w / 2.0, b.min_y - 1.0, 0.0),
                    Vertex::new(cx + w / 2.0, b.max_y + 1.0, 0.0),
                    Vertex::new(cx - w / 2.0, b.max_y + 1.0, 0.0),
                ],
            };
            let held = inner.to_pline().boolean(&strip.to_pline(), BooleanOp::Or);
            let Some(cut) = held.pos_plines.into_iter().next() else {
                continue;
            };
            let mut next = Vec::new();
            for p in &pieces {
                let r = p.boolean(&cut.pline, BooleanOp::Not);
                if !r.neg_plines.is_empty() {
                    loose += 1;
                }
                next.extend(r.pos_plines.into_iter().map(|q| q.pline));
            }
            pieces = next;
        }
        holes.extend(
            pieces
                .iter()
                .filter(|p| p.vertex_count() >= 2)
                .map(Contour::from_pline)
                .filter(|c| c.area().abs() > 1e-3),
        );
    }
    if narrow > 0 {
        warnings.push(pick(
            format!(
                "{narrow} Steg{} schmaler als eingestellt, weil die Innenform klein ist",
                if narrow == 1 { "" } else { "e" }
            ),
            format!(
                "{narrow} bridge{} narrower than set, because the inner shape is small",
                if narrow == 1 { "" } else { "s" }
            ),
        ));
    }
    if loose > 0 {
        warnings.push(pick(
            format!(
                "{loose} Innenform{} ohne Steg: Stegbreite kleiner wählen",
                if loose == 1 { "" } else { "en" }
            ),
            format!(
                "{loose} inner shape{} without a bridge: choose a smaller bridge width",
                if loose == 1 { "" } else { "s" }
            ),
        ));
    }
    let m = o.margin.max(0.0);
    let (w, h) = (x1 - x0 + 2.0 * m, y1 - y0 + 2.0 * m);
    let r = o.radius.clamp(0.0, w.min(h) / 2.0 - 1e-6);
    let outer = Template::Rect { w, h, r }.shape()?.outer;
    let (dx, dy) = (m - x0, m - y0);
    Ok(ImportedPart {
        shape: Shape {
            outer,
            holes: holes
                .iter()
                .map(|c| c.with_ccw(true).transformed(0.0, dx, dy))
                .collect(),
        },
        x: x0 - m,
        y: y0 - m,
        missing: 0,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Arial ships with Windows; elsewhere these tests do nothing.
    fn arial() -> Option<Vec<u8>> {
        std::fs::read("C:/Windows/Fonts/arial.ttf").ok()
    }

    #[test]
    fn letters_with_inner_forms_as_holes() {
        let Some(font) = arial() else { return };
        let r = text(
            &font,
            &TextOptions {
                text: "HOB".into(),
                height: 50.0,
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(r.parts.len(), 3);
        let holes: Vec<usize> = r.parts.iter().map(|p| p.shape.holes.len()).collect();
        assert_eq!(holes, vec![0, 1, 2]);
        // Capital height as asked.
        let h = r.parts[0].shape.outer.bbox().height();
        assert!((h - 50.0).abs() < 0.5, "H is {h} mm high");
        assert!(font_name(&font).is_some_and(|n| n.contains("Arial")));
    }

    #[test]
    fn letters_pushed_into_each_other_become_one_part() {
        let Some(font) = arial() else { return };
        let o = TextOptions {
            text: "II".into(),
            spacing: -16.0,
            ..TextOptions::default()
        };
        let r = text(&font, &o).unwrap();
        assert_eq!(r.parts.len(), 1);
        let apart = text(
            &font,
            &TextOptions {
                text: "II".into(),
                ..TextOptions::default()
            },
        )
        .unwrap();
        assert_eq!(apart.parts.len(), 2);
    }

    #[test]
    fn a_sign_holds_inner_forms_with_bridges() {
        let Some(font) = arial() else { return };
        let o = TextOptions {
            text: "OA".into(),
            height: 60.0,
            mode: TextMode::Plate,
            ..Default::default()
        };
        let r = text(&font, &o).unwrap();
        assert_eq!(r.parts.len(), 1);
        let p = &r.parts[0].shape;
        // O split into two halves, A into its apex, left and right part: no hole inside a hole.
        assert!(p.holes.len() >= 4, "{} holes", p.holes.len());
        assert!(r.warnings.is_empty(), "{:?}", r.warnings);
        let b = p.outer.bbox();
        for h in &p.holes {
            let hb = h.bbox();
            assert!(hb.min_x >= b.min_x + 19.0 && hb.max_y <= b.max_y - 19.0);
        }
    }

    #[test]
    fn refuses_bad_input() {
        assert!(
            text(
                b"no font",
                &TextOptions {
                    text: "A".into(),
                    ..Default::default()
                }
            )
            .is_err()
        );
        let Some(font) = arial() else { return };
        assert!(text(&font, &TextOptions::default()).is_err());
    }
}
