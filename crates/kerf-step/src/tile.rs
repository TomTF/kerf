//! A face as triangles. Its rim comes as points in space that its neighbours use too, so the
//! triangles of a whole body close. A flat face is left to `i_triangle`. A bent one is cut along
//! its parameter `u` into strips so narrow that each can be taken as straight: in every strip the
//! pieces of the rim lie above each other, and between two of them is the face or is not.

use crate::curve::between;
use crate::surface::{Area, Span};
use i_triangle::float::triangulatable::Triangulatable;
use kerf_cam::model::V3;
use std::collections::HashMap;

/// More steps than this no face has; a file can say anything.
const MANY: f64 = 5000.0;

/// A piece of the rim over a strip or more, `u` rising.
#[derive(Clone, Copy)]
struct Piece {
    u: [f64; 2],
    v: [f64; 2],
    p: [V3; 2],
    /// The face begins above it; else below it.
    opens: bool,
}

impl Piece {
    fn at(&self, u: f64) -> (f64, V3) {
        let k = (u - self.u[0]) / (self.u[1] - self.u[0]);
        let k = k.clamp(0.0, 1.0);
        let v = self.v[0] + (self.v[1] - self.v[0]) * k;
        (v, between(self.p[0], self.p[1], k))
    }
}

/// The triangles of a face with these rims, each closed without its first point again, the face at
/// their left; `along`: seen from the outside of the surface, else from the other side.
/// The triangles are counter-clockwise seen from its outside.
pub fn tiles(area: &Area, along: bool, rims: &[Vec<V3>]) -> Vec<[V3; 3]> {
    match area {
        Area::Plane(_) => flat(area, rims),
        _ => bent(area, along, rims),
    }
}

fn turns(r: &[[f64; 2]]) -> f64 {
    let n = r.len();
    let twice = |i: usize| {
        let (a, b) = (r[i], r[(i + 1) % n]);
        a[0] * b[1] - b[0] * a[1]
    };
    (0..n).map(twice).sum::<f64>() / 2.0
}

fn flat(area: &Area, rims: &[Vec<V3>]) -> Vec<[V3; 3]> {
    let mut rings: Vec<Vec<[f64; 2]>> = (rims.iter())
        .map(|r| r.iter().map(|p| area.place(*p, None).0).collect())
        .collect();
    if rings
        .iter()
        .flatten()
        .flatten()
        .any(|c| c.is_nan() || c.abs() > 1e8)
    {
        return vec![];
    }
    let size: Vec<f64> = rings.iter().map(|r| turns(r)).collect();
    let outer = (0..rings.len()).max_by(|a, b| size[*a].abs().total_cmp(&size[*b].abs()));
    for (i, r) in rings.iter_mut().enumerate() {
        if (size[i] > 0.0) != (Some(i) == outer) {
            r.reverse();
        }
    }
    // Back to the very points of the rim, which the neighbours have as well.
    let key = |p: [f64; 2]| p.map(|c| (c * 1e4).round() as i64);
    let mut known: HashMap<[i64; 2], V3> = HashMap::new();
    for p in rims.iter().flatten() {
        let [x, y] = key(area.place(*p, None).0);
        for (i, j) in (-1..=1).flat_map(|i| (-1..=1).map(move |j| (i, j))) {
            known.entry([x + i, y + j]).or_insert(*p);
        }
    }
    let t = rings.as_slice().triangulate().to_triangulation::<u32>();
    let at = |i: &u32| {
        let p = t.points[*i as usize];
        known.get(&key(p)).copied().unwrap_or(area.at(p[0], p[1]))
    };
    let mut out: Vec<[V3; 3]> = (t.indices.as_chunks::<3>().0.iter())
        .map(|c| [at(&c[0]), at(&c[1]), at(&c[2])])
        .collect();
    let first = t.indices.get(..3).map(|c| {
        let ring: Vec<[f64; 2]> = c.iter().map(|i| t.points[*i as usize]).collect();
        turns(&ring)
    });
    if first.is_some_and(|a| a < 0.0) {
        out.iter_mut().for_each(|t| t.swap(1, 2));
    }
    out
}

/// The same angle, or place on a closed spline, nearest to `to`.
fn near(x: f64, to: f64, period: Option<f64>) -> f64 {
    period.map_or(x, |p| x + ((to - x) / p).round() * p)
}

