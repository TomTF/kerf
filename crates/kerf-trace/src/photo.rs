//! From a photo to shapes in mm: the one way in for the app and the browser.

use crate::P2;
use crate::camera::{self, Fit};
use crate::fit::{Edge, Seg, calm, edge};
use crate::marks::{self, Mark, dist2, sub};
use crate::outline::{self, Ask, reach};
use crate::picture::Picture;
use serde::Serialize;

/// Focal length of a phone's usual lens against the longer side of its picture.
const LENS: f64 = 0.75;
/// How far off that may be, and how far when the photo itself names it (share of it).
const GUESSED: f64 = 0.1;
const NAMED: f64 = 0.03;

/// A photo in which the sheet was found.
pub struct Photo {
    pic: Picture,
    marks: Vec<Mark>,
    fit: Fit,
    /// The photo as coarse as an edge needs it.
    coarse: Option<(Picture, Fit)>,
}

/// One closed edge. All places are in the part's own directions: its long straight sides level or
/// upright, the lower left of its largest outline at 0, 0.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Shape {
    pub hole: bool,
    pub edge: Edge,
    /// Of a line drawn by hand: its points, and its edge without the shake.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub drawn: Option<Drawn>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Drawn {
    pub points: Vec<P2>,
    pub calm: Edge,
}

/// A place where the edge is a guess, for the operator to look at.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Spot {
    pub shape: usize,
    pub at: P2,
    pub len: f64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Part {
    /// The largest outline first, then whatever else there is by size.
    pub shapes: Vec<Shape>,
    pub spots: Vec<Spot>,
    /// How much of the edges is a guess (0 … 1).
    pub guessed: f64,
    /// Lines drawn by hand that go round nothing, and are left out.
    pub open: Vec<Vec<P2>>,
    /// What the photo shows of the table: lower left and upper right.
    pub lo: P2,
    pub hi: P2,
    frame: Frame,
}

/// Where the part's own directions lie on the table.
#[derive(Clone, Copy, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Frame {
    pub turn: f64,
    pub from: P2,
}

impl Frame {
    fn own(&self, p: P2) -> P2 {
        let (s, c) = self.turn.sin_cos();
        [
            p[0] * c + p[1] * s - self.from[0],
            -p[0] * s + p[1] * c - self.from[1],
        ]
    }
    fn table(&self, p: P2) -> P2 {
        let (s, c) = self.turn.sin_cos();
        let q = [p[0] + self.from[0], p[1] + self.from[1]];
        [q[0] * c - q[1] * s, q[0] * s + q[1] * c]
    }
    fn edge(&self, e: &Edge) -> Edge {
        match e {
            Edge::Circle { c, r, off } => Edge::Circle {
                c: self.own(*c),
                r: *r,
                off: *off,
            },
            Edge::Path { segs, off } => Edge::Path {
                segs: segs
                    .iter()
                    .map(|s| match *s {
                        Seg::Line { a, b } => Seg::Line {
                            a: self.own(a),
                            b: self.own(b),
                        },
                        Seg::Arc { a, b, c, r, ccw } => Seg::Arc {
                            a: self.own(a),
                            b: self.own(b),
                            c: self.own(c),
                            r,
                            ccw,
                        },
                    })
                    .collect(),
                off: *off,
            },
        }
    }
}

impl Photo {
    /// `rgba`: the pixels, row by row. `scale`: measured over nominal width of the printed sheet.
    /// `lens`: focal length against the longer side, if the photo names it. The error is the
    /// number of marks seen: too few to say where the camera stood.
    pub fn read(
        rgba: &[u8],
        w: usize,
        h: usize,
        scale: f64,
        lens: Option<f64>,
    ) -> Result<Photo, usize> {
        if w < 100 || h < 100 || rgba.len() != w * h * 4 {
            return Err(0);
        }
        let rgb = rgba
            .as_chunks::<4>()
            .0
            .iter()
            .flat_map(|p| [p[0], p[1], p[2]])
            .collect();
        let pic = Picture { w, h, rgb };
        let marks = marks::find(&pic.gray());
        let long = w.max(h) as f64;
        let (f0, sure) = match lens.filter(|l| (0.3..8.0).contains(l)) {
            Some(l) => (l, NAMED),
            None => (LENS, GUESSED),
        };
        match camera::fit(&marks, w, h, f0 * long, sure, scale) {
            // A camera that explains the marks no better than this did not see our sheet.
            Some(fit) if fit.rms < long * 0.002 => Ok(Photo {
                coarse: outline::coarse(&pic, &fit),
                pic,
                marks,
                fit,
            }),
            _ => Err(marks.len()),
        }
    }

