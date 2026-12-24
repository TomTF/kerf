//! SVG import (as Inkscape, Illustrator, Affinity or a web page writes it).
//!
//! Every closed outline counts, whether it is filled or only drawn: the line itself is the edge of
//! the part, not the outside of a thick stroke. Outlines are sorted into parts and holes as in a
//! DXF drawing. Filled shapes that overlap become one, as they look. Curves become arcs where an
//! arc fits, lines elsewhere. Text, pictures and hidden elements are left out and named.
//!
//! Many SVG files state no real size, only pixels. They come in at 96 pixels per inch with
//! `sized: false`, and the app asks for the size (`scale`).

use crate::dxf::{Import, Seg, parts_of, sort_into_parts};
use crate::ends::{Choice, Rest, close_up, mend};
use crate::geom::{BBox, Contour, Vertex, arc_center};
use cavalier_contours::polyline::{
    BooleanOp, BooleanResultPline, PlineContainsResult, PlineSource, Polyline,
};
use kerf_i18n::pick;
use roxmltree::{Document, Node, ParsingOptions};
use serde::Serialize;
use std::collections::BTreeMap;
use std::f64::consts::PI;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SvgImport {
    #[serde(flatten)]
    pub import: Import,
    #[serde(flatten)]
    pub rest: Rest,
    /// The file states its size in mm, cm, inches or points.
    pub sized: bool,
    /// Without a real size: the `scale` that takes the numbers in the file as millimetres, as many
    /// programs mean them.
    pub mm_scale: Option<f64>,
}

/// Curves leave their arcs and lines at most this far (mm).
const FIT: f64 = 0.01;
/// Two outlines closer than this everywhere are the same one drawn twice (mm).
const TWIN: f64 = 0.05;
/// One CSS pixel (mm).
const PX: f64 = 25.4 / 96.0;
/// More outlines than this are a traced photo, not a drawing to cut.
const MAX_CONTOURS: usize = 3000;
/// Elements read at most, with those repeated by `<use>`.
const MAX_ELEMENTS: usize = 100_000;
/// `<use>` in `<use>` and groups in groups at most this deep.
const MAX_DEPTH: usize = 64;
/// Nothing to cut lies further out (mm). Numbers beyond are damage, and a curve out there would be
/// split into tens of thousands of pieces.
const FAR: f64 = 1e5;

fn near((x, y): P) -> bool {
    x.abs() <= FAR && y.abs() <= FAR
}

type P = (f64, f64);

/// x' = a·x + c·y + e, y' = b·x + d·y + f
#[derive(Debug, Clone, Copy)]
struct Affine([f64; 6]);

impl Affine {
    const ID: Self = Self([1.0, 0.0, 0.0, 1.0, 0.0, 0.0]);

    fn at(&self, (x, y): P) -> P {
        let [a, b, c, d, e, f] = self.0;
        (a * x + c * y + e, b * x + d * y + f)
    }
    /// `self` after `o`: first `o`, then `self`.
    fn then_inner(&self, o: &Self) -> Self {
        let [a, b, c, d, _, _] = self.0;
        let [oa, ob, oc, od, oe, of] = o.0;
        let (e, f) = self.at((oe, of));
        Self([
            a * oa + c * ob,
            b * oa + d * ob,
            a * oc + c * od,
            b * oc + d * od,
            e,
            f,
        ])
    }
    /// Circles stay circles: turned, moved, mirrored and scaled the same in X and Y.
    fn keeps_circles(&self) -> bool {
        let [a, b, c, d, _, _] = self.0;
        let (u, v) = (a.hypot(b), c.hypot(d));
        u > 0.0 && (u - v).abs() <= 1e-6 * u && (a * c + b * d).abs() <= 1e-6 * u * v
    }
}

/// Numbers in a list with spaces and commas between, as `points` and `transform` have them.
fn numbers(s: &str) -> Vec<f64> {
    let mut r = Reader::new(s);
    std::iter::from_fn(|| r.number()).collect()
}

/// Reads path data: letters and numbers, which may follow each other without a space.
struct Reader<'a> {
    s: &'a [u8],
    i: usize,
}

impl<'a> Reader<'a> {
    fn new(s: &'a str) -> Self {
        Self {
            s: s.as_bytes(),
            i: 0,
        }
    }
    fn skip(&mut self) {
        while self
            .s
            .get(self.i)
            .is_some_and(|c| c.is_ascii_whitespace() || *c == b',')
        {
            self.i += 1;
        }
    }
    fn done(&mut self) -> bool {
        self.skip();
        self.i >= self.s.len()
    }
    fn letter(&mut self) -> Option<u8> {
        self.skip();
        let c = *self.s.get(self.i)?;
        c.is_ascii_alphabetic().then(|| {
            self.i += 1;
            c
        })
    }
    fn number(&mut self) -> Option<f64> {
        self.skip();
        let start = self.i;
        let digits = |i: &mut usize| {
            let from = *i;
            while self.s.get(*i).is_some_and(u8::is_ascii_digit) {
                *i += 1;
            }
            *i - from
        };
        let mut i = start;
        if matches!(self.s.get(i), Some(b'+' | b'-')) {
            i += 1;
        }
        let mut n = digits(&mut i);
        if self.s.get(i) == Some(&b'.') {
            i += 1;
            n += digits(&mut i);
        }
        if n == 0 {
            return None;
        }
        if matches!(self.s.get(i), Some(b'e' | b'E')) {
            let mut j = i + 1;
            if matches!(self.s.get(j), Some(b'+' | b'-')) {
                j += 1;
            }
            // "1em" is a length, not an exponent.
            if digits(&mut j) > 0 {
                i = j;
            }
        }
        let v: f64 = std::str::from_utf8(&self.s[start..i]).ok()?.parse().ok()?;
        self.i = i;
        v.is_finite().then_some(v)
    }
    /// A flag of an arc: one digit, the next number may follow at once.
    fn flag(&mut self) -> Option<bool> {
        self.skip();
        let c = *self.s.get(self.i)?;
        matches!(c, b'0' | b'1').then(|| {
            self.i += 1;
            c == b'1'
        })
    }
    fn point(&mut self) -> Option<P> {
        Some((self.number()?, self.number()?))
    }
}

fn transform(s: &str) -> Affine {
    let mut m = Affine::ID;
    for part in s.split(')') {
        let Some((name, args)) = part.split_once('(') else {
            continue;
        };
        let v = numbers(args);
        let g = |i: usize| v.get(i).copied();
        let turn = |deg: f64| {
            let (s, c) = deg.to_radians().sin_cos();
            Affine([c, s, -s, c, 0.0, 0.0])
        };
        let t = match (
            name.trim_matches(|c: char| c == ',' || c.is_whitespace()),
            v.len(),
        ) {
            ("matrix", 6) => Affine([v[0], v[1], v[2], v[3], v[4], v[5]]),
            ("translate", 1 | 2) => Affine([1.0, 0.0, 0.0, 1.0, v[0], g(1).unwrap_or(0.0)]),
            ("scale", 1 | 2) => Affine([v[0], 0.0, 0.0, g(1).unwrap_or(v[0]), 0.0, 0.0]),
            ("rotate", 1) => turn(v[0]),
            ("rotate", 3) => Affine([1.0, 0.0, 0.0, 1.0, v[1], v[2]])
                .then_inner(&turn(v[0]))
                .then_inner(&Affine([1.0, 0.0, 0.0, 1.0, -v[1], -v[2]])),
            ("skewX", 1) => Affine([1.0, 0.0, v[0].to_radians().tan(), 1.0, 0.0, 0.0]),
            ("skewY", 1) => Affine([1.0, v[0].to_radians().tan(), 0.0, 1.0, 0.0, 0.0]),
            _ => continue,
        };
        m = m.then_inner(&t);
    }
    m
}

/// A length as written: a real one (mm), pixels, or a share of the page.
enum Length {
    Mm(f64),
    Px(f64),
    Share(f64),
}

fn length(s: &str) -> Option<Length> {
    let mut r = Reader::new(s);
    let v = r.number()?;
    Some(
        match s.trim_start()[..]
            .trim_start_matches(|c: char| !c.is_ascii_alphabetic() && c != '%')
            .trim()
        {
            "mm" => Length::Mm(v),
            "cm" => Length::Mm(v * 10.0),
            "in" => Length::Mm(v * 25.4),
            "pt" => Length::Mm(v * 25.4 / 72.0),
            "pc" => Length::Mm(v * 25.4 / 6.0),
            "Q" | "q" => Length::Mm(v / 4.0),
            "%" => Length::Share(v / 100.0),
            _ => Length::Px(v),
        },
    )
}

/// How an element is painted, as far as it matters for the outline.
#[derive(Debug, Clone, Copy, PartialEq)]
enum Fill {
    None,
    White,
    Color,
}

#[derive(Debug, Clone, Copy)]
struct Style {
    fill: Fill,
    stroke: bool,
    visible: bool,
    /// `fill-rule: evenodd`; otherwise a shape inside runs the other way round to be a hole.
    evenodd: bool,
}