/// The rim over the parameters, going on where it goes round.
fn unrolled(area: &Area, spans: &[Span; 2], rim: &[V3]) -> Vec<([f64; 2], V3)> {
    let mut out: Vec<([f64; 2], V3)> = vec![];
    let mut tips = vec![];
    for p in rim.iter().chain(rim.first()) {
        let last = out.last().map(|q| q.0);
        let (mut q, tip) = area.place(*p, last);
        if let Some(l) = last {
            q = [0, 1].map(|k| near(q[k], l[k], spans[k].period()));
        }
        if tip {
            tips.push(out.len());
        }
        out.push((q, *p));
    }
    // At a tip it comes in with one `u` and leaves with another: there it goes along the tip.
    for i in tips.into_iter().rev() {
        let (q, p) = out[i];
        let before = i.checked_sub(1).map(|j| out[j].0[0]);
        let after = out
            .get(i + 1)
            .map(|o| near(o.0[0], before.unwrap_or(o.0[0]), spans[0].period()));
        let u = before.or(after).unwrap_or(q[0]);
        out[i].0[0] = u;
        if let Some(a) = after.filter(|a| (a - u).abs() > 1e-9) {
            out.insert(i + 1, ([a, q[1]], p));
        }
    }
    out
}

fn bent(area: &Area, along: bool, rims: &[Vec<V3>]) -> Vec<[V3; 3]> {
    let spans = area.spans();
    let [su, sv] = &spans;
    let rims: Vec<Vec<([f64; 2], V3)>> = (rims.iter().filter(|r| r.len() > 1))
        .map(|r| unrolled(area, &spans, r))
        .collect();
    // Where to look: once round, or as far as the rim goes.
    let us = || rims.iter().flatten().map(|p| p.0[0]);
    let least = us().fold(f64::INFINITY, f64::min);
    let (lo, hi) = match (su.period(), su.range) {
        (Some(p), Some((a, _))) => {
            let from = if least.is_finite() { least } else { a };
            (from, from + p)
        }
        (_, Some(r)) if rims.is_empty() => r,
        _ => (least, us().fold(f64::NEG_INFINITY, f64::max)),
    };
    if !(lo.is_finite() && hi.is_finite() && hi > lo) {
        return vec![];
    }
    let tiny = (hi - lo) * 1e-9;
    let mut pieces: Vec<Piece> = vec![];
    let mut turned = 0.0;
    for r in &rims {
        for w in r.windows(2) {
            let ((a, p), (b, q)) = (w[0], w[1]);
            turned += (a[0] * b[1] - b[0] * a[1]) / 2.0;
            if (b[0] - a[0]).abs() <= tiny {
                continue;
            }
            let rises = b[0] > a[0];
            let (u, v, p) = if rises {
                ([a[0], b[0]], [a[1], b[1]], [p, q])
            } else {
                ([b[0], a[0]], [b[1], a[1]], [q, p])
            };
            let whole = Piece {
                u,
                v,
                p,
                opens: rises == along,
            };
            // Once round it is there again.
            for k in su.period().map_or(0..=0, |_| -2..=2) {
                let by = f64::from(k) * su.period().unwrap_or(0.0);
                let u = whole.u.map(|u| u + by);
                if u[1] > lo + tiny && u[0] < hi - tiny {
                    pieces.push(Piece { u, ..whole });
                }
            }
        }
    }
    let mut lines: Vec<f64> = (pieces.iter().flat_map(|p| p.u))
        .chain(su.stops.iter().copied())
        .filter(|u| *u > lo + tiny && *u < hi - tiny)
        .chain([lo, hi])
        .collect();
    lines.sort_by(f64::total_cmp);
    lines.dedup_by(|b, a| *b - *a <= tiny * 10.0);
    // Nothing of the rim over a strip: then all of the face is there, or nothing. A rim that only
    // cuts something out goes the other way round.
    let everywhere = rims.is_empty() || (turned < 0.0) == along;
    let mut out = vec![];
    for w in lines.windows(2) {
        let n = ((w[1] - w[0]) / su.step - 1e-6).ceil().clamp(1.0, MANY) as usize;
        for i in 0..n {
            let line = |i: usize| w[0] + (w[1] - w[0]) * i as f64 / n as f64;
            let (a, b) = (line(i), if i + 1 == n { w[1] } else { line(i + 1) });
            strip(area, sv, &pieces, [a, b], everywhere, &mut out);
        }
    }
    out
}

/// One end of the face in a strip: `v` and the place at its left and at its right.
type End = [(f64, V3); 2];

