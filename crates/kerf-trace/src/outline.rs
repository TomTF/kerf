//! The part's edge on the sheet, in mm.

use crate::P2;
use crate::camera::{Fit, lay};
use crate::marks::{Mark, cross, edge_at, sub};
use crate::picture::{Picture, areas, border};
use crate::sheet;

/// A closed edge of the part, counter-clockwise for the outside and for holes alike.
#[derive(Clone, Debug)]
pub struct Loop {
    pub pts: Vec<P2>,
    pub hole: bool,
}

/// Most points of the flattened picture that is searched.
const MOST: f64 = 5e6;

/// The paper's color over the table, from the white rims of the marks: per channel `a + b x + c y`.
struct Paper([[f64; 3]; 3]);

impl Paper {
    fn read(pic: &Picture, fit: &Fit, marks: &[Mark]) -> Option<Paper> {
        let mut at: Vec<(P2, [f64; 3])> = Vec::new();
        for m in marks {
            let s = fit.sheets.iter().find(|s| s.0 == m.sheet)?;
            let c = sheet::corners(m.index);
            // Just outside each edge.
            for (a, b, o) in [
                (0, 1, [0.0, 1.4]),
                (1, 2, [1.4, 0.0]),
                (2, 3, [0.0, -1.4]),
                (3, 0, [-1.4, 0.0]),
            ] {
                let mut v: Vec<[f32; 3]> = Vec::new();
                for k in 1..12 {
                    let t = f64::from(k) / 12.0;
                    let p = [
                        c[a][0] + (c[b][0] - c[a][0]) * t + o[0],
                        c[a][1] + (c[b][1] - c[a][1]) * t + o[1],
                    ];
                    let q = lay(&s.1, p);
                    let q = fit.camera.project([q[0], q[1], 0.0]);
                    v.extend(pic.at(q[0], q[1]));
                }
                if v.len() < 6 {
                    continue;
                }
                let mid = [
                    (c[a][0] + c[b][0]) / 2.0 + o[0],
                    (c[a][1] + c[b][1]) / 2.0 + o[1],
                ];
                at.push((
                    lay(&s.1, mid),
                    std::array::from_fn(|i| {
                        let mut x: Vec<f32> = v.iter().map(|q| q[i]).collect();
                        x.sort_by(f32::total_cmp);
                        f64::from(x[x.len() / 2])
                    }),
                ));
            }
        }
        // Rims the part covers or shades are left out step by step.
        for _ in 0..4 {
            let fitted: Vec<[f64; 3]> = (0..3)
                .map(|i| {
                    let mut a = vec![vec![0.0; 3]; 3];
                    let mut b = vec![0.0; 3];
                    for (p, v) in &at {
                        let row = [1.0, p[0] / 100.0, p[1] / 100.0];
                        for r in 0..3 {
                            for c in 0..3 {
                                a[r][c] +=
                                    row[r] * row[c] + if r == c && r > 0 { 1e-3 } else { 0.0 };
                            }
                            b[r] += row[r] * v[i];
                        }
                    }
                    crate::camera::solve(a, b).map(|x| [x[0], x[1] / 100.0, x[2] / 100.0])
                })
                .collect::<Option<_>>()?;
            let paper = Paper([fitted[0], fitted[1], fitted[2]]);
            let off = |(p, v): &(P2, [f64; 3])| {
                let w = paper.at(*p);
                (0..3)
                    .map(|i| (v[i] / w[i] - 1.0).abs())
                    .fold(0f64, f64::max)
            };
            let before = at.len();
            let keep: Vec<_> = at.iter().filter(|x| off(x) < 0.12).cloned().collect();
            if keep.len() == before || keep.len() < 6 {
                return Some(paper);
            }
            at = keep;
        }
        None
    }

    fn at(&self, p: P2) -> [f64; 3] {
        self.0.map(|c| (c[0] + c[1] * p[0] + c[2] * p[1]).max(20.0))
    }