/// `selector → declarations` of the `<style>` elements, the simple selectors drawing programs
/// write: `*`, `tag`, `.class`, `#id` and `tag.class`; the more precise ones last.
type Rules = Vec<(String, Vec<(String, String)>)>;

fn declarations(s: &str) -> Vec<(String, String)> {
    s.split(';')
        .filter_map(|d| d.split_once(':'))
        .map(|(k, v)| {
            let v = v.trim().trim_end_matches("!important").trim();
            (k.trim().to_ascii_lowercase(), v.to_ascii_lowercase())
        })
        .collect()
}

fn css(doc: &Document) -> Rules {
    let mut rules: Rules = Vec::new();
    for n in doc.descendants().filter(|n| n.has_tag_name_local("style")) {
        let mut text: String = n.children().filter_map(|c| c.text()).collect();
        while let Some(a) = text.find("/*") {
            let end = text[a..].find("*/").map_or(text.len(), |e| a + e + 2);
            text.replace_range(a..end, " ");
        }
        for block in text.split('}') {
            let Some((sel, body)) = block.split_once('{') else {
                continue;
            };
            if sel.trim_start().starts_with('@') {
                continue;
            }
            let d = declarations(body);
            for s in sel.split(',') {
                rules.push((s.trim().to_string(), d.clone()));
            }
        }
    }
    rules.sort_by_key(|(s, _)| match s {
        s if s.contains('#') => 3,
        s if s.contains('.') => 2,
        s if s == "*" => 0,
        _ => 1,
    });
    rules
}

fn matches(sel: &str, n: Node) -> bool {
    let (rest, id) = sel
        .split_once('#')
        .map_or((sel, None), |(a, b)| (a, Some(b)));
    let mut names = rest.split('.');
    let tag = names.next().unwrap_or("");
    let has = |c: &str| {
        n.attribute("class")
            .is_some_and(|l| l.split_whitespace().any(|x| x == c))
    };
    (tag.is_empty() || tag == "*" || tag == n.tag_name().name())
        && names.all(has)
        && id.is_none_or(|i| n.attribute("id") == Some(i))
}

trait Local {
    fn has_tag_name_local(&self, name: &str) -> bool;
}
impl Local for Node<'_, '_> {
    fn has_tag_name_local(&self, name: &str) -> bool {
        self.is_element() && self.tag_name().name() == name
    }
}

/// The last word on a property: the attribute, then the rules, then `style="…"`.
fn property(n: Node, rules: &Rules, key: &str) -> Option<String> {
    let of = |d: &[(String, String)]| {
        d.iter()
            .rev()
            .find(|(k, _)| k == key)
            .map(|(_, v)| v.clone())
    };
    n.attribute("style")
        .and_then(|s| of(&declarations(s)))
        .or_else(|| {
            rules
                .iter()
                .rev()
                .filter(|(s, _)| matches(s, n))
                .find_map(|(_, d)| of(d))
        })
        .or_else(|| n.attribute(key).map(|v| v.trim().to_ascii_lowercase()))
}

fn paint(v: &str) -> Fill {
    let v: String = v.chars().filter(|c| !c.is_whitespace()).collect();
    match v.as_str() {
        "none" | "transparent" => Fill::None,
        "white" | "#fff" | "#ffffff" | "rgb(255,255,255)" | "rgb(100%,100%,100%)" => Fill::White,
        _ => Fill::Color,
    }
}

/// The style of `n`, or `None` if it and all inside it are not shown.
fn style(n: Node, rules: &Rules, from: Style) -> Option<Style> {
    let p = |k: &str| property(n, rules, k);
    let zero = |k: &str| p(k).is_some_and(|v| numbers(&v).first() == Some(&0.0));
    if p("display").as_deref() == Some("none") || zero("opacity") {
        return None;
    }
    let mut s = from;
    match p("fill").as_deref() {
        None | Some("inherit" | "currentcolor") => {}
        Some(v) => s.fill = paint(v),
    }
    match p("stroke").as_deref() {
        None | Some("inherit") => {}
        Some(v) => s.stroke = paint(v) != Fill::None,
    }
    match p("visibility").as_deref() {
        Some("hidden" | "collapse") => s.visible = false,
        Some("visible") => s.visible = true,
        _ => {}
    }
    match p("fill-rule").as_deref() {
        Some("evenodd") => s.evenodd = true,
        Some("nonzero") => s.evenodd = false,
        _ => {}
    }
    if zero("fill-opacity") {
        s.fill = Fill::None;
    }
    if zero("stroke-opacity") || zero("stroke-width") {
        s.stroke = false;
    }
    Some(s)
}

/// Draws one element into chains of points with bulges, in mm with Y up.
struct Pen {
    m: Affine,
    cur: P,
    start: P,
    verts: Vec<Vertex>,
    done: Vec<(Vec<Vertex>, bool)>,
}

/// Bulge of the arc from `a` over `mid` to `z`: tan of a quarter of its sweep.
pub(crate) fn bulge(a: P, mid: P, z: P) -> f64 {
    let (dx, dy) = (z.0 - a.0, z.1 - a.1);
    let l2 = dx * dx + dy * dy;
    if l2 == 0.0 {
        return 0.0;
    }
    // The middle lies over the middle of the chord: its height over half the chord.
    let h = (mid.0 - a.0) * dy - (mid.1 - a.1) * dx;
    2.0 * h / l2
}

fn lerp(a: P, b: P, t: f64) -> P {
    (a.0 + (b.0 - a.0) * t, a.1 + (b.1 - a.1) * t)
}

fn dist(a: P, b: P) -> f64 {
    (a.0 - b.0).hypot(a.1 - b.1)
}

/// The two halves of a cubic.
fn halves(c: [P; 4]) -> ([P; 4], [P; 4]) {
    let (a, b, d) = (
        lerp(c[0], c[1], 0.5),
        lerp(c[1], c[2], 0.5),
        lerp(c[2], c[3], 0.5),
    );
    let (e, f) = (lerp(a, b, 0.5), lerp(b, d, 0.5));
    let m = lerp(e, f, 0.5);
    ([c[0], a, e, m], [m, f, d, c[3]])
}

fn on_cubic(c: &[P; 4], t: f64) -> P {
    let (a, b, d) = (
        lerp(c[0], c[1], t),
        lerp(c[1], c[2], t),
        lerp(c[2], c[3], t),
    );
    lerp(lerp(a, b, t), lerp(b, d, t), t)
}

/// Distance of `p` from the piece of line from `a` to `z`.
fn off_line(p: P, a: P, z: P) -> f64 {
    let (dx, dy) = (z.0 - a.0, z.1 - a.1);
    let l2 = dx * dx + dy * dy;
    let t = if l2 == 0.0 {
        0.0
    } else {
        (((p.0 - a.0) * dx + (p.1 - a.1) * dy) / l2).clamp(0.0, 1.0)
    };
    dist(p, lerp(a, z, t))
}

/// The bulge of the arc a cubic follows within FIT, or 0 for a line; `None` if neither fits.
fn fits(c: &[P; 4]) -> Option<f64> {
    if off_line(c[1], c[0], c[3]) <= FIT && off_line(c[2], c[0], c[3]) <= FIT {
        return Some(0.0);
    }
    let chord = dist(c[0], c[3]);
    if chord < 1e-6 {
        return None;
    }
    // The point of the curve over the middle of the chord; near it for the curves that fit.
    let along = |p: P| {
        ((p.0 - c[0].0) * (c[3].0 - c[0].0) + (p.1 - c[0].1) * (c[3].1 - c[0].1)) / (chord * chord)
    };
    let (mut lo, mut hi) = (0.0, 1.0);
    for _ in 0..40 {
        let t = (lo + hi) / 2.0;
        if along(on_cubic(c, t)) < 0.5 {
            lo = t;
        } else {
            hi = t;
        }
    }
    let b = bulge(c[0], on_cubic(c, (lo + hi) / 2.0), c[3]);
    if !(1e-9..=1.0).contains(&b.abs()) {
        return None;
    }
    let (a, z) = (
        Vertex::new(c[0].0, c[0].1, b),
        Vertex::new(c[3].0, c[3].1, 0.0),
    );
    let (o, r) = arc_center(a, z);
    let mut last = 0.0;
    for k in 1..16 {
        let p = on_cubic(c, f64::from(k) / 16.0);
        // On the circle, on the side of the arc, and never back.
        let t = along(p);
        let side = (p.0 - c[0].0) * (c[3].1 - c[0].1) - (p.1 - c[0].1) * (c[3].0 - c[0].0);
        if (dist(p, o) - r).abs() > FIT || side * b < 0.0 || (b.abs() < 0.9 && t < last) {
            return None;
        }
        last = t;
    }
    Some(b)
}

