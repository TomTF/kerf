//! Finds the marks of the printed sheets in a photo.

use crate::P2;
use crate::picture::{Plane, areas, border};
use crate::sheet;

/// A mark in the photo: which one, and its corners in the order of `sheet::corners` (px, pixel
/// centres are whole numbers).
#[derive(Clone, Debug)]
pub struct Mark {
    pub sheet: usize,
    pub index: usize,
    pub corners: [P2; 4],
}

/// Fields of a code that may be misread.
const WRONG: u32 = 2;

pub fn find(gray: &Plane) -> Vec<Mark> {
    let codes = sheet::codes();
    let long = gray.w.max(gray.h);
    let mut out: Vec<Mark> = Vec::new();
    // Near and far photos: around small marks a wide window would take in too much else.
    for r in [long / 24, long / 60] {
        let mean = gray.mean(r.max(8));
        let dark = |k: usize| gray.v[k] < mean.v[k] * 0.8 - 2.0;
        let found = areas(gray.w, gray.h, dark);
        for (i, a) in found.list.iter().enumerate() {
            let (w, h) = (a.x1 - a.x0 + 1, a.y1 - a.y0 + 1);
            if w.min(h) < 14 || w.max(h) > long / 4 || w.max(h) > 4 * w.min(h) || a.n * 5 < w * h {
                continue;
            }
            let id = i as u32 + 1;
            let inside = |x: i64, y: i64| {
                x >= 0
                    && y >= 0
                    && x < gray.w as i64
                    && y < gray.h as i64
                    && found.label[y as usize * gray.w + x as usize] == id
            };
            let Some(x) = (a.x0..=a.x1).find(|x| inside(*x as i64, a.y0 as i64)) else {
                continue;
            };
            let edge = border(inside, (x as i64, a.y0 as i64));
            let Some(rough) = quad(&edge) else { continue };
            let Some(fine) = refine(gray, &rough) else {
                continue;
            };
            let Some((code, turns)) = read(gray, &fine, &codes) else {
                continue;
            };
            let (sheet, index) = (code / sheet::MARKS, code % sheet::MARKS);
            if out.iter().any(|m| m.sheet == sheet && m.index == index) {
                continue;
            }
            out.push(Mark {
                sheet,
                index,
                corners: std::array::from_fn(|k| fine[(k + turns) % 4]),
            });
        }
    }
    out
}

/// Four corners of a border that is nearly a four-sided figure, clockwise in the picture.
fn quad(edge: &[(i64, i64)]) -> Option<[P2; 4]> {
    let pts: Vec<P2> = edge
        .iter()
        .map(|p| [p.0 as f64 - 0.5, p.1 as f64 - 0.5])
        .collect();
    let n = pts.len() as f64;
    let mid = [
        pts.iter().map(|p| p[0]).sum::<f64>() / n,
        pts.iter().map(|p| p[1]).sum::<f64>() / n,
    ];
    let far = |from: P2| {
        (0..pts.len())
            .max_by(|&a, &b| dist2(pts[a], from).total_cmp(&dist2(pts[b], from)))
            .unwrap_or(0)
    };
    let a = far(mid);
    let c = far(pts[a]);
    let off = |i: usize| cross(sub(pts[c], pts[a]), sub(pts[i], pts[a]));
    let b = (0..pts.len()).max_by(|&i, &j| off(i).total_cmp(&off(j)))?;
    let d = (0..pts.len()).min_by(|&i, &j| off(i).total_cmp(&off(j)))?;
    let mut q = [pts[a], pts[b], pts[c], pts[d]];
    let area: f64 = (0..4).map(|i| cross(q[i], q[(i + 1) % 4])).sum::<f64>() / 2.0;
    if area.abs() < 150.0 {
        return None;
    }
    if area < 0.0 {
        q.swap(1, 3);
    }
    let sides: Vec<f64> = (0..4).map(|i| dist2(q[i], q[(i + 1) % 4]).sqrt()).collect();
    let (short, long) = (
        sides.iter().fold(f64::MAX, |a, b| a.min(*b)),
        sides.iter().fold(0f64, |a, b| a.max(*b)),
    );
    if short * 3.0 < long {
        return None;
    }
    // The border has to keep to the four sides.
    let slack = 1.5 + long * 0.04;
    let astray = pts
        .iter()
        .filter(|p| (0..4).all(|i| to_line(**p, q[i], q[(i + 1) % 4]) > slack))
        .count();
    (astray * 20 < pts.len()).then_some(q)
}

/// Puts the corners where the four edges meet, each edge fitted to where the picture turns from
/// dark to light.
fn refine(gray: &Plane, q: &[P2; 4]) -> Option<[P2; 4]> {
    let mut lines = Vec::with_capacity(4);
    for i in 0..4 {
        let (a, b) = (q[i], q[(i + 1) % 4]);
        let len = dist2(a, b).sqrt();
        let dir = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
        // Outwards: the corners go clockwise in the picture (y down).
        let out = [dir[1], -dir[0]];
        let reach = (len / 7.0 * 0.6).clamp(2.0, 8.0);
        let n = (len as usize).clamp(12, 60);
        let mut pts: Vec<P2> = Vec::with_capacity(n);
        for k in 0..n {
            let t = len * (0.12 + 0.76 * k as f64 / (n - 1) as f64);
            let at = [a[0] + dir[0] * t, a[1] + dir[1] * t];
            if let Some(s) = edge_at(
                |s| f64::from(gray.get(at[0] + out[0] * s, at[1] + out[1] * s)),
                reach,
            ) {
                pts.push([at[0] + out[0] * s, at[1] + out[1] * s]);
            }
        }
        if pts.len() < 6 {
            return None;
        }
        lines.push(line(&pts)?);
    }
    let mut out = [[0.0; 2]; 4];
    for i in 0..4 {
        out[i] = meet(lines[(i + 3) % 4], lines[i])?;
        if dist2(out[i], q[i]) > 100.0 {
            return None;
        }
    }
    Some(out)
}

