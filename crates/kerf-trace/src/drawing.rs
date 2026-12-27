//! Lines drawn by hand on the sheet: here the middle of a stroke is the edge, not one of its sides.
//!
//! The strokes are thinned to their middle. Ends that nearly meet are joined, what then goes round
//! something is an edge; tails and strokes that go round nothing are left out.

use crate::P2;
use crate::camera::Fit;
use crate::cut::distance;
use crate::marks::{Mark, cross, dist2, sub};
use crate::outline::{Field, Found, Loop, Weak, area, walk, within};
use crate::picture::{Plane, areas, border};
use crate::sheet;

/// How much darker than the paper around it a stroke is, and the least for a faint pencil.
const DARK: [f64; 2] = [0.09, 0.05];
/// A stroke may be torn so far (mm): grown together before anything else.
const TORN: f64 = 0.7;
/// Ends no further apart than this are joined (mm); a gap up to `STILL` is not worth a word.
const GAP: f64 = 12.0;
const STILL: f64 = 2.5;
/// Ends that ran past each other lie no further apart than this (mm).
const PAST: f64 = 4.0;
/// Shorter than this a tail or a stroke is a slip of the pen (mm).
const SLIP: f64 = 10.0;
/// Nothing smaller is meant to be cut (mm²).
const LEAST: f64 = 6.0;
/// Paper beyond the outside of the marks that may be drawn on (mm). The nearest edge of an A4 sheet
/// is 8 mm away, and nearer where the sheet curls.
const RIM: f64 = 4.0;
/// Around a mark nothing is looked at: this much where it was seen, and where it was not (mm).
const SEEN: f64 = 1.0;
const HIDDEN: f64 = 3.0;
/// A stroke that keeps this near to one mark is the print, not the pen (mm).
const PRINT: f64 = 3.0;

/// A picture of strokes one pixel wide.
struct Thin {
    w: usize,
    on: Vec<bool>,
}

impl Thin {
    /// The eight neighbours of a pixel, in turn.
    fn round(&self, k: usize) -> [usize; 8] {
        let w = self.w;
        [
            k - w,
            k - w + 1,
            k + 1,
            k + w + 1,
            k + w,
            k + w - 1,
            k - 1,
            k - w - 1,
        ]
    }
    /// How many neighbours are on, and how often it changes from off to on around the pixel.
    fn count(&self, k: usize) -> (usize, usize) {
        let v = self.round(k).map(|i| self.on[i]);
        let n = v.iter().filter(|x| **x).count();
        (n, (0..8).filter(|i| !v[*i] && v[(i + 1) % 8]).count())
    }

    /// Down to one pixel from all sides (Zhang and Suen). Nothing on the rim of the picture is on.
    fn of(w: usize, on: Vec<bool>) -> Thin {
        let mut t = Thin { w, on };
        let mut left: Vec<usize> = (0..t.on.len()).filter(|k| t.on[*k]).collect();
        loop {
            let before = left.len();
            for step in 0..2 {
                let gone: Vec<usize> = left
                    .iter()
                    .copied()
                    .filter(|&k| {
                        let (n, a) = t.count(k);
                        let [up, _, right, _, down, _, left, _] = t.round(k).map(|i| t.on[i]);
                        let side = if step == 0 {
                            !(up && right && down) && !(right && down && left)
                        } else {
                            !(up && right && left) && !(up && down && left)
                        };
                        (2..=6).contains(&n) && a == 1 && side
                    })
                    .collect();
                for k in gone {
                    t.on[k] = false;
                }
                left.retain(|k| t.on[*k]);
            }
            if left.len() == before {
                return t;
            }
        }
    }

    fn is_end(&self, k: usize) -> bool {
        self.on[k] && matches!(self.count(k), (1, _) | (2, 1))
    }

    /// From an end along its stroke until it forks, at most `most` pixels.
    fn tail(&self, end: usize, most: usize) -> (Vec<usize>, bool) {
        let mut out = vec![end];
        let mut at = end;
        loop {
            let next: Vec<usize> = self
                .round(at)
                .into_iter()
                .filter(|i| self.on[*i] && !out[out.len().saturating_sub(4)..].contains(i))
                .collect();
            // Beside each other they are one way on; apart it forks.
            let w = self.w as i64;
            let beside = |a: usize, b: usize| {
                let d = (a as i64 - b as i64).abs();
                d == 1 || d == w
            };
            match next[..] {
                [] => return (out, false),
                [one] => at = one,
                [a, b] if beside(a, b) => {
                    // The nearer one first: straight, not across.
                    let d = (a as i64 - at as i64).abs();
                    at = if d == 1 || d == w { a } else { b };
                }
                _ => return (out, true),
            }
            out.push(at);
            if out.len() >= most {
                return (out, false);
            }
        }
    }