impl Pen {
    fn new(m: Affine) -> Self {
        Self {
            m,
            cur: (0.0, 0.0),
            start: (0.0, 0.0),
            verts: Vec::new(),
            done: Vec::new(),
        }
    }
    fn end(&mut self, closed: bool) {
        let v = std::mem::take(&mut self.verts);
        if v.len() > 1 {
            self.done.push((v, closed));
        }
    }
    fn go(&mut self, p: P) {
        self.end(false);
        (self.cur, self.start) = (p, p);
    }
    fn close(&mut self) {
        self.end(true);
        self.cur = self.start;
    }
    /// A piece in mm: bulge of the last vertex, and the next one.
    fn piece(&mut self, b: f64, z: P) {
        if self.verts.is_empty() {
            let p = self.m.at(self.cur);
            self.verts.push(Vertex::new(p.0, p.1, 0.0));
        }
        let last = self.verts.len() - 1;
        if dist((self.verts[last].x, self.verts[last].y), z) < 1e-9 {
            return;
        }
        self.verts[last].b = b;
        self.verts.push(Vertex::new(z.0, z.1, 0.0));
    }
    fn line(&mut self, p: P) {
        self.piece(0.0, self.m.at(p));
        self.cur = p;
    }
    fn cubic(&mut self, c1: P, c2: P, p: P) {
        let c = [self.cur, c1, c2, p].map(|q| self.m.at(q));
        self.fit(c, 0);
        self.cur = p;
    }
    fn fit(&mut self, c: [P; 4], depth: usize) {
        if !c.iter().all(|p| near(*p)) {
            // `Walk::take` leaves the whole outline out.
            return self.piece(0.0, (f64::NAN, f64::NAN));
        }
        match fits(&c) {
            Some(b) => self.piece(b, c[3]),
            None if depth >= 14 => self.piece(0.0, c[3]),
            None => {
                let (a, z) = halves(c);
                self.fit(a, depth + 1);
                self.fit(z, depth + 1);
            }
        }
    }
    fn quad(&mut self, c: P, p: P) {
        let (a, z) = (lerp(self.cur, c, 2.0 / 3.0), lerp(p, c, 2.0 / 3.0));
        self.cubic(a, z, p);
    }
    /// Along an ellipse with the centre `o`, turned by `phi`, from the angle `s` on.
    fn along_ellipse(&mut self, o: P, r: P, phi: f64, s: f64, sweep: f64) {
        let (sp, cp) = phi.sin_cos();
        let at = |u: f64| {
            let (x, y) = (r.0 * u.cos(), r.1 * u.sin());
            (o.0 + x * cp - y * sp, o.1 + x * sp + y * cp)
        };
        if (r.0 - r.1).abs() <= 1e-9 * r.0 && self.m.keeps_circles() {
            let n = if sweep.abs() > PI + 1e-9 { 2 } else { 1 };
            let step = sweep / f64::from(n);
            for k in 0..n {
                let u = s + step * f64::from(k);
                let [a, mid, z] = [u, u + step / 2.0, u + step].map(|u| self.m.at(at(u)));
                self.piece(bulge(a, mid, z), z);
            }
        } else {
            // Cubics of 30° leave the ellipse by less than a millionth of its size.
            let n = (sweep.abs() / (PI / 6.0)).ceil().max(1.0);
            let step = sweep / n;
            let k = 4.0 / 3.0 * (step / 4.0).tan();
            let dir = |u: f64| {
                let (x, y) = (-r.0 * u.sin(), r.1 * u.cos());
                (x * cp - y * sp, x * sp + y * cp)
            };
            for i in 0..n as usize {
                let (u, v) = (s + step * i as f64, s + step * (i + 1) as f64);
                let (a, z, da, dz) = (at(u), at(v), dir(u), dir(v));
                let c = [
                    a,
                    (a.0 + k * da.0, a.1 + k * da.1),
                    (z.0 - k * dz.0, z.1 - k * dz.1),
                    z,
                ]
                .map(|q| self.m.at(q));
                self.fit(c, 0);
            }
        }
    }
    /// The arc of path data (SVG 1.1, F.6.5: from end points to the centre).
    fn arc(&mut self, r: P, deg: f64, large: bool, ccw: bool, p: P) {
        let (mut rx, mut ry) = (r.0.abs(), r.1.abs());
        let from = self.cur;
        if rx < 1e-12 || ry < 1e-12 || dist(from, p) < 1e-12 {
            return self.line(p);
        }
        let phi = deg.to_radians();
        let (sp, cp) = phi.sin_cos();
        let (hx, hy) = ((from.0 - p.0) / 2.0, (from.1 - p.1) / 2.0);
        let (x, y) = (cp * hx + sp * hy, -sp * hx + cp * hy);
        let too_small = (x / rx).powi(2) + (y / ry).powi(2);
        if too_small > 1.0 {
            rx *= too_small.sqrt();
            ry *= too_small.sqrt();
        }
        let den = (rx * y).powi(2) + (ry * x).powi(2);
        let k = (((rx * ry).powi(2) - den) / den).max(0.0).sqrt()
            * if large == ccw { -1.0 } else { 1.0 };
        let (cx, cy) = (k * rx * y / ry, -k * ry * x / rx);
        let o = (
            cp * cx - sp * cy + f64::midpoint(from.0, p.0),
            sp * cx + cp * cy + f64::midpoint(from.1, p.1),
        );
        let s = ((y - cy) / ry).atan2((x - cx) / rx);
        let t = ((-y - cy) / ry).atan2((-x - cx) / rx);
        let sweep = if ccw {
            (t - s).rem_euclid(2.0 * PI)
        } else {
            -(s - t).rem_euclid(2.0 * PI)
        };
        self.along_ellipse(o, (rx, ry), phi, s, sweep);
        self.cur = p;
    }
    fn ellipse(&mut self, o: P, r: P) {
        if r.0 > 0.0 && r.1 > 0.0 {
            self.go((o.0 + r.0, o.1));
            self.along_ellipse(o, r, 0.0, 0.0, 2.0 * PI);
            self.close();
        }
    }
    fn rect(&mut self, (x, y): P, (w, h): P, (rx, ry): P) {
        if w <= 0.0 || h <= 0.0 {
            return;
        }
        let (rx, ry) = (rx.min(w / 2.0), ry.min(h / 2.0));
        self.go((x + rx, y));
        if rx <= 0.0 || ry <= 0.0 {
            for p in [(x + w, y), (x + w, y + h), (x, y + h)] {
                self.line(p);
            }
            return self.close();
        }
        for (to, o, s) in [
            ((x + w - rx, y), (x + w - rx, y + ry), -PI / 2.0),
            ((x + w, y + h - ry), (x + w - rx, y + h - ry), 0.0),
            ((x + rx, y + h), (x + rx, y + h - ry), PI / 2.0),
            ((x, y + ry), (x + rx, y + ry), PI),
        ] {
            self.line(to);
            self.along_ellipse(o, (rx, ry), 0.0, s, PI / 2.0);
        }
        self.close();
    }
    /// Path data; false if it breaks off (what was read until then counts, as in a browser).
    fn path(&mut self, d: &str) -> bool {
        let mut r = Reader::new(d);
        self.steps(&mut r).is_some()
    }
    fn steps(&mut self, r: &mut Reader) -> Option<()> {
        let mut cmd = 0;
        // Control points before, for the smooth curves S and T.
        let (mut c2, mut q1): (Option<P>, Option<P>) = (None, None);
        while !r.done() {
            let new = r.letter();
            cmd = match (new, cmd) {
                (Some(c), _) => c,
                (None, 0 | b'z' | b'Z') => return None,
                // More pairs after a move are lines.
                (None, b'M') => b'L',
                (None, b'm') => b'l',
                (None, c) => c,
            };
            let rel = cmd.is_ascii_lowercase();
            let base = if rel { self.cur } else { (0.0, 0.0) };
            let abs = |p: P| (base.0 + p.0, base.1 + p.1);
            let mirror =
                |c: Option<P>, cur: P| c.map_or(cur, |c| (2.0 * cur.0 - c.0, 2.0 * cur.1 - c.1));
            let (old_c2, old_q1) = (c2.take(), q1.take());
            match cmd.to_ascii_uppercase() {
                b'M' => {
                    let p = abs(r.point()?);
                    self.go(p);
                }
                b'L' => {
                    let p = abs(r.point()?);
                    self.line(p);
                }
                b'H' => {
                    let x = base.0 + r.number()?;
                    self.line((x, self.cur.1));
                }
                b'V' => {
                    let y = base.1 + r.number()?;
                    self.line((self.cur.0, y));
                }
                b'C' => {
                    let (a, b, p) = (abs(r.point()?), abs(r.point()?), abs(r.point()?));
                    self.cubic(a, b, p);
                    c2 = Some(b);
                }
                b'S' => {
                    let (b, p) = (abs(r.point()?), abs(r.point()?));
                    self.cubic(mirror(old_c2, self.cur), b, p);
                    c2 = Some(b);
                }
                b'Q' => {
                    let (a, p) = (abs(r.point()?), abs(r.point()?));
                    self.quad(a, p);
                    q1 = Some(a);
                }
                b'T' => {
                    let a = mirror(old_q1, self.cur);
                    let p = abs(r.point()?);
                    self.quad(a, p);
                    q1 = Some(a);
                }
                b'A' => {
                    let (radii, deg) = (r.point()?, r.number()?);
                    let (large, ccw) = (r.flag()?, r.flag()?);
                    let p = abs(r.point()?);
                    self.arc(radii, deg, large, ccw, p);
                }
                b'Z' => self.close(),
                _ => return None,
            }
        }
        self.end(false);
        Some(())
    }
}

