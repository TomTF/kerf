//! What of the table is part and what is paper, told by how an edge looks and not by how dark a
//! place is: a shadow fades out, however dark it gets beside the part (often darker than the part
//! itself); the edge of a part is a step, to a darker or a lighter side.
//!
//! The picture is taken apart into small areas, then the two most alike are joined again and
//! again. How alike they are is measured along the whole border between them, so that a few weak
//! places in an edge let nothing through.

use crate::picture::{Plane, areas};
use std::cmp::Reverse;
use std::collections::{BTreeMap, BinaryHeap};

/// Areas that differ by less than this are one (as a share of the paper's brightness).
const SAME: f32 = 0.1;
/// How much a difference in tint counts: a shadow never makes one.
const TINT: f32 = 3.0;
/// A tint of the part that parts it from paper by itself.
const CLEAR: f32 = 0.02;
/// Narrower than this (mm) nothing light is taken for the ground of a hole.
const NARROW: f64 = 1.2;
/// Widest dark groove that does not end the part (mm).
pub const GROOVE: f64 = 1.6;
/// Widest line along an edge that shines as light as paper (mm).
const RIM: f64 = 0.8;

/// A piece of the table seen from straight above.
pub struct View<'a> {
    pub w: usize,
    pub h: usize,
    /// Size of a pixel (mm).
    pub step: f64,
    /// How different each spot is from paper (negative: not in the photo).
    pub off: &'a [f32],
    /// Red and blue against green.
    pub tint: [&'a [f32]; 2],
    /// Lighter than this share of the part's own level: paper in the shadow.
    pub light: f32,
}

struct Piece {
    n: f32,
    off: f32,
    tint: [f32; 2],
    /// Along the border to each neighbour: steps added up, and how many.
    beside: BTreeMap<u32, (f32, f32)>,
}

impl Piece {
    fn differs(&self, o: &Piece, border: (f32, f32)) -> f32 {
        let d = (0..2)
            .map(|i| (self.tint[i] / self.n - o.tint[i] / o.n).abs())
            .fold(0f32, f32::max);
        // The tint of a few pixels says little.
        let few = self.n.min(o.n);
        border.0 / border.1 + TINT * d * few / (few + 60.0)
    }
}

/// What a place was taken for.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Is {
    Paper,
    /// As paper, but it could as well be part.
    Maybe,
    Part,
}

