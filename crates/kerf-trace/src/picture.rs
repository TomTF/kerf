//! A picture in memory and how to read between its pixels.

/// 8 bit RGB, row by row from the top left.
pub struct Picture {
    pub w: usize,
    pub h: usize,
    pub rgb: Vec<u8>,
}

/// One value per pixel.
#[derive(Clone)]
pub struct Plane {
    pub w: usize,
    pub h: usize,
    pub v: Vec<f32>,
}

impl Picture {
    pub fn gray(&self) -> Plane {
        let v = self
            .rgb
            .as_chunks::<3>()
            .0
            .iter()
            .map(|p| 0.299 * f32::from(p[0]) + 0.587 * f32::from(p[1]) + 0.114 * f32::from(p[2]))
            .collect();
        Plane {
            w: self.w,
            h: self.h,
            v,
        }
    }

    /// The same picture smaller (`k` < 1), each pixel the mean of those it stands for.
    pub fn shrink(&self, k: f64) -> Picture {
        let size = |n: usize| ((n as f64 * k) as usize).max(1);
        let (w, h) = (size(self.w), size(self.h));
        // For each new pixel of a row: the first old one, and how much of each counts.
        let shares = |n: usize, old: usize| -> Vec<(usize, Vec<f32>)> {
            (0..n)
                .map(|i| {
                    let (a, b) = (i as f64 / k, (i as f64 + 1.0) / k);
                    let first = a as usize;
                    let last = (b.ceil() as usize).min(old);
                    let part = (first..last)
                        .map(|j| (((j as f64 + 1.0).min(b) - (j as f64).max(a)) * k) as f32)
                        .collect();
                    (first, part)
                })
                .collect()
        };
        let (across, down) = (shares(w, self.w), shares(h, self.h));
        let mut rgb = Vec::with_capacity(w * h * 3);
        let mut row = vec![0f32; self.w * 3];
        for (first, part) in &down {
            row.fill(0.0);
            for (j, s) in part.iter().enumerate() {
                let from = (first + j) * self.w * 3;
                for (r, v) in row.iter_mut().zip(&self.rgb[from..from + self.w * 3]) {
                    *r += f32::from(*v) * s;
                }
            }
            for (first, part) in &across {
                for c in 0..3 {
                    let v: f32 = part
                        .iter()
                        .enumerate()
                        .map(|(i, s)| row[(first + i) * 3 + c] * s)
                        .sum();
                    rgb.push(v.round() as u8);
                }
            }
        }
        Picture { w, h, rgb }
    }

    /// The color at a place between pixels; `None` outside.
    pub fn at(&self, x: f64, y: f64) -> Option<[f32; 3]> {
        if !(x >= 0.0 && y >= 0.0 && x < (self.w - 1) as f64 && y < (self.h - 1) as f64) {
            return None;
        }
        let (i, j) = (x as usize, y as usize);
        let (u, v) = ((x - i as f64) as f32, (y - j as f64) as f32);
        let p = |i: usize, j: usize, c: usize| f32::from(self.rgb[(j * self.w + i) * 3 + c]);
        Some(std::array::from_fn(|c| {
            (p(i, j, c) * (1.0 - u) + p(i + 1, j, c) * u) * (1.0 - v)
                + (p(i, j + 1, c) * (1.0 - u) + p(i + 1, j + 1, c) * u) * v
        }))
    }
}

impl Plane {
    pub fn get(&self, x: f64, y: f64) -> f32 {
        let x = x.clamp(0.0, (self.w - 1) as f64 - 1e-6);
        let y = y.clamp(0.0, (self.h - 1) as f64 - 1e-6);
        let (i, j) = (x as usize, y as usize);
        let (u, v) = ((x - i as f64) as f32, (y - j as f64) as f32);
        let k = j * self.w + i;
        (self.v[k] * (1.0 - u) + self.v[k + 1] * u) * (1.0 - v)
            + (self.v[k + self.w] * (1.0 - u) + self.v[k + self.w + 1] * u) * v
    }