/// A closed outline and what it came from.
struct Outline {
    c: Contour,
    /// Outlines of one element belong together (the counter of an "O").
    element: usize,
    fill: Fill,
    stroke: bool,
    evenodd: bool,
}

struct Walk<'a, 'd> {
    doc: &'a Document<'d>,
    rules: Rules,
    ids: BTreeMap<&'a str, Node<'a, 'd>>,
    page: P,
    seen: usize,
    outlines: Vec<Outline>,
    /// Loose lines and curves, each as one piece.
    pieces: Vec<Vec<Seg>>,
    skipped: BTreeMap<&'static str, usize>,
    broken: usize,
    clipped: bool,
}

impl<'a, 'd> Walk<'a, 'd> {
    /// An attribute that is a length in user units; shares are of `of`.
    fn len(&self, n: Node, key: &str, of: f64) -> Option<f64> {
        Some(match length(n.attribute(key)?)? {
            Length::Mm(v) => v / PX,
            Length::Px(v) => v,
            Length::Share(v) => v * of,
        })
    }

    fn node(
        &mut self,
        n: Node<'a, 'd>,
        m: Affine,
        from: Style,
        depth: usize,
    ) -> Result<(), String> {
        if !n.is_element() {
            return Ok(());
        }
        self.seen += 1;
        if self.seen > MAX_ELEMENTS || depth > MAX_DEPTH {
            return Err(pick(
                "Die Zeichnung ist zu groß oder zu tief verschachtelt",
                "The drawing is too large or nested too deep",
            )
            .into());
        }
        let tag = n.tag_name().name();
        // What is not drawn where it stands, or not at all.
        if matches!(
            tag,
            "defs"
                | "symbol"
                | "clipPath"
                | "mask"
                | "pattern"
                | "marker"
                | "style"
                | "script"
                | "title"
                | "desc"
                | "metadata"
                | "filter"
                | "linearGradient"
                | "radialGradient"
                | "namedview"
        ) {
            return Ok(());
        }
        let Some(s) = style(n, &self.rules, from) else {
            *self.skipped.entry("hidden").or_default() += 1;
            return Ok(());
        };
        if ["clip-path", "mask"]
            .iter()
            .any(|k| property(n, &self.rules, k).is_some_and(|v| v != "none"))
        {
            self.clipped = true;
        }
        let m = n
            .attribute("transform")
            .map_or(m, |t| m.then_inner(&transform(t)));
        let (w, h) = self.page;
        let get = |k: &str, of: f64| self.len(n, k, of);
        let shift = |x: Option<f64>, y: Option<f64>| {
            Affine([1.0, 0.0, 0.0, 1.0, x.unwrap_or(0.0), y.unwrap_or(0.0)])
        };
        let mut pen = Pen::new(m);
        match tag {
            "g" | "a" | "svg" => {
                let m = if tag == "svg" {
                    let inner = m.then_inner(&shift(get("x", w), get("y", h)));
                    inner.then_inner(&fit_box(n, get("width", w), get("height", h)))
                } else {
                    m
                };
                for c in n.children() {
                    self.node(c, m, s, depth + 1)?;
                }
                return Ok(());
            }
            "switch" => {
                return match n.children().find(Node::is_element) {
                    Some(c) => self.node(c, m, s, depth + 1),
                    None => Ok(()),
                };
            }
            "use" => {
                let href = n
                    .attributes()
                    .find(|a| a.name() == "href")
                    .and_then(|a| a.value().trim().strip_prefix('#'));
                let Some(&t) = href.and_then(|id| self.ids.get(id)) else {
                    return Ok(());
                };
                let m = m.then_inner(&shift(get("x", w), get("y", h)));
                if t.tag_name().name() != "symbol" {
                    return self.node(t, m, s, depth + 1);
                }
                let m = m.then_inner(&fit_box(t, get("width", w), get("height", h)));
                for c in t.children() {
                    self.node(c, m, s, depth + 1)?;
                }
                return Ok(());
            }
            "text" | "flowRoot" | "foreignObject" => {
                *self.skipped.entry("text").or_default() += 1;
                return Ok(());
            }
            "image" => {
                *self.skipped.entry("image").or_default() += 1;
                return Ok(());
            }
            "path" => {
                if !pen.path(n.attribute("d").unwrap_or("")) {
                    pen.end(false);
                    self.broken += 1;
                }
            }
            "circle" => {
                let r = get("r", w.hypot(h) / 2f64.sqrt()).unwrap_or(0.0);
                pen.ellipse(
                    (get("cx", w).unwrap_or(0.0), get("cy", h).unwrap_or(0.0)),
                    (r, r),
                );
            }
            "ellipse" => pen.ellipse(
                (get("cx", w).unwrap_or(0.0), get("cy", h).unwrap_or(0.0)),
                (get("rx", w).unwrap_or(0.0), get("ry", h).unwrap_or(0.0)),
            ),
            "rect" => {
                // One radius given holds for both.
                let (rx, ry) = (get("rx", w), get("ry", h));
                let r = (rx.or(ry).unwrap_or(0.0), ry.or(rx).unwrap_or(0.0));
                pen.rect(
                    (get("x", w).unwrap_or(0.0), get("y", h).unwrap_or(0.0)),
                    (
                        get("width", w).unwrap_or(0.0),
                        get("height", h).unwrap_or(0.0),
                    ),
                    (r.0.max(0.0), r.1.max(0.0)),
                );
            }
            "line" => {
                let p = |a: &str, b: &str| (get(a, w).unwrap_or(0.0), get(b, h).unwrap_or(0.0));
                pen.go(p("x1", "y1"));
                pen.line(p("x2", "y2"));
                pen.end(false);
            }
            "polyline" | "polygon" => {
                let v = numbers(n.attribute("points").unwrap_or(""));
                let mut pts = v.as_chunks::<2>().0.iter().map(|&[x, y]| (x, y));
                if let Some(p) = pts.next() {
                    pen.go(p);
                    pts.for_each(|p| pen.line(p));
                    pen.end(tag == "polygon");
                }
            }
            _ => return Ok(()),
        }
        if pen.done.is_empty() {
            return Ok(());
        }
        if !s.visible || (s.fill == Fill::None && !s.stroke) {
            *self.skipped.entry("hidden").or_default() += 1;
            return Ok(());
        }
        self.take(pen.done, s);
        Ok(())
    }

    /// Chains of one element: closed ones and filled ones are outlines, the rest loose lines.
    fn take(&mut self, chains: Vec<(Vec<Vertex>, bool)>, s: Style) {
        self.seen += 1;
        for (mut v, closed) in chains {
            if !v.iter().all(|v| near((v.x, v.y)) && v.b.is_finite()) {
                self.broken += 1;
                continue;
            }
            let ends = dist((v[0].x, v[0].y), (v[v.len() - 1].x, v[v.len() - 1].y));
            let area = |v: &[Vertex]| Contour { verts: v.to_vec() }.area().abs();
            if !(closed || ends < 1e-6 || (s.fill != Fill::None && v.len() > 2 && area(&v) > 1e-6))
            {
                let piece: Vec<Seg> = v
                    .windows(2)
                    .map(|w| Seg {
                        a: (w[0].x, w[0].y),
                        z: (w[1].x, w[1].y),
                        b: w[0].b,
                    })
                    .collect();
                if !piece.is_empty() {
                    self.pieces.push(piece);
                }
                continue;
            }
            // The last point is the first again, up to the rounding of the file.
            if v.len() > 2 && ends < FIT {
                v.pop();
            }
            self.outlines.push(Outline {
                c: round(Contour { verts: v }),
                element: self.seen,
                fill: s.fill,
                stroke: s.stroke,
                evenodd: s.evenodd,
            });
        }
    }
}

/// From the `viewBox` of an `<svg>` or `<symbol>` to the size it is shown in.
fn fit_box(n: Node, w: Option<f64>, h: Option<f64>) -> Affine {
    let vb = n.attribute("viewBox").map(numbers).unwrap_or_default();
    let &[x, y, bw, bh] = vb.as_slice() else {
        return Affine::ID;
    };
    if bw <= 0.0 || bh <= 0.0 {
        return Affine::ID;
    }
    let (sx, sy) = match (w, h) {
        (None, None) => (1.0, 1.0),
        (Some(w), None) => (w / bw, w / bw),
        (None, Some(h)) => (h / bh, h / bh),
        (Some(w), Some(h)) => (w / bw, h / bh),
    };
    let how = n.attribute("preserveAspectRatio").unwrap_or("").trim();
    let (sx, sy) = if how == "none" {
        (sx, sy)
    } else if how.ends_with("slice") {
        (sx.max(sy), sx.max(sy))
    } else {
        (sx.min(sy), sx.min(sy))
    };
    Affine([sx, 0.0, 0.0, sy, -x * sx, -y * sy])
}