/// `paper`: what is paper or table for certain.
pub fn cut(v: &View, paper: impl Fn(usize) -> bool) -> Vec<Is> {
    let (w, h) = (v.w, v.h);
    let none = || vec![Is::Paper; w * h];
    if w < 12 || h < 12 {
        return none();
    }
    let soft = Plane {
        w,
        h,
        v: v.off.iter().map(|v| v.max(0.0)).collect(),
    }
    .mean(1);
    let edge = steps(&soft);
    let calm = areas(w, h, &paper);
    // A thin line as light as paper is a rim that shines, unless it joins the paper around.
    let thin: Vec<bool> = {
        let mut rim = vec![0usize; calm.list.len()];
        for k in 0..w * h {
            let l = calm.label[k];
            if l > 0 {
                let (x, y) = (k % w, k / w);
                rim[l as usize - 1] += usize::from(x > 0 && calm.label[k - 1] != l)
                    + usize::from(x + 1 < w && calm.label[k + 1] != l)
                    + usize::from(y > 0 && calm.label[k - w] != l)
                    + usize::from(y + 1 < h && calm.label[k + w] != l);
            }
        }
        calm.list
            .iter()
            .zip(rim)
            .map(|(a, r)| 2.0 * a.n as f64 * v.step < NARROW * r as f64)
            .collect()
    };
    let label = basins(w, h, &slopes(&soft), &|k| {
        calm.label[k] > 0 && !thin[calm.label[k] as usize - 1]
    });
    let n = label.iter().copied().max().unwrap_or(0) as usize + 1;
    let mut all: Vec<Piece> = (0..n)
        .map(|_| Piece {
            n: 0.0,
            off: 0.0,
            tint: [0.0; 2],
            beside: BTreeMap::new(),
        })
        .collect();
    for (k, l) in label.iter().enumerate() {
        let p = &mut all[*l as usize];
        // Of the paper only what a shadow may lie on says something about its tint.
        p.n += 1.0;
        p.off += v.off[k].max(0.0);
        for (t, x) in p.tint.iter_mut().zip(v.tint) {
            *t += x[k];
        }
        for q in [
            (k % w + 1 < w).then_some(k + 1),
            (k + w < w * h).then_some(k + w),
        ]
        .into_iter()
        .flatten()
        {
            let o = label[q];
            if o != *l {
                let s = edge[k].max(edge[q]);
                for (a, b) in [(*l, o), (o, *l)] {
                    let e = all[a as usize].beside.entry(b).or_default();
                    *e = (e.0 + s, e.1 + 1.0);
                }
            }
        }
    }
    let mut into: Vec<u32> = (0..n as u32).collect();
    let mut age = vec![0u32; n];
    // Piece 0 is the paper. First whatever is one area by itself …
    join(&mut all, &mut into, &mut age, &[], SAME);
    let px = (v.step * v.step) as f32;
    let live = |all: &[Piece]| -> Vec<usize> { (1..n).filter(|i| all[*i].n > 0.0).collect() };
    let mut big: Vec<(f32, f32)> = live(&all)
        .iter()
        .map(|i| (all[*i].off / all[*i].n, all[*i].n))
        .filter(|p| p.1 * px > 4.0)
        .collect();
    big.sort_by(|a, b| a.0.total_cmp(&b.0));
    let half = big.iter().map(|p| p.1).sum::<f32>() / 2.0;
    let mut sum = 0.0;
    let Some(own) = big
        .iter()
        .find(|p| {
            sum += p.1;
            sum >= half
        })
        .map(|p| p.0)
    else {
        return none();
    };
    // Which way the part's tint lies from that of the paper, if it has one of its own.
    let hue = |p: &Piece| p.tint.map(|t| t / p.n);
    let from = hue(&all[0]);
    let way = {
        let mut sum = [0.0; 3];
        for p in live(&all).iter().map(|i| &all[*i]) {
            sum = [sum[0] + p.tint[0], sum[1] + p.tint[1], sum[2] + p.n];
        }
        [sum[0] / sum[2] - from[0], sum[1] / sum[2] - from[1]]
    };
    let far = way[0] * way[0] + way[1] * way[1];
    let mut core = vec![false; n];
    for i in live(&all) {
        let p = &all[i];
        let (size, off) = (p.n * px, p.off / p.n);
        let around: f32 = p.beside.values().map(|e| e.1).sum();
        let wide = 2.0 * p.n / around * v.step as f32;
        let to = hue(p);
        let own_tint = ((to[0] - from[0]) * way[0] + (to[1] - from[1]) * way[1]) / far.max(1e-9);
        // Much lighter than the part: paper in the shadow, the ground of a hole (a thin line may
        // be a rim that shines). Or as dark as the part, but without its tint.
        let light = off < v.light * own && size > 3.0 && wide > NARROW as f32;
        let plain = far > CLEAR * CLEAR
            && own_tint < 0.3
            && size > 2.0
            && p.beside
                .get(&0)
                .is_some_and(|e| p.differs(&all[0], *e) < 2.0 * SAME);
        if light || plain {
            merge(&mut all, &mut into, &mut age, 0, i);
        } else if size > 8.0 && wide > NARROW as f32 {
            core[i] = true;
        }
    }
    // … then what is left goes to the side it is more like.
    let before: Vec<bool> = all.iter().map(|p| p.n * px > 8.0).collect();
    join(&mut all, &mut into, &mut age, &core, f32::MAX);
    let mut out: Vec<Is> = label
        .iter()
        .map(|l| {
            let mut i = *l as usize;
            let mut maybe = false;
            while into[i] as usize != i {
                maybe |= before[i];
                i = into[i] as usize;
            }
            match i {
                0 if maybe && *l != 0 => Is::Maybe,
                0 => Is::Paper,
                _ => Is::Part,
            }
        })
        .collect();
    bridge(&mut out, v, |k| label[k] == 0);
    close(&mut out, v, |k| label[k] == 0);
    out
}

/// A dark groove across the part looks like the shadow beside it: what it cuts off is joined on
/// again.
fn bridge(is: &mut [Is], v: &View, paper: impl Fn(usize) -> bool) {
    let (w, h) = (v.w, v.h);
    let own = areas(w, h, |k| is[k] == Is::Part);
    let Some(big) = (0..own.list.len()).max_by_key(|i| own.list[*i].n) else {
        return;
    };
    let big = big as u32 + 1;
    let worth =
        |l: u32| l > 0 && l != big && own.list[l as usize - 1].n as f64 * v.step * v.step > 8.0;
    if !(1..=own.list.len() as u32).any(worth) {
        return;
    }
    let one = distance(w, h, |k| own.label[k] == big);
    let other = distance(w, h, |k| worth(own.label[k]));
    let most = (GROOVE / v.step * 3.0) as u16 + 3;
    for k in 0..w * h {
        if is[k] != Is::Part && !paper(k) && one[k] + other[k] <= most {
            is[k] = Is::Part;
        }
    }
}