    /// How different a color is from the paper there: 0 the same.
    fn off(&self, p: P2, c: [f32; 3]) -> f64 {
        let w = self.at(p);
        let r: [f64; 3] = std::array::from_fn(|i| f64::from(c[i]) / w[i]);
        let gray = (r[0] + r[1] + r[2]) / 3.0;
        let tint = r.iter().map(|v| (v - gray).abs()).fold(0f64, f64::max);
        // A tint is never a shadow: it counts for more.
        (1.0 - gray).abs().max(tint * 2.5)
    }
}

pub struct Found {
    pub loops: Vec<Loop>,
    /// Level that parts paper from part (0 … 1).
    pub level: f64,
    /// Size of a pixel on the table (mm).
    pub fine: f64,
}

/// `thick`: the part's thickness (mm); its upper edge is nearer to the camera than the paper.
pub fn trace(pic: &Picture, fit: &Fit, marks: &[Mark], thick: f64) -> Option<Found> {
    let cam = &fit.camera;
    let paper = Paper::read(pic, fit, marks)?;
    let eye = cam.place();

    // What of the table to look at: around the sheets, as far as the photo shows it.
    let (mut lo, mut hi) = ([f64::MAX; 2], [f64::MIN; 2]);
    for s in &fit.sheets {
        for p in [
            [0.0, 0.0],
            [sheet::WIDTH, 0.0],
            [sheet::WIDTH, sheet::HEIGHT],
            [0.0, sheet::HEIGHT],
        ] {
            let q = lay(&s.1, p);
            for i in 0..2 {
                lo[i] = lo[i].min(q[i]);
                hi[i] = hi[i].max(q[i]);
            }
        }
    }
    for i in 0..2 {
        lo[i] -= 60.0;
        hi[i] += 60.0;
    }
    let fine = eye[2] / cam.f;
    let step = fine.max(((hi[0] - lo[0]) * (hi[1] - lo[1]) / MOST).sqrt());
    let (w, h) = (
        ((hi[0] - lo[0]) / step) as usize,
        ((hi[1] - lo[1]) / step) as usize,
    );
    let spot = |x: usize, y: usize| {
        [
            lo[0] + (x as f64 + 0.5) * step,
            lo[1] + (y as f64 + 0.5) * step,
        ]
    };
    let mut off = vec![-1f32; w * h];
    for y in 0..h {
        for x in 0..w {
            let p = spot(x, y);
            let q = cam.project([p[0], p[1], 0.0]);
            if let Some(c) = pic.at(q[0], q[1]) {
                off[y * w + x] = paper.off(p, c) as f32;
            }
        }
    }
    // The marks seen are paper.
    for m in marks {
        let at = fit.sheets.iter().find(|s| s.0 == m.sheet)?.1;
        let c = sheet::corners(m.index);
        let grow = 1.0;
        let n = ((sheet::MARK + 2.0 * grow) / step * 1.5) as usize;
        for i in 0..=n {
            for k in 0..=n {
                let s = sheet::MARK + 2.0 * grow;
                let p = lay(
                    &at,
                    [
                        c[3][0] - grow + s * i as f64 / n as f64,
                        c[3][1] - grow + s * k as f64 / n as f64,
                    ],
                );
                let (x, y) = ((p[0] - lo[0]) / step, (p[1] - lo[1]) / step);
                if x >= 0.0 && y >= 0.0 && x < w as f64 && y < h as f64 {
                    off[y as usize * w + x as usize] = 0.0;
                }
            }
        }
    }
    // Marks not read are covered in part: black there may be print or part. What lies next to it on
    // white decides, and the edge is not measured there (the pieces beside it carry it across).
    let codes = sheet::codes();
    let mut blind: Vec<([f64; 3], P2)> = Vec::new();
    for (s, at) in &fit.sheets {
        for i in (0..sheet::MARKS).filter(|i| !marks.iter().any(|m| m.sheet == *s && m.index == *i))
        {
            blind.push((*at, sheet::place(i)));
            let c = sheet::place(i);
            let mut set = Vec::new();
            let n = (sheet::MARK / step * 1.5) as usize;
            for u in 0..=n {
                for v in 0..=n {
                    let q = [
                        c[0] + sheet::MARK * u as f64 / n as f64,
                        c[1] + sheet::MARK * v as f64 / n as f64,
                    ];
                    let near = |q: P2| {
                        (-1..=1).any(|a| {
                            (-1..=1).any(|b| {
                                sheet::black(
                                    &codes,
                                    *s,
                                    [q[0] + f64::from(a) * 0.7, q[1] + f64::from(b) * 0.7],
                                )
                            })
                        })
                    };
                    let cell = |q: P2| {
                        let p = lay(at, q);
                        let (x, y) = ((p[0] - lo[0]) / step, (p[1] - lo[1]) / step);
                        (x >= 0.0 && y >= 0.0 && x < w as f64 && y < h as f64)
                            .then(|| y as usize * w + x as usize)
                    };
                    if !near(q) {
                        continue;
                    }
                    let white = (1..12).find_map(|r| {
                        let r = f64::from(r) * 0.5;
                        [[r, 0.0], [-r, 0.0], [0.0, r], [0.0, -r]]
                            .into_iter()
                            .map(|d| [q[0] + d[0], q[1] + d[1]])
                            .find(|q| !near(*q))
                            .and_then(cell)
                    });
                    if let (Some(k), Some(from)) = (cell(q), white) {
                        set.push((k, off[from]));
                    }
                }
            }
            for (k, v) in set {
                off[k] = v;
            }
        }
    }
    let unsure = |p: P2| {
        blind.iter().any(|(at, c)| {
            let (sin, cos) = at[2].sin_cos();
            let d = [p[0] - at[0], p[1] - at[1]];
            let q = [
                d[0] * cos + d[1] * sin - c[0],
                -d[0] * sin + d[1] * cos - c[1],
            ];
            q.iter().all(|v| (-1.5..sheet::MARK + 1.5).contains(v))
        })
    };
    let level = otsu(&off).clamp(0.12, 0.45);
    let part = |k: usize| off[k] >= level as f32 || off[k] < 0.0;
    let found = areas(w, h, part);
    let inner = |a: &crate::picture::Area| a.x0 > 0 && a.y0 > 0 && a.x1 + 1 < w && a.y1 + 1 < h;
    let mm2 = step * step;
    let mut loops = Vec::new();
    let look = |s: P2| {
        let q = cam.project([s[0], s[1], 0.0]);
        pic.at(q[0], q[1]).map_or(0.0, |c| paper.off(s, c)) * 255.0
    };
    let mut take = |list: &crate::picture::Areas, id: usize, hole: bool| {
        let a = list.list[id];
        let inside = |x: i64, y: i64| {
            x >= 0
                && y >= 0
                && x < w as i64
                && y < h as i64
                && list.label[y as usize * w + x as usize] == id as u32 + 1
        };
        let Some(x) = (a.x0..=a.x1).find(|x| inside(*x as i64, a.y0 as i64)) else {
            return;
        };
        // Rows run upwards here (y as on the table): the walk goes counter-clockwise.
        let raw: Vec<P2> = border(inside, (x as i64, a.y0 as i64))
            .iter()
            .map(|p| [lo[0] + p.0 as f64 * step, lo[1] + p.1 as f64 * step])
            .collect();
        let n = raw.len();
        // Rounds off the stairs of the pixels, for the direction of the edge.
        let soft: Vec<P2> = (0..n)
            .map(|i| {
                let mut s = [0.0; 2];
                for k in 0..7 {
                    let p = raw[(i + n + k - 3) % n];
                    s = [s[0] + p[0] / 7.0, s[1] + p[1] / 7.0];
                }
                s
            })
            .collect();
        let mut pts = Vec::with_capacity(n);
        for i in 0..n {
            let (p, q) = (soft[(i + n - 4) % n], soft[(i + 4) % n]);
            let d = sub(q, p);
            let l = (d[0] * d[0] + d[1] * d[1]).sqrt();
            if l < 1e-9 {
                continue;
            }
            // Out of the material: to the right of the way for the outside, to the left for a hole.
            let mut out = [d[1] / l, -d[0] / l];
            if hole {
                out = [-out[0], -out[1]];
            }
            let at = soft[i];
            if unsure(at) {
                continue;
            }
            // From paper into the material, in pixels of the photo.
            let Some(s) = edge_at(
                |s| look([at[0] - out[0] * s * fine, at[1] - out[1] * s * fine]),
                6.0,
            ) else {
                continue;
            };
            let e = [at[0] - out[0] * s * fine, at[1] - out[1] * s * fine];
            // Where the side of the part shows, its foot on the paper is the edge seen;
            // elsewhere it is the upper edge, nearer to the camera.
            let to_eye = sub([eye[0], eye[1]], e);
            pts.push(if to_eye[0] * out[0] + to_eye[1] * out[1] > 0.0 {
                e
            } else {
                let k = (eye[2] - thick) / eye[2];
                [eye[0] - to_eye[0] * k, eye[1] - to_eye[1] * k]
            });
        }
        if pts.len() > 20 {
            loops.push(Loop { pts, hole });
        }
    };
    for (i, a) in found.list.iter().enumerate() {
        if !inner(a) || (a.n as f64) * mm2 < 80.0 {
            continue;
        }
        // A shadow beside the part is darker than paper but lighter than a dark part: what
        // belongs to it is near the part's own level.
        let id = i as u32 + 1;
        let mut own: Vec<f32> = (0..w * h)
            .filter(|k| found.label[*k] == id)
            .map(|k| off[k])
            .collect();
        let mid = own.len() / 2;
        let m = *own.select_nth_unstable_by(mid, f32::total_cmp).1;
        let lev = (0.72 * m).max(level as f32);
        let body = areas(w, h, |k| found.label[k] == id && off[k] >= lev);
        let Some(big) = (0..body.list.len()).max_by_key(|k| body.list[*k].n) else {
            continue;
        };
        take(&body, big, false);
        let b = body.list[big];
        let ground = areas(w, h, |k| body.label[k] != big as u32 + 1);
        for (k, g) in ground.list.iter().enumerate() {
            // Light spots in the part, not joined to the paper around it.
            if inner(g)
                && g.x0 > b.x0
                && g.x1 < b.x1
                && g.y0 > b.y0
                && g.y1 < b.y1
                && g.n as f64 * mm2 > 3.0
            {
                take(&ground, k, true);
            }
        }
    }
    Some(Found { loops, level, fine })
}

/// The level that parts two groups of values best.
fn otsu(v: &[f32]) -> f64 {
    let mut hist = [0f64; 256];
    for x in v.iter().filter(|x| **x >= 0.0) {
        hist[(x.min(1.0) * 255.0) as usize] += 1.0;
    }
    let all: f64 = hist.iter().sum();
    let sum: f64 = hist.iter().enumerate().map(|(i, n)| i as f64 * n).sum();
    let (mut n0, mut s0, mut best, mut at) = (0.0, 0.0, 0.0, 64usize);
    for (i, n) in hist.iter().enumerate() {
        n0 += n;
        s0 += i as f64 * n;
        let n1 = all - n0;
        if n0 == 0.0 || n1 <= 0.0 {
            continue;
        }
        let d = s0 / n0 - (sum - s0) / n1;
        if n0 * n1 * d * d > best {
            best = n0 * n1 * d * d;
            at = i;
        }
    }
    at as f64 / 255.0
}

pub fn area(p: &[P2]) -> f64 {
    (0..p.len())
        .map(|i| cross(p[i], p[(i + 1) % p.len()]))
        .sum::<f64>()
        / 2.0
}