/// Where a profile from dark (-reach) to light (+reach) passes the middle between both.
pub fn edge_at(at: impl Fn(f64) -> f64, reach: f64) -> Option<f64> {
    const STEP: f64 = 0.25;
    let n = (reach / STEP) as i64;
    let v: Vec<f64> = (-n..=n).map(|i| at(i as f64 * STEP)).collect();
    // The steepest rise, then the levels a little before and after it.
    let w = 4usize;
    let k = (w..v.len() - w)
        .max_by(|&a, &b| (v[a + w] - v[a - w]).total_cmp(&(v[b + w] - v[b - w])))?;
    let (lo, hi) = (v[k.saturating_sub(2 * w)], v[(k + 2 * w).min(v.len() - 1)]);
    if hi - lo < 12.0 {
        return None;
    }
    let half = (lo + hi) / 2.0;
    let from = k.saturating_sub(2 * w);
    (from..(k + 2 * w).min(v.len() - 1))
        .filter(|&i| v[i] <= half && v[i + 1] > half)
        .min_by_key(|&i| i.abs_diff(k))
        .map(|i| (i as f64 + (half - v[i]) / (v[i + 1] - v[i])) * STEP - n as f64 * STEP)
}

/// Point and direction of the straight line through points, twice with the outliers left out.
fn line(pts: &[P2]) -> Option<(P2, P2)> {
    let mut keep = pts.to_vec();
    let mut l = None;
    for _ in 0..3 {
        let n = keep.len() as f64;
        if n < 4.0 {
            return None;
        }
        let m = [
            keep.iter().map(|p| p[0]).sum::<f64>() / n,
            keep.iter().map(|p| p[1]).sum::<f64>() / n,
        ];
        let (mut xx, mut xy, mut yy) = (0.0, 0.0, 0.0);
        for p in &keep {
            let d = sub(*p, m);
            xx += d[0] * d[0];
            xy += d[0] * d[1];
            yy += d[1] * d[1];
        }
        let a = 0.5 * f64::atan2(2.0 * xy, xx - yy);
        let d = [a.cos(), a.sin()];
        l = Some((m, d));
        let off = |p: &P2| cross(d, sub(*p, m)).abs();
        let s = (keep.iter().map(|p| off(p).powi(2)).sum::<f64>() / n).sqrt();
        keep.retain(|p| off(p) <= (2.0 * s).max(0.05));
    }
    l
}

fn meet(a: (P2, P2), b: (P2, P2)) -> Option<P2> {
    let d = cross(a.1, b.1);
    if d.abs() < 0.2 {
        return None;
    }
    let t = cross(sub(b.0, a.0), b.1) / d;
    Some([a.0[0] + a.1[0] * t, a.0[1] + a.1[1] * t])
}

/// The code in a mark: its number and by how many corners the mark is turned.
fn read(gray: &Plane, q: &[P2; 4], codes: &[u32]) -> Option<(usize, usize)> {
    let h = crate::camera::homography(&[[0.0, 0.0], [7.0, 0.0], [7.0, 7.0], [0.0, 7.0]], q)?;
    let cell = |x: usize, y: usize| {
        let mut s = 0.0;
        for (u, v) in [(0.5, 0.5), (0.3, 0.3), (0.7, 0.3), (0.3, 0.7), (0.7, 0.7)] {
            let p = crate::camera::map(&h, [x as f64 + u, y as f64 + v]);
            s += f64::from(gray.get(p[0], p[1])) / 5.0;
        }
        s
    };
    let mut rim = Vec::new();
    let mut inner = Vec::new();
    for y in 0..7 {
        for x in 0..7 {
            let v = cell(x, y);
            if x == 0 || y == 0 || x == 6 || y == 6 {
                rim.push(v);
            } else {
                inner.push(v);
            }
        }
    }
    let dark = rim.iter().sum::<f64>() / rim.len() as f64;
    let light = inner.iter().fold(0f64, |a, b| a.max(*b));
    if light - dark < 20.0 {
        return None;
    }
    let half = (dark + light) / 2.0;
    if rim.iter().filter(|v| **v > half).count() > 2 {
        return None;
    }
    let mut code = inner
        .iter()
        .enumerate()
        .fold(0u32, |c, (i, v)| if *v > half { c | 1 << i } else { c });
    // Turned back quarter by quarter until it is one of ours.
    for turns in 0..4 {
        if let Some(i) = codes.iter().position(|c| (c ^ code).count_ones() <= WRONG) {
            return Some((i, (4 - turns) % 4));
        }
        code = sheet::turn(code);
    }
    None
}

pub fn sub(a: P2, b: P2) -> P2 {
    [a[0] - b[0], a[1] - b[1]]
}
pub fn cross(a: P2, b: P2) -> f64 {
    a[0] * b[1] - a[1] * b[0]
}
pub fn dist2(a: P2, b: P2) -> f64 {
    (a[0] - b[0]).powi(2) + (a[1] - b[1]).powi(2)
}
fn to_line(p: P2, a: P2, b: P2) -> f64 {
    (cross(sub(b, a), sub(p, a)) / dist2(a, b).sqrt()).abs()
}