fn strip(
    area: &Area,
    sv: &Span,
    pieces: &[Piece],
    [a, b]: [f64; 2],
    everywhere: bool,
    out: &mut Vec<[V3; 3]>,
) {
    let m = (a + b) / 2.0;
    let mut over: Vec<(f64, bool, End)> = (pieces.iter())
        .filter(|p| p.u[0] < m && p.u[1] > m)
        .map(|p| (p.at(m).0, p.opens, [p.at(a), p.at(b)]))
        .collect();
    let edge = |v: f64| -> End { [(v, area.at(a, v)), (v, area.at(b, v))] };
    if let Some(p) = sv.period() {
        let from = sv.range.map_or(0.0, |r| r.0);
        for o in &mut over {
            let by = ((o.0 - from) / p).floor() * p;
            o.0 -= by;
            o.2 = o.2.map(|(v, q)| (v - by, q));
        }
        over.sort_by(|a, b| a.0.total_cmp(&b.0));
        if over.is_empty() && everywhere {
            fill(area, sv, [a, b], edge(from), edge(from + p), out);
        }
        for (i, o) in over.iter().enumerate().filter(|(_, o)| o.1) {
            let n = over.len();
            if let Some(k) = (1..=n).find(|k| !over[(i + k) % n].1) {
                let end = over[(i + k) % n].2;
                let by = if i + k >= n { p } else { 0.0 };
                fill(area, sv, [a, b], o.2, end.map(|(v, q)| (v + by, q)), out);
            }
        }
        return;
    }
    over.sort_by(|a, b| a.0.total_cmp(&b.0));
    let limit = |v: Option<f64>| v.filter(|v| v.is_finite()).map(edge);
    let (bottom, top) = (limit(sv.range.map(|r| r.0)), limit(sv.range.map(|r| r.1)));
    if over.is_empty() {
        if let (true, Some(l), Some(h)) = (everywhere, bottom, top) {
            fill(area, sv, [a, b], l, h, out);
        }
        return;
    }
    // In turns it begins and ends; if the file does not keep to that, two and two belong together.
    let in_turns = over.windows(2).all(|w| w[0].1 != w[1].1);
    if !in_turns || (over.len().is_multiple_of(2) && bottom.is_none() && top.is_none()) {
        for w in over.as_chunks::<2>().0 {
            fill(area, sv, [a, b], w[0].2, w[1].2, out);
        }
        return;
    }
    let mut open = if over[0].1 { None } else { bottom };
    for (_, opens, end) in over {
        if opens {
            open = Some(end);
        } else if let Some(from) = open.take() {
            fill(area, sv, [a, b], from, end, out);
        }
    }
    if let (Some(from), Some(top)) = (open, top) {
        fill(area, sv, [a, b], from, top, out);
    }
}

/// The face between two ends of a strip, going up in steps where it bends that way too.
fn fill(area: &Area, sv: &Span, us: [f64; 2], from: End, to: End, out: &mut Vec<[V3; 3]>) {
    let side = |k: usize| -> Vec<(f64, V3)> {
        let ((lo, p), (hi, q)) = (from[k], to[k]);
        let mut chain = vec![(lo, p)];
        if sv.step.is_finite() && hi > lo && hi - lo < MANY * sv.step {
            // The same places in every strip, so they fit together.
            let first = sv.range.map_or(0.0, |r| r.0);
            let step = sv.period().map_or(sv.step, |p| p / (p / sv.step).ceil());
            let grid = (((lo - first) / step).floor() as i64 + 1..)
                .map(|i| first + i as f64 * step)
                .take_while(|v| *v < hi);
            let mut inner: Vec<f64> = grid.collect();
            inner.extend(sv.stops.iter().filter(|s| **s > lo && **s < hi));
            inner.sort_by(f64::total_cmp);
            let gap = 0.05 * step;
            inner.retain(|v| v - lo > gap && hi - v > gap);
            chain.extend(inner.into_iter().map(|v| (v, area.at(us[k], v))));
        }
        chain.push((hi, q));
        chain
    };
    let (l, r) = (side(0), side(1));
    let (mut i, mut j) = (0, 0);
    while i + 1 < l.len() || j + 1 < r.len() {
        // The side that is behind goes on, measured by how far each has come.
        let come = |s: &[(f64, V3)], k: usize| {
            let (lo, hi) = (s[0].0, s[s.len() - 1].0);
            (s[k].0 - lo) / (hi - lo).max(1e-12)
        };
        let left = j + 1 >= r.len() || (i + 1 < l.len() && come(&l, i + 1) <= come(&r, j + 1));
        if left {
            out.push([l[i].1, r[j].1, l[i + 1].1]);
            i += 1;
        } else {
            out.push([l[i].1, r[j].1, r[j + 1].1]);
            j += 1;
        }
    }
}
