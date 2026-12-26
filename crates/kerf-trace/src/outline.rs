//! The part's edge on the sheet, in mm.

use crate::P2;
use crate::camera::Fit;
use crate::marks::{Mark, cross, dist2, edge_at, sub};
use crate::picture::{Area, Areas, Picture, Plane, areas, border};
use crate::sheet;

/// A closed edge of the part, counter-clockwise for the outside and for holes alike.
#[derive(Clone, Debug)]
pub struct Loop {
    pub pts: Vec<P2>,
    pub hole: bool,
    /// Stretches where the edge is a guess.
    pub weak: Vec<Weak>,
}

/// A stretch of an edge that the photo does not show clearly.
#[derive(Clone, Copy, Debug)]
pub struct Weak {
    pub from: P2,
    pub to: P2,
    pub mid: P2,
    /// Its length (mm).
    pub len: f64,
    /// A mark covered in part lies there; the pieces beside it may carry the edge across.
    pub covered: bool,
}

/// What to look for.
#[derive(Clone, Copy, Debug, Default)]
pub struct Ask {
    /// The part's thickness (mm); its upper edge is nearer to the camera than the paper.
    pub thick: f64,
    /// Steps by which more (+) or less (-) of the picture counts as part.
    pub wider: i32,
    /// Not the part but a line drawn around it: how far the line's middle lies off the edge (mm).
    pub pen: Option<f64>,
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
                    let q = fit.put(&s.1, p);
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
                    fit.put(&s.1, mid),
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

/// The table from straight above: how different each spot is from paper (negative: not in the photo).
struct Field {
    lo: P2,
    step: f64,
    w: usize,
    h: usize,
    off: Vec<f32>,
}

impl Field {
    fn read(pic: &Picture, fit: &Fit, paper: &Paper, fine: f64) -> Field {
        let (lo, hi) = reach(fit);
        let step = fine.max(((hi[0] - lo[0]) * (hi[1] - lo[1]) / MOST).sqrt());
        let (w, h) = (
            ((hi[0] - lo[0]) / step) as usize,
            ((hi[1] - lo[1]) / step) as usize,
        );
        let mut off = vec![-1f32; w * h];
        for y in 0..h {
            for x in 0..w {
                let p = [
                    lo[0] + (x as f64 + 0.5) * step,
                    lo[1] + (y as f64 + 0.5) * step,
                ];
                let q = fit.camera.project([p[0], p[1], 0.0]);
                if let Some(c) = pic.at(q[0], q[1]) {
                    off[y * w + x] = paper.off(p, c) as f32;
                }
            }
        }
        Field {
            lo,
            step,
            w,
            h,
            off,
        }
    }

    fn cell(&self, p: P2) -> Option<usize> {
        let (x, y) = (
            (p[0] - self.lo[0]) / self.step,
            (p[1] - self.lo[1]) / self.step,
        );
        (x >= 0.0 && y >= 0.0 && x < self.w as f64 && y < self.h as f64)
            .then(|| y as usize * self.w + x as usize)
    }