    /// Two lines that meet at a corner may hold a speck of paper between them, up to so many
    /// pixels: with that filled in they are one line up to the very corner.
    fn filled(self, most: usize) -> Thin {
        let (w, h) = (self.w, self.on.len() / self.w);
        let ground = areas(w, h, |k| !self.on[k]);
        let (label, strokes) = self.strokes();
        let speck: Vec<bool> = ground
            .list
            .iter()
            .enumerate()
            .map(|(i, a)| {
                if a.n > most || a.x0 == 0 || a.y0 == 0 {
                    return false;
                }
                // A small ring on its own is no corner.
                let first = (a.x0..=a.x1)
                    .map(|x| a.y0 * w + x)
                    .find(|k| ground.label[*k] == i as u32 + 1);
                let round = 2 * (a.x1 - a.x0 + a.y1 - a.y0 + 4);
                first.is_some_and(|k| {
                    let of = label[k - w] as usize;
                    of > 0 && strokes[of - 1].len() > 2 * round
                })
            })
            .collect();
        if !speck.contains(&true) {
            return self;
        }
        let on = (0..w * h)
            .map(|k| self.on[k] || speck[ground.label[k] as usize - 1])
            .collect();
        Thin::of(w, on)
    }

    /// Takes away side shoots up to so many pixels. The blunt end of a stroke splits in two, and
    /// would be no end any more.
    fn trim(&mut self, most: usize) {
        let mut shoots: Vec<(usize, usize)> = (0..self.on.len())
            .filter(|k| self.is_end(*k))
            .map(|k| (self.tail(k, most + 2), k))
            .filter(|((_, forks), _)| *forks)
            .map(|((tail, _), k)| (tail.len(), k))
            .collect();
        shoots.sort_unstable();
        for (_, k) in shoots {
            // With its neighbour gone the longer one is the stroke itself.
            if !self.is_end(k) {
                continue;
            }
            let (tail, forks) = self.tail(k, most + 2);
            if forks {
                for i in &tail[..tail.len() - 1] {
                    self.on[*i] = false;
                }
            }
        }
    }

    /// Takes away everything that ends somewhere: what is left goes round.
    fn rings(&self) -> Thin {
        let mut t = Thin {
            w: self.w,
            on: self.on.clone(),
        };
        let loose = |t: &Thin, k: usize| t.on[k] && (t.count(k).0 == 0 || t.count(k).1 == 1);
        let mut stack: Vec<usize> = (0..t.on.len()).filter(|k| t.is_end(*k)).collect();
        while let Some(k) = stack.pop() {
            if !loose(&t, k) {
                continue;
            }
            t.on[k] = false;
            stack.extend(t.round(k).into_iter().filter(|i| t.on[*i]));
        }
        t
    }

    /// Strokes that hang together: a number for each pixel (from 1), and the pixels of each.
    fn strokes(&self) -> (Vec<u32>, Vec<Vec<usize>>) {
        let mut label = vec![0u32; self.on.len()];
        let mut list: Vec<Vec<usize>> = Vec::new();
        for s in 0..self.on.len() {
            if !self.on[s] || label[s] != 0 {
                continue;
            }
            let id = list.len() as u32 + 1;
            label[s] = id;
            let mut own = vec![s];
            let mut next = 0;
            while next < own.len() {
                for i in self.round(own[next]) {
                    if self.on[i] && label[i] == 0 {
                        label[i] = id;
                        own.push(i);
                    }
                }
                next += 1;
            }
            list.push(own);
        }
        (label, list)
    }

    /// A line between two pixels, no gap at its corners.
    fn link(&mut self, a: usize, b: usize) {
        let w = self.w as i64;
        let (a, b) = (a as i64, b as i64);
        let (x, y) = (a % w, a / w);
        let (dx, dy) = (b % w - x, b / w - y);
        let n = dx.abs().max(dy.abs()).max(1);
        for i in 0..=n {
            let k = (y + (dy * i + dy.signum() * n / 2) / n) * w
                + x
                + (dx * i + dx.signum() * n / 2) / n;
            self.on[k as usize] = true;
        }
    }
}

pub(crate) fn lines(fit: &Fit, marks: &[Mark], field: &Field, fine: f64, wider: i32) -> Found {
    let covers = covers(fit, marks);
    let mut out = at_level(fit, &covers, field, fine, DARK[0] * 0.8f64.powi(wider));
    if out.loops.is_empty() {
        out = at_level(fit, &covers, field, fine, DARK[1] * 0.8f64.powi(wider));
    }
    out
}