/// Arcs that all lie on one circle and go round it once are that circle. Programs write a circle
/// as four curves.
fn round(c: Contour) -> Contour {
    let n = c.verts.len();
    let sweep: f64 = c.verts.iter().map(|v| 4.0 * v.b.atan()).sum();
    if n < 2 || c.verts.iter().any(|v| v.b == 0.0) || (sweep.abs() - 2.0 * PI).abs() > 0.02 {
        return c;
    }
    let b = c.bbox();
    let (o, r) = (
        (
            f64::midpoint(b.min_x, b.max_x),
            f64::midpoint(b.min_y, b.max_y),
        ),
        (b.width() + b.height()) / 4.0,
    );
    // Four curves leave the circle by up to 0.03 % of its radius.
    let tol = FIT.max(r * 4e-4);
    let on = |p: P| (dist(p, o) - r).abs() <= tol;
    let all = (0..n).all(|i| {
        let (a, z) = (c.verts[i], c.verts[(i + 1) % n]);
        on((a.x, a.y)) && on(crate::geom::point_on(a, z, 0.5))
    });
    if all {
        // The way round counts for the fill rule.
        Contour::circle(o.0, o.1, r).with_ccw(c.is_ccw())
    } else {
        c
    }
}

fn near_box(a: &BBox, b: &BBox, d: f64) -> bool {
    (a.min_x - b.min_x).abs() <= d
        && (a.min_y - b.min_y).abs() <= d
        && (a.max_x - b.max_x).abs() <= d
        && (a.max_y - b.max_y).abs() <= d
}

/// The same outline drawn twice, as programs do for the fill and the line: one is enough.
fn drop_twins(v: &mut Vec<Outline>) {
    let boxes: Vec<(BBox, f64)> = v.iter().map(|o| (o.c.bbox(), o.c.area().abs())).collect();
    let same = |i: usize, j: usize| {
        let ((a, sa), (b, sb)) = (&boxes[i], &boxes[j]);
        near_box(a, b, TWIN)
            && (sa - sb).abs() <= TWIN * (a.width() + a.height())
            && v[i]
                .c
                .verts
                .iter()
                .all(|p| v[j].c.nearest_point((p.x, p.y)).2 <= TWIN)
    };
    let keep: Vec<bool> = (0..v.len()).map(|i| !(0..i).any(|j| same(i, j))).collect();
    let mut k = keep.iter();
    v.retain(|_| *k.next().unwrap_or(&true));
}

/// What a boolean leaves with an area: along a shared edge it also returns that edge, there and back.
fn solid(v: &[BooleanResultPline<Polyline<f64>>]) -> impl Iterator<Item = &Polyline<f64>> + Clone {
    v.iter().map(|q| &q.pline).filter(|p| p.area().abs() > 1e-6)
}

/// How two outlines stand to each other.
#[derive(Debug, Clone, Copy, PartialEq)]
enum Lie {
    /// Beside or inside each other.
    Free,
    /// Beside or inside each other, but they meet in a point.
    Touch,
    Cross,
}

fn lie(a: &Polyline<f64>, b: &Polyline<f64>) -> Lie {
    if !matches!(a.contains(b), PlineContainsResult::Intersected) {
        return Lie::Free;
    }
    // Meeting only in a point, from outside or inside, they keep all of both edges. Crossing, or
    // sharing a piece of an edge, some of it is gone.
    let all = a.path_length() + b.path_length();
    let keeps = |op: BooleanOp| {
        let r = a.boolean(b, op);
        let len: f64 = solid(&r.pos_plines)
            .chain(solid(&r.neg_plines))
            .map(|p| p.path_length())
            .sum();
        (len - all).abs() < 1e-3
    };
    if keeps(BooleanOp::Or) || keeps(BooleanOp::Not) {
        Lie::Touch
    } else {
        Lie::Cross
    }
}

/// Splits outlines into those that do not cross a larger one, largest first, and the rest. One
/// that touches a larger one starts away from it: its first point tells what it lies in.
fn settle(mut v: Vec<Contour>) -> (Vec<Contour>, Vec<Contour>) {
    v.retain(|c| c.verts.len() >= 2 && c.area().abs() > 1e-6);
    v.sort_by(|a, b| b.area().abs().total_cmp(&a.area().abs()));
    let mut kept: Vec<(Contour, Polyline<f64>, BBox)> = Vec::new();
    let mut crossing = Vec::new();
    'next: for c in v {
        let (p, b) = (c.with_ccw(true).to_pline(), c.bbox());
        let mut touched = Vec::new();
        for (k, (_, q, o)) in kept.iter().enumerate() {
            match if o.overlaps(&b) {
                lie(q, &p)
            } else {
                Lie::Free
            } {
                Lie::Free => {}
                Lie::Touch => touched.push(k),
                Lie::Cross => {
                    crossing.push(c);
                    continue 'next;
                }
            }
        }
        let away = |i: &usize| {
            let v = c.verts[*i];
            let off = |k: &usize| kept[*k].0.nearest_point((v.x, v.y)).2;
            touched.iter().map(off).fold(f64::INFINITY, f64::min)
        };
        let c = if touched.is_empty() {
            c
        } else {
            let far = (0..c.verts.len()).max_by(|i, j| away(i).total_cmp(&away(j)));
            c.starting_at(far.unwrap_or(0))
        };
        kept.push((c, p, b));
    }
    (kept.into_iter().map(|k| k.0).collect(), crossing)
}

/// Leaves out what makes no edge in a shape filled by the nonzero rule: an outline inside another
/// that runs the same way round.
fn edges_only(v: Vec<Contour>) -> Vec<Contour> {
    let way = |c: &Contour| if c.is_ccw() { 1 } else { -1 };
    let edge = |i: usize| {
        let p = v[i].verts[0];
        let around: i32 = (0..i)
            .filter(|&j| v[j].contains(p.x, p.y))
            .map(|j| way(&v[j]))
            .sum();
        (around == 0) != (around + way(&v[i]) == 0)
    };
    let keep: Vec<bool> = (0..v.len()).map(edge).collect();
    v.into_iter()
        .zip(keep)
        .filter_map(|(c, k)| k.then_some(c))
        .collect()
}

/// A filled element as it looks: its outer edge and its holes.
struct Solid {
    outer: Contour,
    holes: Vec<Contour>,
}

/// Filled shapes that overlap become one, as they look.
fn merge(mut v: Vec<Solid>) -> Vec<Solid> {
    let minus = |h: &Contour, o: &Polyline<f64>| -> Vec<Contour> {
        let p = h.with_ccw(true).to_pline();
        match o.contains(&p) {
            PlineContainsResult::Pline2InsidePline1 => Vec::new(),
            PlineContainsResult::Intersected => p
                .boolean(o, BooleanOp::Not)
                .pos_plines
                .iter()
                .map(|q| &q.pline)
                .filter(|p| p.area().abs() > 1e-6)
                .map(Contour::from_pline)
                .collect(),
            _ => vec![h.clone()],
        }
    };
    let mut i = 0;
    while i < v.len() {
        let (pa, ba) = (v[i].outer.with_ccw(true).to_pline(), v[i].outer.bbox());
        let hit = (i + 1..v.len()).find_map(|j| {
            if !ba.overlaps(&v[j].outer.bbox()) {
                return None;
            }
            let pb = v[j].outer.with_ccw(true).to_pline();
            if lie(&pa, &pb) != Lie::Cross {
                return None;
            }
            let u = pa.boolean(&pb, BooleanOp::Or);
            (solid(&u.pos_plines).count() == 1).then_some((j, pb, u))
        });
        let Some((j, pb, u)) = hit else {
            i += 1;
            continue;
        };
        let b = v.swap_remove(j);
        let a = &mut v[i];
        let mut holes: Vec<Contour> = solid(&u.neg_plines).map(Contour::from_pline).collect();
        holes.extend(a.holes.iter().flat_map(|h| minus(h, &pb)));
        holes.extend(b.holes.iter().flat_map(|h| minus(h, &pa)));
        if let Some(outer) = solid(&u.pos_plines).next() {
            a.outer = Contour::from_pline(outer);
        }
        a.holes = holes;
        // Bigger now: it may reach others it did not before, so look again from the start.
        i = 0;
    }
    v
}