/// Narrow grooves within the part (between ribs, along a rail) belong to it, open at the end or
/// not. Only where paper shows on their ground, wider than a rim that shines, it is a slit.
fn close(is: &mut [Is], v: &View, paper: impl Fn(usize) -> bool) {
    let (w, h) = (v.w, v.h);
    let px = |mm: f64| (mm / v.step * 3.0) as u16;
    let deep = distance(w, h, |k| !paper(k));
    let ground = distance(w, h, |k| deep[k] > px(RIM / 2.0));
    let near = distance(w, h, |k| is[k] == Is::Part);
    let half = px(GROOVE / 2.0);
    let inside = distance(w, h, |k| near[k] > half);
    let fill = areas(w, h, |k| {
        is[k] != Is::Part && inside[k] > half && !(paper(k) && ground[k] <= px(RIM / 2.0) + 3)
    });
    for (k, l) in fill.label.iter().enumerate() {
        // Tiny ones are just the inner corners of the outline.
        if *l > 0 && fill.list[*l as usize - 1].n as f64 * v.step * v.step > 0.6 {
            is[k] = Is::Part;
        }
    }
}

/// Makes piece `b` part of `a`.
fn merge(all: &mut [Piece], into: &mut [u32], age: &mut [u32], a: usize, b: usize) {
    let beside = std::mem::take(&mut all[b].beside);
    for (o, e) in beside {
        let other = &mut all[o as usize].beside;
        other.remove(&(b as u32));
        if o as usize == a {
            continue;
        }
        let s = other.entry(a as u32).or_default();
        *s = (s.0 + e.0, s.1 + e.1);
        let s = *s;
        all[a].beside.insert(o, s);
    }
    let (n, off, tint) = (all[b].n, all[b].off, all[b].tint);
    all[b].n = 0.0;
    let p = &mut all[a];
    p.n += n;
    p.off += off;
    p.tint = [p.tint[0] + tint[0], p.tint[1] + tint[1]];
    into[b] = a as u32;
    age[a] += 1;
    age[b] += 1;
}

/// Joins the two most alike pieces as long as they differ by less than `least`; a piece of the
/// core never goes to the paper.
fn join(all: &mut [Piece], into: &mut [u32], age: &mut [u32], core: &[bool], least: f32) {
    let mut core = core.to_vec();
    core.resize(all.len(), false);
    // Differences in steps of 1/65536, so they can be sorted.
    type Pair = Reverse<(u32, u32, u32, u32, u32)>;
    let rank = |d: f32| (d * 65536.0) as u32;
    let put = |all: &[Piece], age: &[u32], heap: &mut BinaryHeap<Pair>, a: u32, b: u32| {
        let (a, b) = (a.min(b), a.max(b));
        let (p, q) = (&all[a as usize], &all[b as usize]);
        let d = p.differs(q, p.beside[&b]);
        if d < least {
            heap.push(Reverse((rank(d), a, b, age[a as usize], age[b as usize])));
        }
    };
    let mut heap = BinaryHeap::new();
    for a in 0..all.len() as u32 {
        for b in all[a as usize].beside.range(a + 1..).map(|e| *e.0) {
            put(all, age, &mut heap, a, b);
        }
    }
    while let Some(Reverse((_, a, b, x, y))) = heap.pop() {
        let (i, k) = (a as usize, b as usize);
        if age[i] != x || age[k] != y || (i == 0 && core[k]) {
            continue;
        }
        // The larger one stays, the paper always.
        let (i, k) = if i == 0 || all[i].beside.len() >= all[k].beside.len() {
            (i, k)
        } else {
            (k, i)
        };
        merge(all, into, age, i, k);
        core[i] |= core[k];
        for o in all[i].beside.keys().copied().collect::<Vec<_>>() {
            put(all, age, &mut heap, i as u32, o);
        }
    }
}