    pub fn marks(&self) -> usize {
        self.marks.len()
    }
    pub fn sheets(&self) -> usize {
        self.fit.sheets.len()
    }
    /// How far the marks lie from where a flat sheet would have them (mm).
    pub fn uneven(&self) -> f64 {
        self.fit.rms * self.fit.camera.place()[2] / self.fit.camera.f
    }

    /// The part on the sheet; `None` if there is none.
    pub fn trace(&self, ask: Ask) -> Option<Part> {
        // A drawn line is thin: there every pixel counts.
        let (pic, fit) = match &self.coarse {
            Some((pic, fit)) if ask.pen.is_none() && !ask.drawing => (pic, fit),
            _ => (&self.pic, &self.fit),
        };
        let found = outline::trace(pic, fit, &self.marks, ask)?;
        let mut list: Vec<(f64, bool, Edge, &outline::Loop, f64)> = found
            .loops
            .iter()
            .map(|l| {
                let n = l.pts.len();
                let round: f64 = (0..n)
                    .map(|i| dist2(l.pts[i], l.pts[(i + 1) % n]).sqrt())
                    .sum();
                let size = outline::area(&l.pts).abs();
                (size, l.hole, edge(&l.pts), l, round)
            })
            .collect();
        list.sort_by(|a, b| a.1.cmp(&b.1).then(b.0.total_cmp(&a.0)));
        let first = list.first().filter(|l| !l.1)?;
        let most = first.0;
        // Crumbs beside the part.
        list.retain(|l| l.1 || l.0 > most * 0.02);
        // A drawing lies as the sheet does: a stroke that is a little off says nothing else.
        let frame = if ask.drawing {
            let from = low(&list[0].2);
            Frame { turn: 0.0, from }
        } else {
            frame(&list[0].2)
        };

        let mut spots = Vec::new();
        let (mut bad, mut all) = (0.0, 0.0);
        for (i, (_, _, e, own, round)) in list.iter().enumerate() {
            all += round;
            for w in &own.weak {
                if !ask.drawing && ((w.covered && carried(e, w.from, w.to)) || turned(e, w)) {
                    continue;
                }
                bad += w.len.min(*round);
                spots.push(Spot {
                    shape: i,
                    at: frame.own(w.mid),
                    len: w.len.min(*round),
                });
            }
        }
        spots.sort_by(|a, b| b.len.total_cmp(&a.len));

        let (lo, hi) = reach(&self.fit);
        let corners = [lo, [hi[0], lo[1]], hi, [lo[0], hi[1]]].map(|p| frame.own(p));
        let least = |i: usize| corners.iter().map(|p| p[i]).fold(f64::MAX, f64::min);
        let most = |i: usize| corners.iter().map(|p| p[i]).fold(f64::MIN, f64::max);
        Some(Part {
            shapes: list
                .iter()
                .map(|l| Shape {
                    hole: l.1,
                    edge: frame.edge(&l.2),
                    drawn: ask.drawing.then(|| Drawn {
                        points: apart(&l.3.pts).into_iter().map(|p| frame.own(p)).collect(),
                        calm: frame.edge(&calm(&l.3.pts)),
                    }),
                })
                .collect(),
            spots,
            guessed: bad / f64::max(all, 1.0),
            open: found
                .open
                .iter()
                .map(|l| apart(l).into_iter().map(|p| frame.own(p)).collect())
                .collect(),
            lo: [least(0), least(1)],
            hi: [most(0), most(1)],
            frame,
        })
    }

    /// The photo seen from straight above, level with the part's upper side: `w` × `h` pixels RGBA
    /// from the upper left `at` (in the part's directions), `step` mm each. Clear where the photo
    /// ends.
    pub fn flat(&self, frame: Frame, thick: f64, at: P2, step: f64, w: usize, h: usize) -> Vec<u8> {
        let mut out = Vec::with_capacity(w * h * 4);
        for y in 0..h {
            for x in 0..w {
                let p = frame.table([
                    at[0] + (x as f64 + 0.5) * step,
                    at[1] - (y as f64 + 0.5) * step,
                ]);
                let q = self.fit.camera.project([p[0], p[1], thick]);
                match self.pic.at(q[0], q[1]) {
                    Some(c) => out.extend([c[0] as u8, c[1] as u8, c[2] as u8, 255]),
                    None => out.extend([0; 4]),
                }
            }
        }
        out
    }
}

impl Part {
    pub fn frame(&self) -> Frame {
        self.frame
    }
}