    /// Mean over a square of `2 r + 1` pixels around every pixel.
    pub fn mean(&self, r: usize) -> Plane {
        let (w, h) = (self.w, self.h);
        let mut sum = vec![0f64; (w + 1) * (h + 1)];
        for y in 0..h {
            let mut row = 0.0;
            for x in 0..w {
                row += f64::from(self.v[y * w + x]);
                sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + row;
            }
        }
        let mut v = Vec::with_capacity(w * h);
        for y in 0..h {
            let (y0, y1) = (y.saturating_sub(r), (y + r + 1).min(h));
            for x in 0..w {
                let (x0, x1) = (x.saturating_sub(r), (x + r + 1).min(w));
                let s = sum[y1 * (w + 1) + x1] - sum[y0 * (w + 1) + x1] - sum[y1 * (w + 1) + x0]
                    + sum[y0 * (w + 1) + x0];
                v.push((s / ((x1 - x0) * (y1 - y0)) as f64) as f32);
            }
        }
        Plane { w, h, v }
    }
}

/// Connected areas of `on` (4 neighbours): a label for each pixel (0: none) and each area's size
/// and box.
pub struct Areas {
    pub label: Vec<u32>,
    pub list: Vec<Area>,
}

#[derive(Clone, Copy, Debug)]
pub struct Area {
    pub n: usize,
    pub x0: usize,
    pub y0: usize,
    pub x1: usize,
    pub y1: usize,
}

pub fn areas(w: usize, h: usize, on: impl Fn(usize) -> bool) -> Areas {
    let mut label = vec![0u32; w * h];
    let mut list = Vec::new();
    let mut stack = Vec::new();
    for s in 0..w * h {
        if label[s] != 0 || !on(s) {
            continue;
        }
        let id = list.len() as u32 + 1;
        let mut a = Area {
            n: 0,
            x0: w,
            y0: h,
            x1: 0,
            y1: 0,
        };
        label[s] = id;
        stack.push(s);
        while let Some(k) = stack.pop() {
            let (x, y) = (k % w, k / w);
            a.n += 1;
            a.x0 = a.x0.min(x);
            a.y0 = a.y0.min(y);
            a.x1 = a.x1.max(x);
            a.y1 = a.y1.max(y);
            let mut go = |q: usize| {
                if label[q] == 0 && on(q) {
                    label[q] = id;
                    stack.push(q);
                }
            };
            if x > 0 {
                go(k - 1);
            }
            if x + 1 < w {
                go(k + 1);
            }
            if y > 0 {
                go(k - w);
            }
            if y + 1 < h {
                go(k + w);
            }
        }
        list.push(a);
    }
    Areas { label, list }
}

/// The outer border of an area as pixel corners, walked round once (the area on the right hand in
/// picture coordinates). `inside` says whether a pixel belongs to it, `start` is its topmost,
/// then leftmost pixel.
pub fn border(inside: impl Fn(i64, i64) -> bool, start: (i64, i64)) -> Vec<(i64, i64)> {
    // Along pixel corners, starting on the top edge of `start` towards +x.
    let first = start;
    let (mut p, mut d) = (start, (1i64, 0i64));
    let mut out = Vec::new();
    loop {
        out.push(p);
        p = (p.0 + d.0, p.1 + d.1);
        // The two pixels ahead of the corner: on the left and on the right of the way.
        let ahead = |side: i64| {
            let (nx, ny) = (-d.1 * side, d.0 * side);
            // Centre of the pixel ahead, in halves.
            let cx = 2 * p.0 + d.0 + nx;
            let cy = 2 * p.1 + d.1 + ny;
            inside((cx - 1) / 2, (cy - 1) / 2)
        };
        let (right, left) = (ahead(1), ahead(-1));
        if !right {
            d = (-d.1, d.0);
        } else if left {
            d = (d.1, -d.0);
        }
        if (p == first && d == (1, 0)) || out.len() > 4_000_000 {
            return out;
        }
    }
}