fn at_level(fit: &Fit, covers: &[Cover], field: &Field, fine: f64, level: f64) -> Found {
    let (w, h, step) = (field.w, field.h, field.step);
    let place = |k: usize| -> P2 {
        [
            field.lo[0] + ((k % w) as f64 + 0.5) * step,
            field.lo[1] + ((k / w) as f64 + 0.5) * step,
        ]
    };
    let paper = on_paper(fit, covers, field);
    let near = Plane {
        w,
        h,
        v: (0..w * h)
            .map(|k| if paper[k] { field.off[k].max(0.0) } else { 0.0 })
            .collect(),
    }
    .mean((5.0 / step) as usize);
    let dark: Vec<f32> = (0..w * h)
        .map(|k| {
            let is = paper[k] && f64::from(field.off[k] - near.v[k]) > level;
            f32::from(u8::from(is))
        })
        .collect();
    let grown = Plane { w, h, v: dark }.mean((TORN / 2.0 / step).ceil().max(1.0) as usize);
    let ink: Vec<bool> = (0..w * h)
        .map(|k| {
            let (x, y) = (k % w, k / w);
            grown.v[k] > 1e-4 && x > 1 && y > 1 && x + 2 < w && y + 2 < h
        })
        .collect();
    let deep = distance(w, h, |k| !ink[k]);
    let mut thin = Thin::of(w, ink);

    // Half the width of the strokes, grown as they are here.
    let mut half: Vec<u16> = (0..w * h)
        .filter(|k| thin.on[*k])
        .map(|k| deep[k])
        .collect();
    if half.is_empty() {
        return Found {
            loops: Vec::new(),
            level,
            fine,
            open: Vec::new(),
        };
    }
    half.sort_unstable();
    let half = f64::from(half[half.len() / 2]) / 3.0 * step;

    thin = thin.filled((LEAST / step / step) as usize);
    thin.trim((half * 1.3 / step) as usize);
    let gaps = join(&mut thin, step, half, &place);
    let rings = thin.rings();
    let (label, strokes) = thin.strokes();

    // Strokes that go round nothing, and long tails: along the longest way from an end.
    // The sheet's own edge and shadow lie outside of all marks.
    let printed = |own: &[usize]| {
        own.iter().all(|k| on_words(fit, place(*k)))
            || own.iter().all(|k| !among_marks(fit, place(*k)))
            || covers
                .iter()
                .any(|b| own.iter().all(|k| b.near(fit, place(*k), PRINT)))
    };
    let mut tails: Vec<Vec<usize>> = vec![Vec::new(); strokes.len()];
    for end in (0..w * h).filter(|k| thin.is_end(*k)) {
        let (tail, _) = thin.tail(end, w + h);
        let own = &mut tails[label[end] as usize - 1];
        if tail.len() > own.len() {
            *own = tail;
        }
    }
    let mut open = Vec::new();
    let closed = go_round(&rings, &label, strokes.len(), step);
    for ((own, tail), goes_round) in strokes.iter().zip(&tails).zip(closed) {
        let wide = reach(own, w) as f64 * step;
        let long = tail.len() as f64 * step;
        if (long >= SLIP || !goes_round && wide > SLIP * 1.5) && !printed(own) {
            open.push(tail.iter().map(|k| place(*k)).collect());
        }
    }

    let mut found: Vec<(Vec<P2>, f64)> = rings
        .strokes()
        .1
        .iter()
        .flat_map(|own| outside(own, w, step, field.lo))
        .map(|ring| {
            let ring: Vec<P2> = walk(&ring)
                .iter()
                // The border goes along the outside of the pixels, half a one off their middle.
                .map(|(p, out)| [p[0] - out[0] * step / 2.0, p[1] - out[1] * step / 2.0])
                .collect();
            let ring = pointed(ring, half, &|p| {
                field
                    .cell(p)
                    .map_or(0.0, |k| f64::from(deep[k]) / 3.0 * step)
            });
            let a = area(&ring).abs();
            (ring, a)
        })
        .filter(|r| r.1 > LEAST && r.0.len() > 20)
        .collect();
    found.sort_by(|a, b| b.1.total_cmp(&a.1));

    let loops = found
        .iter()
        .enumerate()
        .map(|(i, (ring, _))| {
            // Inside another line it is a hole, inside two of them a part again.
            let depth = found[..i].iter().filter(|o| within(ring[0], &o.0)).count();
            let weak = gaps
                .iter()
                .filter(|g| ring.iter().any(|p| dist2(*p, g.mid) < 1.0))
                .copied()
                .collect();
            Loop {
                pts: ring.clone(),
                hole: depth % 2 == 1,
                weak,
            }
        })
        .collect();
    Found {
        loops,
        level,
        fine,
        open,
    }
}