/// Takes the picture apart along its steepest lines: a number for every pixel, 0 for paper.
fn basins(w: usize, h: usize, slope: &[f32], paper: &impl Fn(usize) -> bool) -> Vec<u32> {
    const LEVELS: usize = 1024;
    let mut order: Vec<Vec<u32>> = vec![Vec::new(); LEVELS];
    let mut label = vec![0u32; w * h];
    for k in 0..w * h {
        if !paper(k) {
            label[k] = u32::MAX;
            order[((slope[k] * LEVELS as f32) as usize).min(LEVELS - 1)].push(k as u32);
        }
    }
    let mut next = 1;
    for k in order.iter().flatten().map(|k| *k as usize) {
        let (x, y) = (k % w, k / w);
        // The calmest neighbour that has a number.
        label[k] = [
            (x > 0).then(|| k - 1),
            (x + 1 < w).then_some(k + 1),
            (y > 0).then(|| k - w),
            (y + 1 < h).then_some(k + w),
        ]
        .into_iter()
        .flatten()
        .filter(|q| label[*q] != u32::MAX && label[*q] != 0)
        .min_by(|a, b| slope[*a].total_cmp(&slope[*b]))
        .map_or_else(
            || {
                next += 1;
                next - 1
            },
            |q| label[q],
        );
    }
    label
}

/// How much of a step each place is, a steady rise to both sides of it taken off.
fn steps(p: &Plane) -> Vec<f32> {
    let (w, h) = (p.w as i64, p.h as i64);
    let mut out = vec![0f32; p.v.len()];
    // Way to the near and to the far point, in pixels.
    let ways: [((i64, i64), i64, i64); 4] = [
        ((1, 0), 2, 5),
        ((0, 1), 2, 5),
        ((1, 1), 2, 4),
        ((1, -1), 2, 4),
    ];
    for y in 5..h - 5 {
        for x in 5..w - 5 {
            let k = y * w + x;
            let mut most = 0f32;
            for ((dx, dy), near, far) in ways {
                let d = dy * w + dx;
                let at = |s: i64| p.v[(k + s * d) as usize];
                let (a, b, c, e) = (at(-far), at(-near), at(near), at(far));
                let (before, after) = (b - a, e - c);
                let run = if before * after > 0.0 {
                    before.abs().min(after.abs()).copysign(after) * (2 * near) as f32
                        / (far - near) as f32
                } else {
                    0.0
                };
                most = most.max((c - b - run).abs());
            }
            out[k as usize] = most;
        }
    }
    out
}

/// How steep each place is.
fn slopes(p: &Plane) -> Vec<f32> {
    let (w, h) = (p.w, p.h);
    let mut out = vec![0f32; w * h];
    for y in 1..h - 1 {
        for x in 1..w - 1 {
            let k = y * w + x;
            out[k] = (p.v[k + 1] - p.v[k - 1]).hypot(p.v[k + w] - p.v[k - w]);
        }
    }
    out
}

/// Three times the distance to the next pixel of `on`.
pub fn distance(w: usize, h: usize, on: impl Fn(usize) -> bool) -> Vec<u16> {
    let mut d: Vec<u16> = (0..w * h)
        .map(|k| if on(k) { 0 } else { u16::MAX / 2 })
        .collect();
    for y in 0..h {
        for x in 0..w {
            let k = y * w + x;
            let mut v = d[k];
            if x > 0 {
                v = v.min(d[k - 1] + 3);
            }
            if y > 0 {
                v = v.min(d[k - w] + 3);
                if x > 0 {
                    v = v.min(d[k - w - 1] + 4);
                }
                if x + 1 < w {
                    v = v.min(d[k - w + 1] + 4);
                }
            }
            d[k] = v;
        }
    }
    for y in (0..h).rev() {
        for x in (0..w).rev() {
            let k = y * w + x;
            let mut v = d[k];
            if x + 1 < w {
                v = v.min(d[k + 1] + 3);
            }
            if y + 1 < h {
                v = v.min(d[k + w] + 3);
                if x + 1 < w {
                    v = v.min(d[k + w + 1] + 4);
                }
                if x > 0 {
                    v = v.min(d[k + w - 1] + 4);
                }
            }
            d[k] = v;
        }
    }
    d
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A part of 40 × 20 mm with a line 1.2 mm wide right across it; what the line was taken for.
    fn across(line: f32) -> Is {
        let (w, h, step) = (260, 160, 0.2);
        let mut off = vec![0f32; w * h];
        for y in 30..130 {
            for x in 30..230 {
                off[y * w + x] = if (77..83).contains(&y) { line } else { 0.4 };
            }
        }
        let tint = vec![0f32; w * h];
        let view = View {
            w,
            h,
            step,
            off: &off,
            tint: [&tint, &tint],
            light: 0.55,
        };
        let is = cut(&view, |k| off[k] < 0.06);
        assert!(is[50 * w + 130] == Is::Part && is[110 * w + 130] == Is::Part);
        is[80 * w + 130]
    }

    #[test]
    fn a_dark_groove_is_part_and_a_slit_is_not() {
        assert_eq!(across(0.85), Is::Part);
        assert_eq!(across(0.0), Is::Paper);
    }
}