/// The directions of an outline: its straight sides level and upright as far as they agree, its
/// lower left at 0, 0.
fn frame(e: &Edge) -> Frame {
    let mut lines: Vec<(f64, f64)> = Vec::new();
    if let Edge::Path { segs, .. } = e {
        for s in segs {
            if let Seg::Line { a, b } = s {
                let d = sub(*b, *a);
                // The angle to the nearest quarter turn.
                let quarter = std::f64::consts::FRAC_PI_2;
                let t = d[1].atan2(d[0]);
                lines.push((t - (t / quarter).round() * quarter, d[0].hypot(d[1])));
            }
        }
    }
    // The direction most of the sides share.
    let near = |t: f64| {
        let (mut n, mut s) = (0.0, 0.0);
        for (u, l) in &lines {
            let d = (u - t + std::f64::consts::FRAC_PI_4).rem_euclid(std::f64::consts::FRAC_PI_2)
                - std::f64::consts::FRAC_PI_4;
            if d.abs() < 0.035 {
                n += l;
                s += l * d;
            }
        }
        (n, t + s / f64::max(n, 1e-9))
    };
    let turn = lines
        .iter()
        .map(|l| near(l.0))
        .max_by(|a, b| a.0.total_cmp(&b.0))
        .map_or(0.0, |b| b.1);
    let mut f = Frame {
        turn,
        from: [0.0; 2],
    };
    f.from = low(&f.edge(e));
    f
}

/// The lower left of what an edge covers.
fn low(e: &Edge) -> P2 {
    let mut lo = [f64::MAX; 2];
    let mut take = |p: P2| {
        for i in 0..2 {
            lo[i] = lo[i].min(p[i]);
        }
    };
    match *e {
        Edge::Circle { c, r, .. } => take([c[0] - r, c[1] - r]),
        Edge::Path { ref segs, .. } => {
            for s in segs {
                match *s {
                    Seg::Line { a, b } => {
                        take(a);
                        take(b);
                    }
                    Seg::Arc { a, b, c, r, ccw } => {
                        take(a);
                        take(b);
                        let at = |p: P2| (p[1] - c[1]).atan2(p[0] - c[0]);
                        let (from, to) = if ccw { (at(a), at(b)) } else { (at(b), at(a)) };
                        let long = (to - from).rem_euclid(std::f64::consts::TAU);
                        for (t, p) in [
                            (std::f64::consts::PI, [c[0] - r, c[1]]),
                            (-std::f64::consts::FRAC_PI_2, [c[0], c[1] - r]),
                        ] {
                            if (t - from).rem_euclid(std::f64::consts::TAU) < long {
                                take(p);
                            }
                        }
                    }
                }
            }
        }
    }
    lo
}

/// Points a third of a millimetre apart, enough to say what was meant.
fn apart(p: &[P2]) -> Vec<P2> {
    let mut out: Vec<P2> = Vec::new();
    for q in p {
        if out.last().is_none_or(|l| dist2(*l, *q) >= 0.1) {
            out.push(*q);
        }
    }
    out
}

/// Whether a short stretch only goes round a corner between two clear edges, or along one of them:
/// right at a corner no profile across the edge is clean.
fn turned(e: &Edge, w: &outline::Weak) -> bool {
    const SHORT: f64 = 8.0;
    if w.len > SHORT {
        return false;
    }
    let Edge::Path { segs, .. } = e else {
        return true;
    };
    let on = |s: &Seg, p: P2| off(s, p) < 0.5;
    // Clear for longer than the stretch in question.
    let long = |s: &Seg| {
        let (Seg::Line { a, b } | Seg::Arc { a, b, .. }) = s;
        dist2(*a, *b).sqrt() > 1.5 * w.len
    };
    let n = segs.len();
    (0..n).any(|i| {
        let (a, b) = (&segs[i], &segs[(i + 1) % n]);
        (long(a) && on(a, w.from) && on(a, w.to))
            || (long(a)
                && long(b)
                && ((on(a, w.from) && on(b, w.to)) || (on(b, w.from) && on(a, w.to))))
    })
}

/// How far a place lies from a line or arc.
fn off(s: &Seg, p: P2) -> f64 {
    match s {
        Seg::Line { a, b } => {
            let d = sub(*b, *a);
            let l2 = d[0] * d[0] + d[1] * d[1];
            let t = ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / l2.max(1e-9);
            let t = t.clamp(0.0, 1.0);
            dist2(p, [a[0] + d[0] * t, a[1] + d[1] * t]).sqrt()
        }
        Seg::Arc { c, r, .. } => (dist2(p, *c).sqrt() - r).abs(),
    }
}

/// Whether one line or arc leads from one place to the other: a covered stretch between them needs
/// no guess.
fn carried(e: &Edge, a: P2, b: P2) -> bool {
    const NEAR: f64 = 0.5;
    match e {
        Edge::Circle { .. } => true,
        Edge::Path { segs, .. } => segs
            .iter()
            .any(|s| [a, b].iter().all(|p| off(s, *p) < NEAR)),
    }
}