/// What a mark covers, in the directions of its sheet.
struct Cover {
    at: [f64; 3],
    lo: P2,
    hi: P2,
}

impl Cover {
    fn near(&self, fit: &Fit, p: P2, far: f64) -> bool {
        let q = on_sheet(fit, &self.at, p);
        (0..2).all(|i| q[i] > self.lo[i] - far && q[i] < self.hi[i] + far)
    }
}

/// All marks of the sheets. A sheet is never quite flat: a mark covers the place where it was seen
/// as well as the one where it should be.
fn covers(fit: &Fit, marks: &[Mark]) -> Vec<Cover> {
    let mut out = Vec::new();
    for (id, at) in &fit.sheets {
        for i in 0..sheet::MARKS {
            let c = sheet::place(i);
            let (mut lo, mut hi) = (c, c.map(|v| v + sheet::MARK));
            let seen = marks.iter().find(|m| m.sheet == *id && m.index == i);
            let corners = seen.iter().flat_map(|m| m.corners);
            for p in corners.filter_map(|q| fit.camera.on_table(q)) {
                let q = on_sheet(fit, at, p);
                // Further off it was misread.
                if (0..2).all(|k| q[k] > c[k] - 6.0 && q[k] < c[k] + sheet::MARK + 6.0) {
                    for k in 0..2 {
                        lo[k] = lo[k].min(q[k]);
                        hi[k] = hi[k].max(q[k]);
                    }
                }
            }
            let more = if seen.is_some() { SEEN } else { HIDDEN };
            out.push(Cover {
                at: *at,
                lo: lo.map(|v| v - more),
                hi: hi.map(|v| v + more),
            });
        }
    }
    out
}

/// Whether a place lies within the outside of a sheet's marks.
fn among_marks(fit: &Fit, p: P2) -> bool {
    fit.sheets.iter().any(|s| {
        let q = on_sheet(fit, &s.1, p);
        q[0] > 0.0 && q[0] < sheet::WIDTH && q[1] > 0.0 && q[1] < sheet::HEIGHT
    })
}

/// Where on the table strokes are looked for: on the sheets, not on their marks.
fn on_paper(fit: &Fit, covers: &[Cover], field: &Field) -> Vec<bool> {
    let (w, h, step) = (field.w, field.h, field.step);
    let (mut lo, mut hi) = ([f64::MAX; 2], [f64::MIN; 2]);
    for s in &fit.sheets {
        for c in [
            [0.0, 0.0],
            [sheet::WIDTH, 0.0],
            [sheet::WIDTH, sheet::HEIGHT],
            [0.0, sheet::HEIGHT],
        ] {
            let q = fit.put(&s.1, c);
            for i in 0..2 {
                lo[i] = lo[i].min(q[i] - RIM);
                hi[i] = hi[i].max(q[i] + RIM);
            }
        }
    }
    let mut out: Vec<bool> = (0..w * h)
        .map(|k| {
            let p = [
                field.lo[0] + ((k % w) as f64 + 0.5) * step,
                field.lo[1] + ((k / w) as f64 + 0.5) * step,
            ];
            field.off[k] >= 0.0 && (0..2).all(|i| p[i] > lo[i] && p[i] < hi[i])
        })
        .collect();
    for b in covers {
        let mid = [0, 1].map(|i| (b.lo[i] + b.hi[i]) / 2.0);
        let m = fit.put(&b.at, mid);
        let far = sheet::MARK * 1.5;
        let cell =
            |v: f64, i: usize, n: usize| (((v - field.lo[i]) / step).max(0.0) as usize).min(n);
        for y in cell(m[1] - far, 1, h)..cell(m[1] + far, 1, h) {
            for x in cell(m[0] - far, 0, w)..cell(m[0] + far, 0, w) {
                let p = [
                    field.lo[0] + (x as f64 + 0.5) * step,
                    field.lo[1] + (y as f64 + 0.5) * step,
                ];
                if b.near(fit, p, 0.0) {
                    out[y * w + x] = false;
                }
            }
        }
    }
    out
}

/// A place on the table in the directions of a sheet.
fn on_sheet(fit: &Fit, at: &[f64; 3], p: P2) -> P2 {
    let (sin, cos) = at[2].sin_cos();
    let d = [p[0] - at[0], p[1] - at[1]];
    [
        (d[0] * cos + d[1] * sin) / fit.scale,
        (-d[0] * sin + d[1] * cos) / fit.scale,
    ]
}