    /// The border of an area, on the table, counter-clockwise: rows run upwards here (y as on the
    /// table).
    fn around(&self, list: &Areas, id: usize) -> Vec<P2> {
        let a = list.list[id];
        let inside = |x: i64, y: i64| {
            x >= 0
                && y >= 0
                && x < self.w as i64
                && y < self.h as i64
                && list.label[y as usize * self.w + x as usize] == id as u32 + 1
        };
        let Some(x) = (a.x0..=a.x1).find(|x| inside(*x as i64, a.y0 as i64)) else {
            return Vec::new();
        };
        border(inside, (x as i64, a.y0 as i64))
            .iter()
            .map(|p| {
                [
                    self.lo[0] + p.0 as f64 * self.step,
                    self.lo[1] + p.1 as f64 * self.step,
                ]
            })
            .collect()
    }
}

/// What of the table to look at: around the sheets.
pub fn reach(fit: &Fit) -> (P2, P2) {
    let (mut lo, mut hi) = ([f64::MAX; 2], [f64::MIN; 2]);
    for s in &fit.sheets {
        for p in [
            [0.0, 0.0],
            [sheet::WIDTH, 0.0],
            [sheet::WIDTH, sheet::HEIGHT],
            [0.0, sheet::HEIGHT],
        ] {
            let q = fit.put(&s.1, p);
            for i in 0..2 {
                lo[i] = lo[i].min(q[i] - 60.0);
                hi[i] = hi[i].max(q[i] + 60.0);
            }
        }
    }
    (lo, hi)
}

/// Whether a place lies on one of these marks (or right beside it).
fn on_mark(fit: &Fit, list: &[([f64; 3], P2)], p: P2) -> bool {
    list.iter().any(|(at, c)| {
        let (sin, cos) = at[2].sin_cos();
        let d = [p[0] - at[0], p[1] - at[1]];
        let q = [
            (d[0] * cos + d[1] * sin) / fit.scale - c[0],
            (-d[0] * sin + d[1] * cos) / fit.scale - c[1],
        ];
        q.iter().all(|v| (-1.5..sheet::MARK + 1.5).contains(v))
    })
}

/// A point of a border: where it is and which way is out of the area it goes round.
fn walk(raw: &[P2]) -> Vec<(P2, P2)> {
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
    (0..n)
        .filter_map(|i| {
            let d = sub(soft[(i + 4) % n], soft[(i + n - 4) % n]);
            let l = (d[0] * d[0] + d[1] * d[1]).sqrt();
            // Counter-clockwise: outside is to the right of the way.
            (l > 1e-9).then(|| (soft[i], [d[1] / l, -d[0] / l]))
        })
        .collect()
}

/// How a point of an edge was come by.
#[derive(Clone, Copy, PartialEq)]
enum Sure {
    Yes,
    /// Under a mark that is covered in part.
    Covered,
    No,
}

/// Stretches of points that are not sure, ends that nearly touch taken as one.
fn weak(raw: &[(P2, Sure)]) -> Vec<Weak> {
    let n = raw.len();
    // One point says little: what most of its neighbours say counts.
    let at: Vec<(P2, Sure)> = (0..n)
        .map(|i| {
            let near = (0..=12).map(|k| raw[(i + n * 6 + k - 6) % n].1);
            let bad = near.filter(|s| *s == Sure::No).count();
            let own = match raw[i].1 {
                Sure::Covered => Sure::Covered,
                _ if bad > 6 => Sure::No,
                _ => Sure::Yes,
            };
            (raw[i].0, own)
        })
        .collect();
    let Some(from) = (0..n).find(|i| at[*i].1 == Sure::Yes) else {
        return at
            .first()
            .map(|p| Weak {
                from: p.0,
                to: at[n - 1].0,
                mid: at[n / 2].0,
                len: f64::MAX,
                covered: false,
            })
            .into_iter()
            .collect();
    };
    let gap = |a: usize, b: usize| dist2(at[a % n].0, at[b % n].0).sqrt();
    let mut runs: Vec<(usize, usize)> = Vec::new();
    for i in from..from + n {
        if at[i % n].1 == Sure::Yes {
            continue;
        }
        match runs.last_mut() {
            Some(r) if r.1 + 1 == i || gap(r.1, i) < 3.0 => r.1 = i,
            _ => runs.push((i, i)),
        }
    }
    runs.iter()
        .map(|&(a, b)| {
            let bad = (a..=b).filter(|i| at[i % n].1 == Sure::No).count();
            Weak {
                from: at[a % n].0,
                to: at[b % n].0,
                mid: at[(a + b) / 2 % n].0,
                len: (a..b)
                    .map(|i| gap(i, i + 1))
                    .sum::<f64>()
                    .min(4.0 * (b - a) as f64),
                covered: bad * 3 < b - a + 1,
            }
        })
        .filter(|w| w.len > 3.0)
        .collect()
}

pub fn trace(pic: &Picture, fit: &Fit, marks: &[Mark], ask: Ask) -> Option<Found> {
    let paper = Paper::read(pic, fit, marks)?;
    let fine = fit.camera.place()[2] / fit.camera.f;
    let field = Field::read(pic, fit, &paper, fine);
    match ask.pen {
        Some(beside) => Some(line_around(
            pic, fit, &paper, &field, fine, ask.wider, beside,
        )),
        None => part(pic, fit, marks, &paper, field, fine, ask),
    }
}

/// Least step of an edge against the part's own level, and least sharpness against that of the
/// marks, for it to be a clear one.
const FAINT: f64 = 0.2;
const SOFT: f64 = 0.6;

/// The step at an edge (in 2.5 px to each side), and how much of it is done in the innermost part.
fn rise(at: impl Fn(f64) -> f64, s: f64) -> (f64, f64) {
    let jump = at(s + 2.5) - at(s - 2.5);
    (jump, (at(s + 0.75) - at(s - 0.75)) / jump.max(1.0))
}

/// How sharp the edges of the marks are in the photo.
fn crisp(pic: &Picture, fit: &Fit, marks: &[Mark], fine: f64) -> f64 {
    let mut all: Vec<f64> = Vec::new();
    for m in marks {
        let Some(s) = fit.sheets.iter().find(|s| s.0 == m.sheet) else {
            continue;
        };
        let c = sheet::corners(m.index);
        for (a, b, o) in [
            (0, 1, [0.0, 1.0]),
            (1, 2, [1.0, 0.0]),
            (2, 3, [0.0, -1.0]),
            (3, 0, [-1.0, 0.0]),
        ] {
            for k in 1..8 {
                let t = f64::from(k) / 8.0;
                let e = [
                    c[a][0] + (c[b][0] - c[a][0]) * t,
                    c[a][1] + (c[b][1] - c[a][1]) * t,
                ];
                // From the paper into the mark.
                let look = |d: f64| {
                    let p = fit.put(&s.1, [e[0] - o[0] * d * fine, e[1] - o[1] * d * fine]);
                    let q = fit.camera.project([p[0], p[1], 0.0]);
                    pic.at(q[0], q[1])
                        .map_or(0.0, |c| 255.0 - f64::from(c[0] + c[1] + c[2]) / 3.0)
                };
                if let Some(d) = edge_at(look, 4.0) {
                    all.push(rise(look, d).1);
                }
            }
        }
    }
    if all.is_empty() {
        return 0.6;
    }
    all.sort_by(f64::total_cmp);
    all[all.len() / 2]
}

fn part(
    pic: &Picture,
    fit: &Fit,
    marks: &[Mark],
    paper: &Paper,
    mut field: Field,
    fine: f64,
    ask: Ask,
) -> Option<Found> {
    let cam = &fit.camera;
    let eye = cam.place();
    let step = field.step;
    // The marks seen are paper.
    for m in marks {
        let at = fit.sheets.iter().find(|s| s.0 == m.sheet)?.1;
        let c = sheet::corners(m.index);
        let grow = 1.0;
        let n = ((sheet::MARK + 2.0 * grow) / step * 1.5) as usize;
        for i in 0..=n {
            for k in 0..=n {
                let s = sheet::MARK + 2.0 * grow;
                let p = fit.put(
                    &at,
                    [
                        c[3][0] - grow + s * i as f64 / n as f64,
                        c[3][1] - grow + s * k as f64 / n as f64,
                    ],
                );
                if let Some(k) = field.cell(p) {
                    field.off[k] = 0.0;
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
            let c = sheet::place(i);
            blind.push((*at, c));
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
                    if !near(q) {
                        continue;
                    }
                    let white = (1..12).find_map(|r| {
                        let r = f64::from(r) * 0.5;
                        [[r, 0.0], [-r, 0.0], [0.0, r], [0.0, -r]]
                            .into_iter()
                            .map(|d| [q[0] + d[0], q[1] + d[1]])
                            .find(|q| !near(*q))
                            .and_then(|q| field.cell(fit.put(at, q)))
                    });
                    if let (Some(k), Some(from)) = (field.cell(fit.put(at, q)), white) {
                        set.push((k, field.off[from]));
                    }
                }
            }
            for (k, v) in set {
                field.off[k] = v;
            }
        }
    }
    let Field { w, h, off, .. } = &field;
    let (w, h) = (*w, *h);
    let nudge = 0.85f64.powi(ask.wider);
    let level = (otsu(off) * nudge).clamp(0.08, 0.6);
    let found = areas(w, h, |k| off[k] >= level as f32 || off[k] < 0.0);
    let inner = |a: &Area| a.x0 > 0 && a.y0 > 0 && a.x1 + 1 < w && a.y1 + 1 < h;
    let mm2 = step * step;
    let crisp = crisp(pic, fit, marks, fine);
    let mut loops = Vec::new();
    let look = |s: P2| {
        let q = cam.project([s[0], s[1], 0.0]);
        pic.at(q[0], q[1]).map_or(0.0, |c| paper.off(s, c)) * 255.0
    };
    let mut take = |list: &Areas, id: usize, hole: bool, own: f64| {
        let raw = field.around(list, id);
        let mut pts: Vec<(P2, Sure)> = Vec::with_capacity(raw.len());
        for (at, out) in walk(&raw) {
            // Out of the material.
            let out = if hole { [-out[0], -out[1]] } else { out };
            let into = |s: f64| [at[0] - out[0] * s * fine, at[1] - out[1] * s * fine];
            // The upper edge is nearer to the camera; where the side of the part shows, its foot
            // on the paper is the edge seen.
            let lift = |e: P2| {
                let to_eye = sub([eye[0], eye[1]], e);
                if to_eye[0] * out[0] + to_eye[1] * out[1] > 0.0 {
                    return e;
                }
                let k = (eye[2] - ask.thick) / eye[2];
                [eye[0] - to_eye[0] * k, eye[1] - to_eye[1] * k]
            };
            if on_mark(fit, &blind, at) {
                pts.push((lift(at), Sure::Covered));
                continue;
            }
            // From paper into the material, in pixels of the photo.
            let Some(s) = edge_at(|s| look(into(s)), 6.0) else {
                pts.push((lift(at), Sure::No));
                continue;
            };
            // A part's edge is as sharp as the photo; the rim of a shadow is not.
            // Over a little of its length, against the grain of the photo.
            let mean = |s: f64| {
                let q = into(s);
                (-2..=2)
                    .map(|k| {
                        let t = f64::from(k) * 0.4;
                        look([q[0] - out[1] * t, q[1] + out[0] * t])
                    })
                    .sum::<f64>()
                    / 5.0
            };
            let (jump, sharp) = rise(mean, s);
            pts.push((
                lift(into(s)),
                if jump < FAINT * own * 255.0 || sharp < SOFT * crisp {
                    Sure::No
                } else {
                    Sure::Yes
                },
            ));
        }
        finish(&mut loops, &pts, hole);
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
        let lev = (0.72 * nudge as f32 * m).max(level as f32);
        let body = areas(w, h, |k| found.label[k] == id && off[k] >= lev);
        let Some(big) = (0..body.list.len()).max_by_key(|k| body.list[*k].n) else {
            continue;
        };
        take(&body, big, false, f64::from(m));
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
                take(&ground, k, true, f64::from(m));
            }
        }
    }
    Some(Found { loops, level, fine })
}