/// Outlines as they are cut: twins once, overlapping fills as one, no two that cross.
fn untangle(mut v: Vec<Outline>, warnings: &mut Vec<String>) -> Vec<Contour> {
    drop_twins(&mut v);
    let mut fills: BTreeMap<usize, (bool, Vec<Contour>)> = BTreeMap::new();
    let mut rest = Vec::new();
    for o in v {
        if o.fill == Fill::Color {
            let e = fills.entry(o.element).or_default();
            e.0 = o.evenodd;
            e.1.push(o.c);
        } else {
            rest.push(o.c);
        }
    }
    let solids: Vec<Solid> = fills
        .into_values()
        .flat_map(|(evenodd, cs)| {
            let (group, crossing) = settle(cs);
            let group = if evenodd { group } else { edges_only(group) };
            // Outlines of one path that cross are shapes of their own, joined below.
            let mut parts = sort_into_parts(group);
            parts.extend(crossing.into_iter().flat_map(|c| sort_into_parts(vec![c])));
            parts
        })
        .map(|p| Solid {
            outer: p.shape.outer.transformed(0.0, p.x, p.y),
            holes: (p.shape.holes.iter())
                .map(|h| h.transformed(0.0, p.x, p.y))
                .collect(),
        })
        .collect();
    let before = solids.len();
    let solids = merge(solids);
    if solids.len() < before {
        let n = before - solids.len() + 1;
        warnings.push(pick(
            format!("Überlappende Formen vereinigt ({n} Flächen)"),
            format!("Overlapping shapes joined ({n} areas)"),
        ));
    }
    rest.extend(solids.into_iter().flat_map(|s| {
        let mut c = vec![s.outer];
        c.extend(s.holes);
        c
    }));
    // Of two that cross the larger one stays: without it, its holes would be parts.
    let (kept, crossing) = settle(rest);
    let crossed = crossing.len();
    if crossed > 0 {
        warnings.push(pick(
            if crossed == 1 {
                "Eine Form wird nicht geschnitten: sie überschneidet eine andere. Im Zeichenprogramm vereinigen oder verschieben.".into()
            } else {
                format!("{crossed} Formen werden nicht geschnitten: sie überschneiden andere. Im Zeichenprogramm vereinigen oder verschieben.")
            },
            if crossed == 1 {
                "One shape is not cut: it crosses another. Join or move them in the drawing program.".into()
            } else {
                format!("{crossed} shapes are not cut: they cross others. Join or move them in the drawing program.")
            },
        ));
    }
    kept
}

/// Reads an SVG drawing, `scale` times the size it states.
pub fn import(text: &str, scale: f64) -> Result<SvgImport, String> {
    import_choosing(text, scale, &Choice::default())
}