/// Whether a place lies where the sheet's own words are printed (ui/src/lib/photo/print.ts).
fn on_words(fit: &Fit, p: P2) -> bool {
    fit.sheets.iter().any(|s| {
        let q = on_sheet(fit, &s.1, p);
        let side = (q[0] - sheet::WIDTH / 2.0).abs() - sheet::WIDTH / 8.6;
        (3.0..14.0).contains(&q[1]) && side.abs() < (sheet::WIDTH - sheet::MARK) / 8.0
    })
}

/// The longer side of the box around these pixels.
fn reach(own: &[usize], w: usize) -> usize {
    let span = |v: &dyn Fn(usize) -> usize| {
        let (lo, hi) = own
            .iter()
            .fold((usize::MAX, 0), |b, k| (b.0.min(v(*k)), b.1.max(v(*k))));
        hi - lo
    };
    span(&|k| k % w).max(span(&|k| k / w))
}

/// Which strokes go round something worth cutting. Where two lines meet they may hold a speck of
/// paper between them: that closes nothing.
fn go_round(rings: &Thin, label: &[u32], n: usize, step: f64) -> Vec<bool> {
    let mut out = vec![false; n];
    for own in rings.strokes().1 {
        out[label[own[0]] as usize - 1] |= outside(&own, rings.w, step, [0.0; 2])
            .iter()
            .any(|r| area(r).abs() > LEAST);
    }
    out
}

/// Joins the ends of strokes that go round nothing yet. Returns the gaps worth a look.
fn join(thin: &mut Thin, step: f64, half: f64, place: &dyn Fn(usize) -> P2) -> Vec<Weak> {
    struct End {
        k: usize,
        at: P2,
        /// The way the pen went on.
        way: P2,
        of: u32,
    }
    let (label, strokes) = thin.strokes();
    let done = go_round(&thin.rings(), &label, strokes.len(), step);
    let ends: Vec<End> = (0..thin.on.len())
        .filter(|k| thin.is_end(*k) && !done[label[*k] as usize - 1])
        .filter_map(|k| {
            let (tail, forks) = thin.tail(k, (3.0 / step) as usize);
            // A short tail past a corner is no end.
            if forks {
                return None;
            }
            let (at, from) = (place(k), place(tail[tail.len() - 1]));
            let l = dist2(at, from).sqrt();
            // As short as a dot.
            (l > 0.8).then(|| End {
                k,
                at,
                way: sub(at, from).map(|v| v / l),
                of: label[k],
            })
        })
        .collect();
    let mut pairs: Vec<(f64, usize, usize)> = Vec::new();
    for (i, a) in ends.iter().enumerate() {
        for (j, b) in ends.iter().enumerate().skip(i + 1) {
            let v = sub(b.at, a.at);
            let d = (v[0] * v[0] + v[1] * v[1]).sqrt();
            // A short stroke does not close on itself.
            if d > GAP
                || a.of == b.of
                    && reach(&strokes[a.of as usize - 1], thin.w) as f64 * step < 2.0 * d
            {
                continue;
            }
            let ahead = |way: P2, s: f64| (way[0] * v[0] + way[1] * v[1]) * s / d.max(1e-9);
            let worst = ahead(a.way, 1.0).min(ahead(b.way, -1.0));
            if d < PAST || worst > 0.2 {
                pairs.push((d * (1.6 - 0.6 * worst), i, j));
            }
        }
    }
    pairs.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut taken = vec![false; ends.len()];
    let mut out = Vec::new();
    for (_, i, j) in pairs {
        if taken[i] || taken[j] {
            continue;
        }
        (taken[i], taken[j]) = (true, true);
        let (a, b) = (&ends[i], &ends[j]);
        thin.link(a.k, b.k);
        // The middle ends about half a stroke before the ink does.
        let len = dist2(a.at, b.at).sqrt() - 2.0 * (half - TORN / 2.0).max(0.0);
        if len > STILL {
            out.push(Weak {
                from: a.at,
                to: b.at,
                mid: [(a.at[0] + b.at[0]) / 2.0, (a.at[1] + b.at[1]) / 2.0],
                len,
                covered: false,
            });
        }
    }
    out
}