/// Sorts the points of an edge into a loop, unless too few of them are any good.
fn finish(loops: &mut Vec<Loop>, at: &[(P2, Sure)], hole: bool) {
    // Guesses count as points only where there is nothing better: a shadow's edge is still an edge.
    let pts: Vec<P2> = at
        .iter()
        .filter(|p| p.1 != Sure::Covered)
        .map(|p| p.0)
        .collect();
    if pts.len() > 20 {
        loops.push(Loop {
            pts,
            hole,
            weak: weak(at),
        });
    }
}

/// How far a drawn line may be torn (mm): bridged when looking for what it goes round.
const TORN: f64 = 0.7;

/// The part's edge from a line drawn around it with a pen, part taken away.
fn line_around(
    pic: &Picture,
    fit: &Fit,
    paper: &Paper,
    field: &Field,
    fine: f64,
    wider: i32,
    beside: f64,
) -> Found {
    let (w, h, step) = (field.w, field.h, field.step);
    // A thin line is darker than the paper right around it, whatever shade lies on both.
    let near = Plane {
        w,
        h,
        v: field.off.iter().map(|v| v.max(0.0)).collect(),
    }
    .mean((5.0 / step) as usize);
    let level = 0.09 * 0.8f64.powi(wider);
    let dark: Vec<bool> = (0..w * h)
        .map(|k| field.off[k] < 0.0 || f64::from(field.off[k] - near.v[k]) > level)
        .collect();
    // Wider by half a tear on each side.
    let grown = Plane {
        w,
        h,
        v: dark.iter().map(|d| f32::from(u8::from(*d))).collect(),
    }
    .mean((TORN / 2.0 / step).ceil().max(1.0) as usize);
    let line = |k: usize| grown.v[k] > 1e-4;
    let ground = areas(w, h, |k| !line(k));
    let marks: Vec<([f64; 3], P2)> = fit
        .sheets
        .iter()
        .flat_map(|s| (0..sheet::MARKS).map(|i| (s.1, sheet::place(i))))
        .collect();
    let look = |s: P2| {
        let q = fit.camera.project([s[0], s[1], 0.0]);
        pic.at(q[0], q[1]).map_or(0.0, |c| paper.off(s, c))
    };
    let rounds: Vec<(Vec<P2>, f64)> = ground
        .list
        .iter()
        .enumerate()
        .filter(|(_, a)| {
            a.x0 > 0 && a.y0 > 0 && a.x1 + 1 < w && a.y1 + 1 < h && a.n as f64 * step * step > 6.0
        })
        .map(|(i, _)| field.around(&ground, i))
        // The white fields of a mark are no part, nor is the sheet on a dark table.
        .filter(|r| {
            r.len() > 20
                && !r.iter().all(|p| on_mark(fit, &marks, *p))
                && marks
                    .iter()
                    .filter(|(at, c)| {
                        let half = sheet::MARK / 2.0;
                        within(fit.put(at, [c[0] + half, c[1] + half]), r)
                    })
                    .count()
                    < sheet::MARKS / 2
        })
        .map(|r| {
            let a = area(&r);
            (r, a)
        })
        .collect();
    let mut loops = Vec::new();
    for (i, (raw, size)) in rounds.iter().enumerate() {
        // Inside another line it is a hole, inside two of them a part again.
        let deep = rounds
            .iter()
            .enumerate()
            .filter(|(k, o)| *k != i && o.1 > *size && within(raw[0], &o.0))
            .count();
        let hole = deep % 2 == 1;
        let mut pts: Vec<(P2, Sure)> = Vec::with_capacity(raw.len());
        for (at, out) in walk(raw) {
            if on_mark(fit, &marks, at) {
                pts.push((at, Sure::Covered));
                continue;
            }
            // The middle of the line's dark, outside of what it goes round.
            const N: usize = 48;
            let long = TORN + 3.0;
            let v: Vec<f64> = (0..=N)
                .map(|k| {
                    let s = long * k as f64 / N as f64 - 0.4;
                    look([at[0] + out[0] * s, at[1] + out[1] * s])
                })
                .collect();
            let base = v[0].min(v[N]).max(0.0);
            let top = (0..N * 2 / 3)
                .max_by(|a, b| v[*a].total_cmp(&v[*b]))
                .unwrap_or(0);
            let half = base + (v[top] - base) * 0.4;
            let from = (0..=top).rev().take_while(|k| v[*k] > half).last();
            let to = (top..=N).take_while(|k| v[*k] > half).last();
            let (Some(a), Some(b)) = (from, to) else {
                pts.push((at, Sure::No));
                continue;
            };
            let (mut sum, mut all) = (0.0, 0.0);
            for (k, x) in v.iter().enumerate().take(b + 1).skip(a) {
                sum += (x - half) * k as f64;
                all += x - half;
            }
            let s = long * (sum / all) / N as f64 - 0.4;
            // The pen ran along the outside of the part, and along the inside of a hole.
            let s = if hole { s + beside } else { s - beside };
            pts.push((
                [at[0] + out[0] * s, at[1] + out[1] * s],
                if v[top] - base < level * 0.6 {
                    Sure::No
                } else {
                    Sure::Yes
                },
            ));
        }
        finish(&mut loops, &pts, hole);
    }
    Found { loops, level, fine }
}

/// Whether a point lies in a closed line.
pub fn within(p: P2, ring: &[P2]) -> bool {
    let mut odd = false;
    for (i, b) in ring.iter().enumerate() {
        let a = ring[(i + ring.len() - 1) % ring.len()];
        if (a[1] > p[1]) != (b[1] > p[1])
            && p[0] < a[0] + (p[1] - a[1]) * (b[0] - a[0]) / (b[1] - a[1])
        {
            odd = !odd;
        }
    }
    odd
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