/// As `import`; `choice`: what to repair of the open ends found in it.
pub fn import_choosing(text: &str, scale: f64, choice: &Choice) -> Result<SvgImport, String> {
    let options = ParsingOptions {
        // Illustrator writes its namespaces as entities.
        allow_dtd: true,
        ..ParsingOptions::default()
    };
    let doc = Document::parse_with_options(text.trim_start_matches('\u{feff}'), options)
        .ok()
        .filter(|d| d.root_element().tag_name().name() == "svg")
        .ok_or_else(|| pick("Keine lesbare SVG-Datei", "Not a readable SVG file").to_string())?;
    if !(scale.is_finite() && scale > 0.0) {
        return Err(pick("Ungültige Größe", "Invalid size").into());
    }
    let root = doc.root_element();
    let vb = root.attribute("viewBox").map(numbers).unwrap_or_default();
    let vb = (vb.len() == 4 && vb[2] > 0.0 && vb[3] > 0.0).then(|| (vb[2], vb[3]));
    let size = |key: &str| root.attribute(key).and_then(length);
    let (w, h) = (size("width"), size("height"));
    // Real only if the numbers in the file get their size from it.
    let sized = matches!(w, Some(Length::Mm(_))) || matches!(h, Some(Length::Mm(_)));
    let px = |l: &Option<Length>| match l {
        Some(Length::Mm(v)) if *v > 0.0 => Some(v / PX),
        Some(Length::Px(v)) if *v > 0.0 => Some(*v),
        _ => None,
    };
    let (w, h) = (px(&w), px(&h));
    let k = PX * scale;
    let to_mm = Affine([k, 0.0, 0.0, -k, 0.0, 0.0]).then_inner(&fit_box(root, w, h));
    let page = vb.unwrap_or((w.unwrap_or(0.0), h.unwrap_or(0.0)));

    let mut walk = Walk {
        ids: doc
            .descendants()
            .filter_map(|n| n.attribute("id").map(|i| (i, n)))
            .collect(),
        rules: css(&doc),
        doc: &doc,
        page,
        seen: 0,
        outlines: Vec::new(),
        pieces: Vec::new(),
        skipped: BTreeMap::new(),
        broken: 0,
        clipped: false,
    };
    let plain = Style {
        fill: Fill::Color,
        stroke: false,
        visible: true,
        evenodd: false,
    };
    if let Some(s) = style(walk.doc.root_element(), &walk.rules, plain) {
        for c in root.children() {
            walk.node(c, to_mm, s, 0)?;
        }
    }

    let mut warnings = Vec::new();
    // A white area over the whole page is the paper, not a plate.
    let paper = page.0 * page.1 * (to_mm.0[0] * to_mm.0[3]).abs();
    let paper_box = |b: &BBox| {
        let (w, h) = (page.0 * to_mm.0[0].abs(), page.1 * to_mm.0[3].abs());
        paper > 0.0 && b.width() >= w * 0.999 && b.height() >= h * 0.999
    };
    walk.outlines
        .retain(|o| o.fill != Fill::White || o.stroke || !paper_box(&o.c.bbox()));

    let mut rest = Rest::default();
    let mut joined = Vec::new();
    let open = close_up(
        std::mem::take(&mut walk.pieces),
        &mut joined,
        &mut rest.notes,
    );
    let rings = mend(open, choice, &mut joined, &mut rest);
    walk.outlines.extend(joined.into_iter().map(|c| Outline {
        c: round(c),
        element: 0,
        fill: Fill::None,
        stroke: true,
        evenodd: true,
    }));
    if walk.outlines.len() > MAX_CONTOURS {
        let n = walk.outlines.len();
        return Err(pick(
            format!(
                "Zu viele Formen ({n}). Ist das ein nachgezeichnetes Foto? Kerf liest bis {MAX_CONTOURS}."
            ),
            format!(
                "Too many shapes ({n}). Is this a traced photo? Kerf reads up to {MAX_CONTOURS}."
            ),
        ));
    }
    let contours = untangle(walk.outlines, &mut warnings);

    let n = |k: &str| walk.skipped.get(k).copied().unwrap_or(0);
    if n("text") > 0 {
        warnings.push(pick(
            format!("{} × Text wird nicht geschnitten. Schreib ihn in Kerf unter „Text“ oder wandle ihn im Zeichenprogramm in Pfade um.", n("text")),
            format!("{} × text is not cut. Write it in Kerf under \"Text\", or convert it to paths in the drawing program.", n("text")),
        ));
    }
    if n("image") > 0 {
        warnings.push(pick(
            format!("Nicht geschnitten: {} × Bild", n("image")),
            format!("Not cut: {} × image", n("image")),
        ));
    }
    if n("hidden") > 0 {
        warnings.push(pick(
            format!("Nicht geschnitten: {} × ausgeblendet", n("hidden")),
            format!("Not cut: {} × hidden", n("hidden")),
        ));
    }
    if walk.clipped {
        warnings.push(
            pick(
                "Die Datei beschneidet Formen mit einer Maske. Kerf nimmt sie ganz.",
                "The file crops shapes with a mask. Kerf takes them whole.",
            )
            .into(),
        );
    }
    if walk.broken > 0 {
        warnings.push(pick(
            format!("{} × Pfad nur zum Teil lesbar", walk.broken),
            format!("{} × path only partly readable", walk.broken),
        ));
    }
    if contours.is_empty() && rest.spots.is_empty() {
        let why = pick(
            "Keine geschlossene Kontur gefunden. Kerf schneidet nur geschlossene Formen.",
            "No closed contour found. Kerf cuts closed shapes only.",
        );
        return Err(if n("text") > 0 {
            format!(
                "{why} {}",
                warnings
                    .iter()
                    .find(|w| w.contains("Text") || w.contains("text"))
                    .map_or("", |w| w)
            )
        } else {
            why.into()
        });
    }
    Ok(SvgImport {
        import: Import {
            parts: parts_of(contours, &rings, &mut rest),
            warnings,
            unit: "mm".into(),
        },
        rest,
        sized,
        mm_scale: (!sized).then(|| scale / to_mm.0[0].abs()),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::cam::{CamOptions, plan};
    use crate::{Placement, table};

    /// A drawing whose user units are millimetres.
    fn mm(body: &str) -> String {
        format!(
            r#"<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="200mm" height="100mm" viewBox="0 0 200 100">{body}</svg>"#
        )
    }
    fn read(body: &str) -> SvgImport {
        import(&mm(body), 1.0).unwrap()
    }
    fn areas(r: &SvgImport) -> Vec<f64> {
        r.import
            .parts
            .iter()
            .map(|p| {
                p.shape.outer.area().abs()
                    - p.shape.holes.iter().map(|h| h.area().abs()).sum::<f64>()
            })
            .collect()
    }
    fn close(a: f64, b: f64, tol: f64) {
        assert!((a - b).abs() <= tol, "{a} statt {b}");
    }

    #[test]
    fn a_plate_with_a_round_hole_stands_as_drawn() {
        let r = read(
            r#"<rect x="10" y="20" width="100" height="50"/><circle cx="30" cy="30" r="5" fill="white"/>"#,
        );
        assert!(r.sized && r.import.warnings.is_empty());
        let p = &r.import.parts[0];
        close(p.shape.outer.area(), 5000.0, 1e-6);
        assert_eq!(p.shape.holes[0].circle_diameter(), Some(10.0));
        // Near the top of the page: near the top of the part (Y up).
        let b = p.shape.holes[0].bbox();
        close(b.min_x, 15.0, 1e-9);
        close(b.max_y, 45.0, 1e-9);
    }

    #[test]
    fn path_letters_and_numbers_in_every_spelling() {
        // The same 40 × 30 rectangle, absolute, relative, with H and V, and packed tight.
        for d in [
            "M10 10L50 10L50 40L10 40Z",
            "m10,10 40,0 0,30 -40,0z",
            "M10 10H50V40H10Z",
            "m1e1 10h40v30h-40z",
            "M10 10 50 10 50 40 10 40 10 10",
            "M10.0.1e2L50 10 50 40 10 40z",
        ] {
            let r = read(&format!(r#"<path d="{d}"/>"#));
            close(areas(&r)[0], 1200.0, 1e-6);
            assert_eq!(r.import.parts[0].shape.outer.verts.len(), 4, "{d}");
        }
        // Arc flags without a space: a disc of two half arcs.
        let r = read(r#"<path d="M20 50a20 20 0 0140 0a20 20 0 01-40 0z"/>"#);
        assert_eq!(r.import.parts[0].shape.outer.circle_diameter(), Some(40.0));
    }

    #[test]
    fn curves_become_arcs_and_a_circle_of_four_curves_a_circle() {
        // As Inkscape and Illustrator write a circle of 30 mm.
        let k = 0.552_284_75 * 15.0;
        let d = format!(
            "M65 50C65 {a} {b} 65 50 65S35 {a} 35 50 {c} 35 50 35 65 {e} 65 50Z",
            a = 50.0 + k,
            b = 50.0 + k,
            c = 50.0 - k,
            e = 50.0 - k
        );
        let r = read(&format!(r#"<path d="{d}"/>"#));
        close(
            r.import.parts[0].shape.outer.circle_diameter().unwrap(),
            30.0,
            0.02,
        );

        // Any curve stays within FIT, with few pieces.
        let r = read(r#"<path d="M10 80C40 10 65 10 95 80S150 150 180 80L180 5L10 5Z"/>"#);
        let c = &r.import.parts[0].shape.outer;
        assert!(c.verts.len() < 60, "{}", c.verts.len());
        let (ox, oy) = (r.import.parts[0].x, r.import.parts[0].y);
        for (q, n) in [
            (
                [(10.0, 80.0), (40.0, 10.0), (65.0, 10.0), (95.0, 80.0)],
                200,
            ),
            (
                [(95.0, 80.0), (125.0, 150.0), (150.0, 150.0), (180.0, 80.0)],
                200,
            ),
        ] {
            for i in 0..=n {
                let p = on_cubic(&q, f64::from(i) / f64::from(n));
                let p = (p.0 - ox, -p.1 - oy);
                let off = c.nearest_point(p).2;
                assert!(off < 0.015, "{p:?}: {off}");
            }
        }
    }

    #[test]
    fn ellipses_turned_and_squeezed() {
        let want = PI * 40.0 * 20.0;
        for body in [
            r#"<ellipse cx="100" cy="50" rx="40" ry="20"/>"#,
            r#"<circle r="20" transform="translate(100 50) scale(2 1)"/>"#,
            r#"<path d="M60 50A40 20 0 1 1 140 50A40 20 0 1 1 60 50Z" transform="rotate(30 100 50)"/>"#,
        ] {
            close(areas(&read(body))[0], want, 1.5);
        }
        // Rounded corners stay quarter arcs, also mirrored.
        let r = read(r#"<rect width="60" height="40" rx="8" transform="scale(-1 1)"/>"#);
        close(areas(&r)[0], 2400.0 - (4.0 - PI) * 64.0, 1e-6);
        assert_eq!(r.import.parts[0].shape.outer.verts.len(), 8);
        // Too small radii grow until the arc reaches its end.
        let r = read(r#"<path d="M0 0A1 1 0 0 1 20 0Z"/>"#);
        close(areas(&r)[0], PI * 50.0, 1e-6);
    }

    #[test]
    fn sizes_and_units() {
        let one = |head: &str| {
            let r = import(
                &format!(r#"<svg {head}><rect width="50" height="50"/></svg>"#),
                1.0,
            )
            .unwrap();
            (areas(&r)[0].sqrt(), r.sized, r.mm_scale)
        };
        for (head, side, sized) in [
            (
                r#"width="100mm" height="100mm" viewBox="0 0 100 100""#,
                50.0,
                true,
            ),
            (r#"width="10cm" viewBox="0 0 200 200""#, 25.0, true),
            (
                r#"width="2in" height="2in" viewBox="0 0 100 100""#,
                25.4,
                true,
            ),
            (
                r#"width="72pt" height="72pt" viewBox="0 0 50 50""#,
                25.4,
                true,
            ),
            // The page has another shape than the drawing: the smaller scale, as shown.
            (
                r#"width="100mm" height="50mm" viewBox="0 0 100 100""#,
                25.0,
                true,
            ),
            (r#"width="96" height="96" viewBox="0 0 50 50""#, 25.4, false),
            (
                r#"width="100%" height="100%" viewBox="0 0 96 96""#,
                50.0 * PX,
                false,
            ),
            (r#"width="96px" height="96px""#, 50.0 * PX, false),
            ("", 50.0 * PX, false),
        ] {
            let (a, s, k) = one(head);
            close(a, side, 1e-6);
            assert_eq!(s, sized, "{head}");
            // Its numbers as millimetres.
            assert_eq!(k.is_some(), !sized);
            if let Some(k) = k {
                close(a * k, 50.0, 1e-6);
            }
        }
        // Scaled by the operator.
        let r = import(&mm(r#"<circle cx="50" cy="50" r="10"/>"#), 2.5).unwrap();
        close(
            r.import.parts[0].shape.outer.circle_diameter().unwrap(),
            50.0,
            1e-9,
        );
    }

    #[test]
    fn styles_decide_what_is_drawn() {
        // Illustrator: classes; Inkscape: style attributes; a hidden layer; the paper.
        let r = read(
            r#"<style>/* a */ .cls-1{fill:none;stroke:#000} #weg,.cls-2{display:none}</style>
            <rect width="200" height="100" fill="white"/>
            <rect class="cls-1" x="10" y="10" width="50" height="50"/>
            <rect class="cls-2" x="70" y="10" width="50" height="50"/>
            <g id="weg"><rect x="70" y="10" width="50" height="50"/></g>
            <g style="display:none"><circle r="9"/></g>
            <circle cx="35" cy="35" r="5" style="fill:none;stroke:red"/>
            <rect x="130" y="10" width="50" height="50" style="fill:none;stroke:none"/>"#,
        );
        assert_eq!(r.import.parts.len(), 1);
        assert_eq!(r.import.parts[0].shape.holes.len(), 1);
        assert_eq!(
            r.import.warnings,
            vec!["Nicht geschnitten: 4 × ausgeblendet"]
        );
    }

    #[test]
    fn use_symbols_and_nested_pages() {
        let r = read(
            r##"<defs><rect id="q" width="10" height="10"/></defs>
            <symbol id="s" viewBox="0 0 2 2"><rect width="2" height="2"/></symbol>
            <use xlink:href="#q" x="5" y="5"/><use href="#q" transform="translate(50 5) scale(2)"/>
            <use href="#s" x="100" y="5" width="30" height="30"/>
            <svg x="150" y="5" width="40" height="40" viewBox="0 0 4 4"><rect width="4" height="4"/></svg>"##,
        );
        let mut a = areas(&r);
        a.sort_by(f64::total_cmp);
        for (a, b) in a.iter().zip([100.0, 400.0, 900.0, 1600.0]) {
            close(*a, b, 1e-6);
        }
        assert_eq!(a.len(), 4);
        // A loop of <use> ends with a message instead of never.
        assert!(import(&mm(r##"<g id="a"><use href="#a"/></g>"##), 1.0).is_err());
    }

    #[test]
    fn loose_lines_join_and_open_ones_are_named() {
        let r = read(
            r#"<g fill="none" stroke="black"><line x1="0" y1="0" x2="50" y2="0"/><path d="M50 0V30"/>
            <polyline points="50,30 0,30 0,0.05"/><path d="M80 0L120 40"/></g>"#,
        );
        close(areas(&r)[0], 1500.0, 2.0);
        assert_eq!((r.rest.spots.len(), r.rest.lines.len()), (1, 1));
        assert!(r.rest.notes[0].contains("Lücken"));
        // A gap in the lines of an icon is offered for repair, at the size it is read in.
        let icon = mm(r#"<path fill="none" stroke="black" d="M50 0H0V30H50V0.7"/>"#);
        assert!(import(&icon, 1.0).unwrap().import.parts.is_empty());
        let choice = Choice {
            repair: vec![0],
            ..Choice::default()
        };
        let r = import_choosing(&icon, 2.0, &choice).unwrap();
        close(areas(&r)[0], 6000.0, 2.0);
        assert!((r.rest.spots[0].size - 1.4).abs() < 1e-6);
        // Filled, an open path is closed as it looks.
        close(areas(&read(r#"<path d="M0 0H40V40"/>"#))[0], 800.0, 1e-6);
    }

    #[test]
    fn twins_count_once_and_overlaps_become_one() {
        let r = read(
            r#"<rect x="0" y="0" width="50" height="50"/><rect x="0" y="0" width="50" height="50" fill="none" stroke="black"/>"#,
        );
        assert!(r.import.parts.len() == 1 && r.import.parts[0].shape.holes.is_empty());

        // Away from the corner of the page, with curves, the second one drawn the other way round.
        let r = read(
            r#"<path d="M100 50C120 20 150 20 170 50V80H100Z"/><path fill="none" stroke="black" d="M100 80H170V50C150 20 120 20 100 50Z"/>"#,
        );
        assert!(r.import.parts.len() == 1 && r.import.parts[0].shape.holes.is_empty());
        // A line 2 mm inside is no twin but an opening.
        let r = read(
            r#"<circle cx="60" cy="60" r="20"/><circle cx="60" cy="60" r="18" fill="none" stroke="black"/>"#,
        );
        assert_eq!(r.import.parts[0].shape.holes.len(), 1);

        // Three filled bars in a row, and a frame with a bar over its opening.
        let r = read(
            r#"<rect x="0" y="0" width="30" height="10"/><rect x="50" y="0" width="30" height="10"/><rect x="20" y="0" width="40" height="10"/>
            <path fill-rule="evenodd" d="M100 0H160V60H100ZM110 10H150V50H110Z"/><rect x="125" y="-5" width="10" height="70"/>"#,
        );
        let a = areas(&r);
        assert_eq!(a.len(), 2, "{a:?}");
        assert!(a.iter().any(|a| (a - 800.0).abs() < 1e-6), "{a:?}");
        // Frame 2000, the bar over the opening 400, its two ends outside 100.
        assert!(a.iter().any(|a| (a - 2500.0).abs() < 1e-6), "{a:?}");
        assert!(r.import.parts.iter().any(|p| p.shape.holes.len() == 2));
        assert!(r.import.warnings[0].starts_with("Überlappende Formen"));

        // An arrow and a bar in one path that meet in a point: two parts.
        let r = read(r#"<path d="M20 20L12 12H28ZM20 20H2V22H38V20Z"/>"#);
        assert_eq!(areas(&r).len(), 2, "{:?}", r.import.warnings);
        assert!(r.import.warnings.is_empty());
        // The fill rule: inside, the same way round, there is no edge; the other way round a hole.
        let hole = |d: &str| {
            read(&format!(r#"<path d="M0 0H40V40H0Z{d}"/>"#))
                .import
                .parts[0]
                .shape
                .holes
                .len()
        };
        assert_eq!(hole("M10 10H30V30H10Z"), 0);
        assert_eq!(hole("M10 10V30H30V10Z"), 1);
        assert_eq!(hole(r#"M10 10H30V30H10Z" fill-rule="evenodd"#), 1);
        // Circles keep their way round.
        assert_eq!(hole("M30 20A10 10 0 0 1 10 20A10 10 0 0 1 30 20Z"), 0);
        assert_eq!(hole("M30 20A10 10 0 0 0 10 20A10 10 0 0 0 30 20Z"), 1);
        // Two that share an edge are one.
        let r = read(r#"<rect width="20" height="10"/><rect x="20" width="20" height="10"/>"#);
        assert_eq!(areas(&r).len(), 1);
        close(areas(&r)[0], 400.0, 1e-6);
        // One path of two that share a piece of an edge, too.
        let r = read(r#"<path d="M0 0H20V10H0ZM20 3H40V7H20Z"/>"#);
        assert_eq!(areas(&r).len(), 1);
        close(areas(&r)[0], 280.0, 1e-6);

        // Lines that cross say nothing about what is meant: the smaller one goes, with a word.
        let r = read(
            r#"<g fill="none" stroke="black"><rect width="50" height="50"/><circle cx="50" cy="25" r="5"/></g>"#,
        );
        close(areas(&r)[0], 2500.0, 1e-6);
        assert!(r.import.warnings[0].contains("überschneidet"));
    }

    /// Counted row by row from the bottom left, whatever the height of the parts in a row.
    #[test]
    fn parts_are_counted_in_rows() {
        let r = read(
            r#"<circle cx="20" cy="20" r="10"/><rect x="40" y="16" width="20" height="8"/><circle cx="80" cy="20" r="12"/>
            <rect x="10" y="56" width="20" height="8"/><circle cx="50" cy="60" r="12"/><circle cx="80" cy="60" r="10"/>"#,
        );
        let at: Vec<f64> = r.import.parts.iter().map(|p| p.x.round()).collect();
        assert_eq!(at, [10.0, 38.0, 70.0, 10.0, 40.0, 68.0]);
    }

    #[test]
    fn refuses_what_it_cannot_read() {
        for t in [
            "",
            "G0 X0",
            "<html/>",
            "<svg",
            "<svg/>",
            &mm("<text>Hallo</text>"),
        ] {
            assert!(import(t, 1.0).is_err(), "{t}");
        }
        assert!(
            import(&mm("<text>Hallo</text>"), 1.0)
                .unwrap_err()
                .contains("Text")
        );
        assert!(import(&mm(r#"<rect width="9" height="9"/>"#), f64::NAN).is_err());
        // Numbers from a damaged file are left out, and quickly.
        let t = std::time::Instant::now();
        for d in [
            "M9 4a-1e308 2 0 0 0-2 2v12z",
            "M0 0C1e200 0 1e200 9 0 9Z",
            "M0 0H1e12V9H0Z",
        ] {
            let r = read(&format!(r#"<rect width="9" height="9"/><path d="{d}"/>"#));
            assert_eq!(r.import.parts.len(), 1, "{d}");
            assert!(r.import.warnings[0].contains("nur zum Teil"), "{d}");
        }
        assert!(t.elapsed().as_millis() < 1000);
        // Path data that breaks off counts up to there.
        let r = read(r#"<path d="M0 0H20V20H0Z M50 50 L"/>"#);
        assert!(r.import.warnings[0].contains("nur zum Teil"));
        // Entities, as Illustrator has them, and many small shapes.
        let t = r#"<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY n "http://www.w3.org/2000/svg">]><svg xmlns="&n;" width="9mm" height="9mm" viewBox="0 0 9 9"><rect width="9" height="9"/></svg>"#;
        assert_eq!(import(t, 1.0).unwrap().import.parts.len(), 1);
    }

    /// Whatever is drawn, the plan cuts it without a complaint about the outline, and in both
    /// languages the import has something to say.
    #[test]
    fn a_drawing_with_curves_can_be_cut() {
        let r = read(
            r#"<path fill-rule="evenodd" d="M20 0H180A20 20 0 0 1 200 20V80A20 20 0 0 1 180 100H20A20 20 0 0 1 0 80V20A20 20 0 0 1 20 0Z
            M100 85C70 62 60 52 60 38A20 20 0 0 1 100 32A20 20 0 0 1 140 38C140 52 130 62 100 85Z"/>"#,
        );
        let p = &r.import.parts[0];
        assert_eq!(p.shape.holes.len(), 1);
        let cut = table::builtin()
            .into_iter()
            .find(|c| (c.thickness - 3.0).abs() < 1e-9)
            .unwrap();
        let parts = [Placement {
            shape: p.shape.clone(),
            x: 20.0,
            y: 20.0,
            rot: 0.0,
            name: "Herz".into(),
        }];
        let plan = plan(&parts, &cut, &CamOptions::default());
        assert_eq!(plan.toolpaths.len(), 2);
        assert!(plan.warnings.is_empty(), "{:?}", plan.warnings);
    }

    #[test]
    fn a_large_drawing_is_read_in_reasonable_time() {
        let body: String = (0..2000)
            .map(|i| {
                format!(
                    r#"<path d="M{x} {y}c1 0 2 1 2 2s-1 2-2 2-2-1-2-2 1-2 2-2z"/>"#,
                    x = i % 50 * 5,
                    y = i / 50 * 5
                )
            })
            .collect();
        let t = std::time::Instant::now();
        assert_eq!(read(&body).import.parts.len(), 2000);
        assert!(t.elapsed().as_secs() < 20, "{:?}", t.elapsed());
        eprintln!("2000 Formen in {:?}", t.elapsed());
        assert!(import(&mm(&body.repeat(2).replacen("M0 0", "M900 900", 1)), 1.0).is_err());
    }
}