/// The outside of a stroke that goes round: its border on the table, counter-clockwise. Rings that
/// only a single line holds together are taken one by one.
fn outside(own: &[usize], w: usize, step: f64, lo: P2) -> Vec<Vec<P2>> {
    let fold = |v: &dyn Fn(usize) -> usize| {
        own.iter()
            .fold((usize::MAX, 0), |b, k| (b.0.min(v(*k)), b.1.max(v(*k))))
    };
    let ((x0, x1), (y0, y1)) = (fold(&|k| k % w), fold(&|k| k / w));
    let (bw, bh) = (x1 - x0 + 5, y1 - y0 + 5);
    let mut on = vec![false; bw * bh];
    for k in own {
        on[(k / w - y0 + 2) * bw + k % w - x0 + 2] = true;
    }
    // What the paper around it does not reach is inside.
    let ground = areas(bw, bh, |k| !on[k]);
    let full: Vec<bool> = ground.label.iter().map(|l| *l != ground.label[0]).collect();
    let near = |v: &[bool], k: usize, all: bool| {
        let (x, y) = (k % bw, k / bw);
        if x == 0 || y == 0 || x + 1 == bw || y + 1 == bh {
            return false;
        }
        let mut n = (y - 1..=y + 1).flat_map(|y| (x - 1..=x + 1).map(move |x| y * bw + x));
        if all {
            n.all(|i| v[i])
        } else {
            n.any(|i| v[i])
        }
    };
    let core: Vec<bool> = (0..bw * bh).map(|k| near(&full, k, true)).collect();
    let body: Vec<bool> = (0..bw * bh).map(|k| near(&core, k, false)).collect();
    let list = areas(bw, bh, |k| body[k]);
    (0..list.list.len())
        .filter_map(|i| {
            let a = list.list[i];
            let inside = |x: i64, y: i64| {
                x >= 0
                    && y >= 0
                    && x < bw as i64
                    && y < bh as i64
                    && list.label[y as usize * bw + x as usize] == i as u32 + 1
            };
            let x = (a.x0..=a.x1).find(|x| inside(*x as i64, a.y0 as i64))?;
            Some(
                border(inside, (x as i64, a.y0 as i64))
                    .iter()
                    .map(|p| {
                        [
                            lo[0] + (p.0 as f64 + x0 as f64 - 2.0) * step,
                            lo[1] + (p.1 as f64 + y0 as f64 - 2.0) * step,
                        ]
                    })
                    .collect(),
            )
        })
        .collect()
}

/// Gives sharp corners their point back: before two strokes meet there they run into one, and
/// thinned that is short of the corner. Both sides are carried on, as bowed as they are, to where
/// they cross. `deep`: how far a place lies within the ink.
fn pointed(ring: Vec<P2>, half: f64, deep: &dyn Fn(P2) -> f64) -> Vec<P2> {
    let n = ring.len();
    let round: f64 = (0..n)
        .map(|i| dist2(ring[i], ring[(i + 1) % n]).sqrt())
        .sum();
    let step = round / n as f64;
    // As far as the strokes touch each other, and how far the way is looked at.
    let (near, far) = (2.2 * half, 2.2 * half + 5.0);
    if round < 6.0 * far {
        return ring;
    }
    let go =
        |i: usize, l: f64| (i as i64 + (l / step).round() as i64).rem_euclid(n as i64) as usize;
    let turn = |i: usize| {
        let (u, v) = (
            sub(ring[i], ring[go(i, -far)]),
            sub(ring[go(i, far)], ring[i]),
        );
        cross(u, v).atan2(u[0] * v[0] + u[1] * v[1]).abs()
    };
    let turns: Vec<f64> = (0..n).map(turn).collect();
    let reach = (far / step) as usize;
    let mut out: Vec<(usize, usize, Vec<P2>)> = Vec::new();
    for i in 0..n {
        let most = (0..=2 * reach).all(|k| {
            let j = (i + n + k - reach) % n;
            turns[j] < turns[i] || turns[j] <= turns[i] && k >= reach
        });
        if turns[i] < 0.85 || !most {
            continue;
        }
        // From a place clear of the corner back towards it: a line, or a bow through three places.
        let side = |s: f64| {
            let mean = |l: f64| {
                let c = go(i, s * l);
                let m = (0.6 / step) as usize;
                let sum = (0..=2 * m).fold([0.0; 2], |a, k| {
                    let p = ring[(c + n + k - m) % n];
                    [a[0] + p[0], a[1] + p[1]]
                });
                sum.map(|v| v / (2 * m + 1) as f64)
            };
            let [a, b, c] = [0.0, 0.5, 1.0].map(|f| mean(near + f * (far - near)));
            let (u, v, w) = (sub(a, b), sub(b, c), sub(a, c));
            let l = dist2(a, c).sqrt().max(1e-9);
            let k = 2.0 * cross(v, u) / (dist2(a, b).sqrt() * dist2(b, c).sqrt() * l).max(1e-9);
            let way = w[1].atan2(w[0]) + k * l / 2.0;
            let mut at = a;
            (0..(3.0 * near / 0.1) as usize)
                .map(|j| {
                    let here = at;
                    let t = way + k * 0.1 * (j as f64 + 0.5);
                    at = [at[0] + 0.1 * t.cos(), at[1] + 0.1 * t.sin()];
                    here
                })
                .collect::<Vec<P2>>()
        };
        let (a, b) = (side(-1.0), side(1.0));
        let crossing = (0..a.len() + b.len()).find_map(|sum| {
            (sum.saturating_sub(b.len() - 1)..=sum.min(a.len() - 1))
                .find(|j| dist2(a[*j], b[sum - j]) < 0.0144)
                .map(|j| (j, sum - j))
        });
        let Some((j, k)) = crossing else { continue };
        let tip = a[j];
        // A corner rounded on purpose stays round.
        let open = (std::f64::consts::PI - turns[i]) / 2.0;
        let most = (half * 0.5 / open.sin().powi(2)).min(5.0 * half);
        let far_off = dist2(tip, ring[i]).sqrt();
        if far_off > most.max(0.5) {
            // Or the sides are too bowed to say: then the pen was as far out as its ink reaches.
            let on = |l: f64| {
                let f = l / far_off;
                [0, 1].map(|c| ring[i][c] + (tip[c] - ring[i][c]) * f)
            };
            let out_to = (0..=(far_off / 0.1) as usize)
                .map(|j| 0.1 * j as f64)
                .take_while(|l| deep(on(*l)) > 0.7 * half)
                .last()
                .unwrap_or(0.0);
            // Only a corner of less than 90 degrees hides its point that far.
            if turns[i] < 1.6 || out_to < 0.5 * half {
                continue;
            }
            let tip = on(out_to);
            let (from, to) = (ring[go(i, -near)], ring[go(i, near)]);
            let line = |a: P2, b: P2| {
                let n = (dist2(a, b).sqrt() / 0.1).ceil().max(1.0) as usize;
                (0..n).map(move |j| {
                    let f = j as f64 / n as f64;
                    [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]
                })
            };
            let new = line(from, tip).chain(line(tip, to)).collect();
            out.push((go(i, -near), go(i, near), new));
            continue;
        }
        let new = a[..j].iter().chain(b[..=k].iter().rev()).copied().collect();
        out.push((go(i, -near), go(i, near), new));
    }
    if out.is_empty() {
        return ring;
    }
    let mut new = Vec::with_capacity(n);
    for (at, (_, end, _)) in out.iter().enumerate() {
        let (start, _, tip) = &out[(at + 1) % out.len()];
        let mut k = *end;
        while k != *start {
            new.push(ring[k]);
            k = (k + 1) % n;
        }
        new.extend(tip);
    }
    new
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Strokes 3 wide on a small picture, thinned.
    fn drawn(strokes: &[[f64; 4]]) -> Thin {
        let (w, h) = (120, 90);
        let on = (0..w * h)
            .map(|k| {
                let p = [(k % w) as f64, (k / w) as f64];
                strokes.iter().any(|s| {
                    let (a, b) = ([s[0], s[1]], [s[2], s[3]]);
                    let d = sub(b, a);
                    let t =
                        ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / (d[0] * d[0] + d[1] * d[1]);
                    let t = t.clamp(0.0, 1.0);
                    dist2(p, [a[0] + d[0] * t, a[1] + d[1] * t]) < 2.6
                })
            })
            .collect();
        Thin::of(w, on)
    }
    const BOX: [[f64; 4]; 4] = [
        [20.0, 20.0, 100.0, 20.0],
        [100.0, 20.0, 100.0, 70.0],
        [100.0, 70.0, 20.0, 70.0],
        [20.0, 70.0, 20.0, 20.0],
    ];

    #[test]
    fn tails_are_left_out_and_what_goes_round_stays() {
        let mut s = BOX.to_vec();
        s.push([60.0, 20.0, 60.0, 8.0]);
        s.push([5.0, 5.0, 10.0, 40.0]);
        let rings = drawn(&s).rings();
        assert_eq!(rings.strokes().1.len(), 1);
        let n = rings.on.iter().filter(|v| **v).count();
        assert!((240..=262).contains(&n), "{n} pixels");
        let own = outside(&rings.strokes().1[0], 120, 1.0, [0.0; 2]);
        assert_eq!(own.len(), 1);
        assert!((area(&own[0]).abs() - 81.0 * 51.0).abs() < 30.0);
    }

    #[test]
    fn ends_that_nearly_meet_are_joined_and_a_gap_is_told() {
        for (gap, told) in [(1.0, 0), (6.0, 1)] {
            let mut s = BOX.to_vec();
            s[0] = [20.0, 20.0, 58.0, 20.0];
            s.push([62.0 + gap, 20.0, 100.0, 20.0]);
            let mut t = drawn(&s);
            assert!(t.rings().strokes().1.is_empty());
            let gaps = join(&mut t, 1.0, 2.95, &|k| [(k % 120) as f64, (k / 120) as f64]);
            assert_eq!(t.rings().strokes().1.len(), 1);
            assert_eq!(gaps.len(), told, "gap {gap}: {gaps:?}");
        }
    }

    #[test]
    fn a_speck_between_two_lines_closes_nothing() {
        // The lines cross at a corner and hold a few pixels there; the gap is elsewhere.
        let mut s = BOX.to_vec();
        s[0] = [20.0, 20.0, 54.0, 20.0];
        s.push([62.0, 20.0, 100.0, 20.0]);
        s.push([92.0, 70.0, 100.0, 62.0]);
        let mut t = drawn(&s);
        assert_eq!(t.rings().strokes().1.len(), 1);
        let step = 0.25;
        let place = |k: usize| [(k % 120) as f64 * step, (k / 120) as f64 * step];
        join(&mut t, step, 2.95 * step, &place);
        let (label, strokes) = t.strokes();
        assert_eq!(
            go_round(&t.rings(), &label, strokes.len(), step),
            vec![true]
        );
    }

    #[test]
    fn a_corner_with_a_speck_in_it_stays_sharp() {
        // Two sides cross just before the corner and meet once more in it.
        let s = [
            [20.0, 20.0, 100.0, 44.0],
            [20.0, 70.0, 100.0, 46.0],
            [100.0, 44.0, 108.0, 52.0],
            [100.0, 46.0, 108.0, 38.0],
            [108.0, 38.0, 108.0, 52.0],
            [20.0, 20.0, 20.0, 70.0],
        ];
        let t = drawn(&s);
        assert!(areas(120, 90, |k| !t.on[k]).list.len() > 2);
        let t = t.filled(200);
        assert_eq!(areas(120, 90, |k| !t.on[k]).list.len(), 2);
        // A small ring alone is left as it is.
        let ring = drawn(&[
            [40.0, 40.0, 48.0, 40.0],
            [48.0, 40.0, 44.0, 48.0],
            [44.0, 48.0, 40.0, 40.0],
        ]);
        let n = ring.on.iter().filter(|v| **v).count();
        assert_eq!(ring.filled(200).on.iter().filter(|v| **v).count(), n);
    }

    #[test]
    fn the_split_end_of_a_stroke_is_one_end() {
        let mut t = drawn(&[
            [20.0, 40.0, 90.0, 40.0],
            [90.0, 40.0, 95.0, 34.0],
            [90.0, 40.0, 94.0, 45.0],
        ]);
        t.trim(9);
        assert_eq!((0..t.on.len()).filter(|k| t.is_end(*k)).count(), 2);
    }

    #[test]
    fn a_tip_is_as_far_out_as_its_ink() {
        // A blunt end of two sides 40 degrees apart: carried on they would cross far outside.
        let side = |s: f64| {
            (0..=300).map(move |j| {
                let l = f64::from(j) * 0.1;
                [50.0 - l * 0.94, s * (1.6 + l * 0.34)]
            })
        };
        let back: Vec<P2> = side(-1.0).collect();
        let mut ring: Vec<P2> = back.into_iter().rev().collect();
        ring.extend((1..32).map(|j| [50.0, -1.6 + 0.1 * f64::from(j)]));
        ring.extend(side(1.0));
        let (x, y) = (ring[0][0], ring[0][1]);
        ring.extend((1..(-2.0 * y / 0.1) as usize).map(|j| [x, -y - 0.1 * j as f64]));
        let far = |ink: f64| {
            let out = pointed(ring.clone(), 1.0, &|p| (ink - p[0]).clamp(0.0, 1.0));
            out.iter().map(|p| p[0]).fold(f64::MIN, f64::max)
        };
        // The ink ends 3 mm further on, or right there.
        assert!((far(53.0) - 52.25).abs() < 0.2, "{}", far(53.0));
        assert!((far(51.0) - 50.0).abs() < 0.2, "{}", far(51.0));
    }
}
