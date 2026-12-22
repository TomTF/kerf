//! Rapids around parts already cut (Entwurf M13, Design-Konzept 12.8). A part cut free can tip
//! up; a rapid over it can catch the torch. So a rapid that would pass over or close to a free
//! part takes a way around it:
//!
//! - never over a free part: its contour plus [`Rules::hard`] is closed;
//! - wanted is [`Rules::want`] from it (air to the torch edge plus the torch radius); closer than
//!   that costs extra, the more the closer, so the way keeps away where there is room;
//! - start and end often lie close to a part (the lead-out just ended there, a neighbour 8 mm
//!   away): near them the way may be as close as they are;
//! - on the sheet: the way stays inside [`Rules::region`], which the cuts and their leads span.
//!
//! The way is searched on a grid (A*), then pulled straight; a rapid with no way around stays
//! straight, and the job check in the UI names it.

use crate::geom::{BBox, Contour, Vertex, arc_center};
use crate::order::{Legs, Node};
use std::cmp::Ordering;
use std::collections::{BinaryHeap, HashMap};

type P = (f64, f64);

/// What closer than [`Rules::want`] costs: a millimetre right at the contour counts this many
/// times more than one in the clear.
const WEIGHT: f64 = 4.0;
/// Moves are checked at points this far apart (mm).
const STEP: f64 = 0.5;
/// The grids searched, coarse first: at most about this many cells along the diagonal of the
/// area, none finer than the second number (mm). The fine one only when the coarse one finds no
/// way (a narrow gap between parts).
const GRIDS: [(f64, f64); 2] = [(200.0, 2.0), (500.0, 1.0)];
/// The search gives up after this many cells.
const MAX_NODES: usize = 1_500_000;

/// A contour cut already, flattened: rapids keep away from it.
pub(crate) struct Obstacle {
    /// Index of its toolpath in the job (contour number − 1).
    pub id: usize,
    pts: Vec<P>,
    bbox: BBox,
    /// The edges (index of their first point) by bands of [`BAND`] mm from the bottom of the box,
    /// so that a point asks only the edges near it.
    rows: Vec<Vec<u32>>,
}

/// Height of the bands the edges of an obstacle are sorted into.
const BAND: f64 = 10.0;
/// How far a chord may lie inside its arc when a contour is flattened.
const CHORD: f64 = 0.05;

impl Obstacle {
    pub fn new(id: usize, c: &Contour) -> Self {
        let n = c.verts.len();
        let mut pts = Vec::with_capacity(n * 4);
        for i in 0..n {
            let (a, b) = (c.verts[i], c.verts[(i + 1) % n]);
            pts.push((a.x, a.y));
            if a.b != 0.0 {
                let sweep = 4.0 * a.b.atan();
                let (ctr, r) = arc_center(a, b);
                let a0 = (a.y - ctr.1).atan2(a.x - ctr.0);
                // Pieces of the length whose chord lies [`CHORD`] inside the arc.
                let piece = (8.0 * r * CHORD).sqrt().max(0.2);
                let k = ((sweep.abs() * r / piece).ceil() as usize).clamp(2, 720);
                for j in 1..k {
                    let t = a0 + sweep * j as f64 / k as f64;
                    pts.push((ctr.0 + r * t.cos(), ctr.1 + r * t.sin()));
                }
            }
        }
        let bbox = c.bbox();
        let band = |y: f64| (((y - bbox.min_y) / BAND).floor().max(0.0)) as usize;
        let mut rows = vec![Vec::new(); band(bbox.max_y) + 1];
        let m = pts.len();
        for i in 0..m {
            let (a, b) = (pts[i], pts[(i + 1) % m]);
            let top = band(a.1.max(b.1)).min(rows.len() - 1);
            for row in &mut rows[band(a.1.min(b.1)).min(top)..=top] {
                row.push(i as u32);
            }
        }
        Self {
            id,
            pts,
            bbox,
            rows,
        }
    }

    /// Distance from the contour, negative inside, when it is less than `reach`; else a value of
    /// at least `reach` with the right sign. Asks only the edges near `p`.
    pub fn near(&self, p: P, reach: f64) -> f64 {
        let m = self.pts.len();
        let edge = |i: u32| (self.pts[i as usize], self.pts[(i as usize + 1) % m]);
        let row = |y: f64| ((y - self.bbox.min_y) / BAND).floor();
        let last = self.rows.len() as f64 - 1.0;
        // Inside: the edges crossing the line through `p` to its right, all in its band.
        let mut inside = false;
        let r = row(p.1);
        if (0.0..=last).contains(&r) {
            for &i in &self.rows[r as usize] {
                let (a, b) = edge(i);
                if (a.1 > p.1) != (b.1 > p.1) && p.0 < (b.0 - a.0) * (p.1 - a.1) / (b.1 - a.1) + a.0
                {
                    inside = !inside;
                }
            }
        }
        let mut best = reach;
        let (lo, hi) = (row(p.1 - reach).max(0.0), row(p.1 + reach).min(last));
        if lo <= hi {
            for row in &self.rows[lo as usize..=hi as usize] {
                for &i in row {
                    let (a, b) = edge(i);
                    if p.0 < a.0.min(b.0) - best || p.0 > a.0.max(b.0) + best {
                        continue;
                    }
                    best = best.min(seg_dist(p, a, b));
                }
            }
        }
        if inside { -best } else { best }
    }

    /// [`Obstacle::dist`] for the plan's tests.
    #[cfg(test)]
    pub fn dist_for_test(&self, p: P) -> f64 {
        self.dist(p)
    }

    /// The straight move a→b keeps at least `limit` from the contour, outside it.
    fn clear(&self, a: P, b: P, limit: f64) -> bool {
        if !touches(a, b, &self.bbox.grown(limit)) {
            return true;
        }
        let n = self.pts.len();
        for i in 0..n {
            let (p, q) = (self.pts[i], self.pts[(i + 1) % n]);
            if crossing(a, b, p, q) || seg_dist(p, a, b) < limit {
                return false;
            }
        }
        // No edge met: the move is wholly outside or wholly inside, its ends tell.
        self.dist(a) >= limit && self.dist(b) >= limit
    }

    /// Distance from the contour; negative inside.
    fn dist(&self, p: P) -> f64 {
        let n = self.pts.len();
        let mut best = f64::INFINITY;
        let mut inside = false;
        for i in 0..n {
            let (a, b) = (self.pts[i], self.pts[(i + 1) % n]);
            best = best.min(seg_dist(p, a, b));
            if (a.1 > p.1) != (b.1 > p.1) && p.0 < (b.0 - a.0) * (p.1 - a.1) / (b.1 - a.1) + a.0 {
                inside = !inside;
            }
        }
        if inside { -best } else { best }
    }
}

fn seg_dist(p: P, a: P, b: P) -> f64 {
    let (dx, dy) = (b.0 - a.0, b.1 - a.1);
    let len2 = dx * dx + dy * dy;
    let t = if len2 == 0.0 {
        0.0
    } else {
        (((p.0 - a.0) * dx + (p.1 - a.1) * dy) / len2).clamp(0.0, 1.0)
    };
    (a.0 + dx * t - p.0).hypot(a.1 + dy * t - p.1)
}

fn dist(a: P, b: P) -> f64 {
    (a.0 - b.0).hypot(a.1 - b.1)
}

/// The segments a–b and p–q cross.
fn crossing(a: P, b: P, p: P, q: P) -> bool {
    let side = |o: P, u: P, v: P| (u.0 - o.0) * (v.1 - o.1) - (u.1 - o.1) * (v.0 - o.0);
    let (d1, d2) = (side(p, q, a), side(p, q, b));
    let (d3, d4) = (side(a, b, p), side(a, b, q));
    ((d1 > 0.0) != (d2 > 0.0)) && ((d3 > 0.0) != (d4 > 0.0))
}

/// How far rapids keep from free parts, and where they may go.
pub(crate) struct Rules {
    /// Never closer to a cut contour than this (mm), except where start or end already are.
    pub hard: f64,
    /// Wanted distance from a cut contour to the torch centre (mm); at least `hard`.
    pub want: f64,
    /// The area rapids stay in: the sheet as far as the cuts and their leads reach.
    pub region: BBox,
}

/// A rapid planned around the free parts.
#[derive(Debug, Clone, PartialEq)]
pub(crate) enum Way {
    /// Straight is fine.
    Straight,
    /// Through these points, keeping away from the part with this id.
    Around(Vec<P>, usize),
    /// No way around: the straight rapid passes over the part with this id.
    Over(usize),
}

/// The rapid from `a` to `b` as it will go: over a part with no way round (1) or not (0), and its
/// length. Straight past the free parts (closer than wanted perhaps, never into the closed zone)
/// it needs no search. Ways are searched as long as `searches` is below `max`; past that a closed
/// move is guessed a little longer than straight.
pub(crate) fn leg(
    a: P,
    b: P,
    obs: &[&Obstacle],
    r: &Rules,
    searches: &mut usize,
    max: usize,
) -> (usize, f64) {
    let straight = dist(a, b);
    if obs
        .iter()
        .all(|o| o.clear(a, b, r.hard.min(o.dist(a)).min(o.dist(b)) - 1e-6))
    {
        return (0, straight);
    }
    if *searches >= max {
        return (0, straight + 2.0 * r.want);
    }
    *searches += 1;
    match route(a, b, obs, r) {
        Way::Straight => (0, straight),
        Way::Around(via, _) => {
            let mut at = a;
            let mut len = 0.0;
            for &p in via.iter().chain([&b]) {
                len += dist(at, p);
                at = p;
            }
            (0, len)
        }
        Way::Over(_) => (1, straight),
    }
}

/// A rapid outside a planned job, e.g. to where a stopped one goes on: the points it goes through
/// from `from` to `to` (none: straight), past the closed polygons `free` (cut lines of parts that
/// are free), staying in `area`. `true`: no way round, the straight move passes over a part.
pub fn way_round(
    from: P,
    to: P,
    free: &[Vec<P>],
    hard: f64,
    want: f64,
    area: BBox,
) -> (Vec<P>, bool) {
    let obs: Vec<Obstacle> = free
        .iter()
        .enumerate()
        .filter(|(_, pts)| pts.len() >= 3)
        .map(|(i, pts)| {
            let verts = pts.iter().map(|&(x, y)| Vertex::new(x, y, 0.0)).collect();
            Obstacle::new(i, &Contour { verts })
        })
        .collect();
    let rules = Rules {
        hard,
        want: want.max(hard),
        region: area,
    };
    match route(from, to, &obs.iter().collect::<Vec<_>>(), &rules) {
        Way::Straight => (vec![], false),
        Way::Around(via, _) => (via, false),
        Way::Over(_) => (vec![], true),
    }
}

/// The obstacles near a rapid with their limits.
struct Field<'a> {
    obs: Vec<(&'a Obstacle, f64)>,
    want: f64,
    region: BBox,
    ends: (P, P),
}

/// A straight move as the field sees it.
struct Move {
    /// Length weighted by closeness.
    cost: f64,
    /// Closeness summed away from the ends (0: the move keeps the wanted distance there).
    middle: f64,
}

impl<'a> Field<'a> {
    fn new(obs: &[&'a Obstacle], a: P, b: P, r: &Rules) -> Self {
        Field {
            // Where an end already is closer than `hard`, the way may be that close too.
            obs: obs
                .iter()
                .map(|o| (*o, r.hard.min(o.dist(a)).min(o.dist(b)) - 1e-6))
                .collect(),
            want: r.want,
            region: r.region,
            ends: (a, b),
        }
    }

    /// Closeness at `p` (0 in the clear), or `None` where the torch must not go.
    fn at(&self, p: P) -> Option<f64> {
        let mut pen = 0.0;
        for (o, lim) in &self.obs {
            if !o.bbox.grown(self.want).holds(p) {
                continue;
            }
            let d = o.near(p, self.want);
            if d < *lim {
                return None;
            }
            if d < self.want {
                pen += (self.want - d) / self.want;
            }
        }
        Some(pen)
    }

    fn inside(&self, p: P) -> bool {
        let b = &self.region;
        p.0 >= b.min_x - 1e-6
            && p.0 <= b.max_x + 1e-6
            && p.1 >= b.min_y - 1e-6
            && p.1 <= b.max_y + 1e-6
    }

    /// The straight move from `a` to `b`, or `None` when it is closed or leaves the area.
    fn segment(&self, a: P, b: P) -> Option<Move> {
        let len = dist(a, b);
        let n = ((len / STEP).ceil() as usize).max(1);
        let piece = len / n as f64;
        let (mut cost, mut middle) = (0.0, 0.0);
        let mut last = None;
        for k in 0..=n {
            let t = k as f64 / n as f64;
            let p = (a.0 + (b.0 - a.0) * t, a.1 + (b.1 - a.1) * t);
            let end = p == self.ends.0 || p == self.ends.1;
            if !end && !self.inside(p) {
                return None;
            }
            let pen = self.at(p)?;
            if let Some(q) = last {
                cost += piece * (1.0 + WEIGHT * (pen + q) / 2.0);
            }
            if dist(p, self.ends.0) > self.want && dist(p, self.ends.1) > self.want {
                middle += pen * piece;
            }
            last = Some(pen);
        }
        Some(Move { cost, middle })
    }

    /// The part the straight move comes closest to.
    fn nearest(&self, a: P, b: P) -> Option<usize> {
        let len = dist(a, b);
        let n = ((len / STEP).ceil() as usize).max(1);
        let mut best: Option<(f64, usize)> = None;
        for k in 0..=n {
            let t = k as f64 / n as f64;
            let p = (a.0 + (b.0 - a.0) * t, a.1 + (b.1 - a.1) * t);
            for (o, _) in &self.obs {
                if !o.bbox.grown(self.want).holds(p) {
                    continue;
                }
                let d = o.near(p, self.want);
                if best.is_none_or(|(bd, _)| d < bd) {
                    best = Some((d, o.id));
                }
            }
        }
        best.map(|(_, id)| id)
    }
}

/// The way for a rapid from `a` to `b` past the free parts `obs`.
pub(crate) fn route(a: P, b: P, obs: &[&Obstacle], r: &Rules) -> Way {
    if obs.is_empty() || dist(a, b) < 1e-9 {
        return Way::Straight;
    }
    let f = Field::new(obs, a, b, r);
    let straight = f.segment(a, b);
    if straight.as_ref().is_some_and(|m| m.middle == 0.0) {
        return Way::Straight;
    }
    let near = f.nearest(a, b).unwrap_or(obs[0].id);
    // First an area around the rapid, then the whole region.
    let margin = 2.0 * r.want + 40.0;
    let local = BBox {
        min_x: (a.0.min(b.0) - margin).max(r.region.min_x),
        min_y: (a.1.min(b.1) - margin).max(r.region.min_y),
        max_x: (a.0.max(b.0) + margin).min(r.region.max_x),
        max_y: (a.1.max(b.1) + margin).min(r.region.max_y),
    };
    let found = search(&f, a, b, local).or_else(|| search(&f, a, b, r.region));
    let around = found.and_then(|pts| {
        let cost: f64 = pts
            .windows(2)
            .map(|w| f.segment(w[0], w[1]).map_or(f64::INFINITY, |m| m.cost))
            .sum();
        cost.is_finite().then_some((pts, cost))
    });
    match (straight, around) {
        (Some(s), Some((_, c))) if s.cost <= c + 1e-9 => Way::Straight,
        (_, Some((pts, _))) => Way::Around(pts[1..pts.len() - 1].to_vec(), near),
        (Some(_), None) => Way::Straight,
        (None, None) => Way::Over(near),
    }
}

#[derive(PartialEq)]
struct Open {
    f: f64,
    cell: usize,
}

impl Eq for Open {}

impl Ord for Open {
    fn cmp(&self, o: &Self) -> Ordering {
        o.f.total_cmp(&self.f).then(o.cell.cmp(&self.cell))
    }
}

impl PartialOrd for Open {
    fn partial_cmp(&self, o: &Self) -> Option<Ordering> {
        Some(self.cmp(o))
    }
}

/// The way from `a` to `b` on `area`: a grid searched (A*), coarse first, then pulled straight.
fn search(f: &Field, a: P, b: P, area: BBox) -> Option<Vec<P>> {
    // The ends may lie on the area's edge or a little outside it (a lead from the sheet edge).
    let area = BBox {
        min_x: area.min_x.min(a.0).min(b.0),
        min_y: area.min_y.min(a.1).min(b.1),
        max_x: area.max_x.max(a.0).max(b.0),
        max_y: area.max_y.max(a.1).max(b.1),
    };
    let diag = area.width().hypot(area.height());
    let mut last = 0.0;
    for (cells, min) in GRIDS {
        let cell = (diag / cells).max(min);
        if cell == last {
            continue;
        }
        last = cell;
        if let Some(way) = grid(f, a, b, &area, cell) {
            return Some(way);
        }
    }
    None
}

/// A* over a grid of `cell` mm on `area`, then the path pulled straight.
fn grid(f: &Field, a: P, b: P, area: &BBox, cell: f64) -> Option<Vec<P>> {
    let (w, h) = (area.width(), area.height());
    let nx = ((w / cell).ceil() as usize).max(1);
    let ny = ((h / cell).ceil() as usize).max(1);
    let index = |p: P| {
        let i = (((p.0 - area.min_x) / cell) as usize).min(nx - 1);
        let j = (((p.1 - area.min_y) / cell) as usize).min(ny - 1);
        j * nx + i
    };
    let (start, goal) = (index(a), index(b));
    let at = |c: usize| -> P {
        if c == start {
            a
        } else if c == goal {
            b
        } else {
            (
                area.min_x + ((c % nx) as f64 + 0.5) * cell,
                area.min_y + ((c / nx) as f64 + 0.5) * cell,
            )
        }
    };
    // Closeness per cell: NaN not yet known, infinite where closed.
    let mut pen = vec![f64::NAN; nx * ny];
    let closeness = |c: usize, pen: &mut Vec<f64>| -> f64 {
        if pen[c].is_nan() {
            let p = at(c);
            pen[c] = if c == start || c == goal {
                f.at(p).unwrap_or(0.0)
            } else if !f.inside(p) {
                f64::INFINITY
            } else {
                f.at(p).unwrap_or(f64::INFINITY)
            };
        }
        pen[c]
    };
    let mut g = vec![f64::INFINITY; nx * ny];
    let mut from = vec![usize::MAX; nx * ny];
    let mut heap = BinaryHeap::new();
    g[start] = 0.0;
    heap.push(Open {
        f: dist(a, b),
        cell: start,
    });
    let mut seen = 0;
    while let Some(Open { cell: u, f: fu }) = heap.pop() {
        if u == goal {
            break;
        }
        if fu - dist(at(u), b) > g[u] + 1e-9 {
            continue;
        }
        seen += 1;
        if seen > MAX_NODES {
            return None;
        }
        let pu = closeness(u, &mut pen);
        let (ui, uj) = ((u % nx) as i64, (u / nx) as i64);
        for (di, dj) in [
            (-1, -1),
            (0, -1),
            (1, -1),
            (-1, 0),
            (1, 0),
            (-1, 1),
            (0, 1),
            (1, 1),
        ] {
            let (vi, vj) = (ui + di, uj + dj);
            if vi < 0 || vj < 0 || vi >= nx as i64 || vj >= ny as i64 {
                continue;
            }
            let v = vj as usize * nx + vi as usize;
            let pv = closeness(v, &mut pen);
            if !pv.is_finite() {
                continue;
            }
            let step = dist(at(u), at(v)) * (1.0 + WEIGHT * (pu + pv) / 2.0);
            if g[u] + step < g[v] {
                g[v] = g[u] + step;
                from[v] = u;
                heap.push(Open {
                    f: g[v] + dist(at(v), b),
                    cell: v,
                });
            }
        }
    }
    if !g[goal].is_finite() {
        return None;
    }
    let mut cells = vec![goal];
    while let Some(&c) = cells.last() {
        if c == start {
            break;
        }
        cells.push(from[c]);
    }
    cells.reverse();
    let pts: Vec<P> = cells.iter().map(|&c| at(c)).collect();
    let cost: Vec<f64> = cells.iter().map(|&c| g[c]).collect();
    Some(pull(f, &pts, &cost))
}

/// The grid path pulled straight: from each point on to the farthest one a straight move reaches
/// at no more cost than the grid path (which zigzags a little).
fn pull(f: &Field, pts: &[P], cost: &[f64]) -> Vec<P> {
    let mut out = vec![pts[0]];
    let mut i = 0;
    while i + 1 < pts.len() {
        let mut j = i + 1;
        for k in i + 2..pts.len() {
            match f.segment(pts[i], pts[k]) {
                Some(m) if m.cost <= (cost[k] - cost[i]) * 1.02 + 0.5 => j = k,
                _ => {
                    if dist(pts[i], pts[k]) > 4.0 * dist(pts[i], pts[j]) + 20.0 {
                        break;
                    }
                }
            }
        }
        out.push(pts[j]);
        i = j;
    }
    out
}

/// Rapids as they will go, for the cut order: round the parts cut before them where there is
/// room ([`route`]), over one where there is none. Only the free parts near the straight move
/// are asked, and each way is kept for the same start, end and parts cut.
pub(crate) struct Detours {
    /// Per toolpath: what it leaves behind once cut (an outline, or a hole wider than the slats).
    obs: Vec<Option<Obstacle>>,
    rules: Rules,
    near: HashMap<(usize, usize), Vec<usize>>,
    known: HashMap<(usize, usize, u64), (usize, f64)>,
    /// Ways searched so far, up to [`SEARCHES`].
    searches: usize,
}

/// Ways searched for one cut order at most (a few ms each): text, with its letters close together,
/// would ask thousands. Past it a closed move is guessed, and the order may miss a better one.
const SEARCHES: usize = 100;
/// More parts near one rapid than this are not told apart (the nearest are).
const NEAR_MAX: usize = 64;

impl Detours {
    pub fn new(obs: Vec<Option<Obstacle>>, rules: Rules) -> Self {
        Self {
            obs,
            rules,
            near: HashMap::new(),
            known: HashMap::new(),
            searches: 0,
        }
    }
}

impl Legs for Detours {
    fn leg(
        &mut self,
        nodes: &[Node],
        from: Option<usize>,
        to: usize,
        cut: &dyn Fn(usize) -> bool,
    ) -> (usize, f64) {
        let b = nodes[to].pierce;
        let Some(f) = from else {
            return (0, dist((0.0, 0.0), b));
        };
        let a = nodes[f].end;
        let straight = dist(a, b);
        let want = self.rules.want;
        let obs = &self.obs;
        let near = self.near.entry((f, to)).or_insert_with(|| {
            let mut near: Vec<(f64, usize)> = obs
                .iter()
                .enumerate()
                .filter_map(|(x, o)| o.as_ref().map(|o| (x, o)))
                .filter(|&(x, o)| x != to && touches(a, b, &o.bbox.grown(want)))
                .map(|(x, o)| {
                    (
                        dist(
                            mid(a, b),
                            mid((o.bbox.min_x, o.bbox.min_y), (o.bbox.max_x, o.bbox.max_y)),
                        ),
                        x,
                    )
                })
                .collect();
            near.sort_by(|p, q| p.0.total_cmp(&q.0));
            near.into_iter().take(NEAR_MAX).map(|(_, x)| x).collect()
        });
        let mask = near
            .iter()
            .enumerate()
            .filter(|&(_, &x)| cut(x))
            .fold(0u64, |m, (k, _)| m | 1 << k);
        if mask == 0 {
            return (0, straight);
        }
        if let Some(&c) = self.known.get(&(f, to, mask)) {
            return c;
        }
        let free: Vec<&Obstacle> = near
            .iter()
            .enumerate()
            .filter(|&(k, _)| mask & (1 << k) != 0)
            .filter_map(|(_, &x)| obs[x].as_ref())
            .collect();
        let c = leg(a, b, &free, &self.rules, &mut self.searches, SEARCHES);
        self.known.insert((f, to, mask), c);
        c
    }

    fn slack(&self) -> f64 {
        // A way round a part goes out to `want` on both sides of it.
        4.0 * self.rules.want
    }
}

fn mid(a: P, b: P) -> P {
    ((a.0 + b.0) / 2.0, (a.1 + b.1) / 2.0)
}

/// The straight move a→b meets the box.
fn touches(a: P, b: P, bx: &BBox) -> bool {
    let (dx, dy) = (b.0 - a.0, b.1 - a.1);
    let (mut t0, mut t1) = (0.0f64, 1.0f64);
    for (p, q) in [
        (-dx, a.0 - bx.min_x),
        (dx, bx.max_x - a.0),
        (-dy, a.1 - bx.min_y),
        (dy, bx.max_y - a.1),
    ] {
        if p == 0.0 {
            if q < 0.0 {
                return false;
            }
        } else {
            let r = q / p;
            if p < 0.0 {
                t0 = t0.max(r);
            } else {
                t1 = t1.min(r);
            }
        }
    }
    t0 <= t1
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::geom::Vertex;

    fn rect(x0: f64, y0: f64, x1: f64, y1: f64) -> Contour {
        Contour {
            verts: vec![
                Vertex::new(x0, y0, 0.0),
                Vertex::new(x1, y0, 0.0),
                Vertex::new(x1, y1, 0.0),
                Vertex::new(x0, y1, 0.0),
            ],
        }
    }

    fn rules(region: BBox) -> Rules {
        Rules {
            hard: 3.0,
            want: 28.0,
            region,
        }
    }

    fn sheet() -> BBox {
        BBox {
            min_x: 0.0,
            min_y: 0.0,
            max_x: 1100.0,
            max_y: 250.0,
        }
    }

    /// Every point of the way from `a` through `via` to `b`, 0.5 mm apart.
    fn points(a: P, via: &[P], b: P) -> Vec<P> {
        let mut all = vec![a];
        all.extend_from_slice(via);
        all.push(b);
        all.windows(2)
            .flat_map(|w| {
                let n = (dist(w[0], w[1]) / 0.5).ceil().max(1.0) as usize;
                (0..=n).map(move |k| {
                    let t = k as f64 / n as f64;
                    (
                        w[0].0 + (w[1].0 - w[0].0) * t,
                        w[0].1 + (w[1].1 - w[0].1) * t,
                    )
                })
            })
            .collect()
    }

    #[test]
    fn straight_when_nothing_is_cut_or_nothing_is_near() {
        let part = Obstacle::new(0, &rect(9.0, 9.0, 311.0, 171.0));
        assert_eq!(
            route((0.0, 0.0), (500.0, 200.0), &[], &rules(sheet())),
            Way::Straight
        );
        // Far above the part.
        let r = route((20.0, 240.0), (600.0, 240.0), &[&part], &rules(sheet()));
        assert_eq!(r, Way::Straight);
    }

    #[test]
    fn leaves_a_part_just_cut_round_its_corner_not_over_it() {
        // The demo job: the outline started at the sheet edge, the lead-out ends 2 mm below the
        // part; the next hole is up and to the right, beyond the corner.
        let part = Obstacle::new(2, &rect(9.0, 9.0, 311.0, 171.0));
        let (a, b) = ((298.0, 7.0), (400.0, 90.0));
        let Way::Around(via, id) = route(a, b, &[&part], &rules(sheet())) else {
            panic!("expected a way around");
        };
        assert_eq!(id, 2);
        assert!(via.len() <= 4, "{via:?}");
        for p in points(a, &via, b) {
            assert!(part.dist(p) >= 2.0 - 1e-6, "too close at {p:?}: {via:?}");
            assert!(p.1 >= -1e-6, "off the sheet at {p:?}");
        }
        // Once past the corner it keeps the wanted distance from the part's side.
        let last = *via.last().unwrap();
        assert!(last.0 > 311.0, "{via:?}");
    }

    #[test]
    fn keeps_the_wanted_distance_where_there_is_room() {
        // A part in the middle of the sheet, the rapid right across it.
        let part = Obstacle::new(0, &rect(400.0, 50.0, 600.0, 150.0));
        let (a, b) = ((350.0, 100.0), (650.0, 100.0));
        let Way::Around(via, _) = route(a, b, &[&part], &rules(sheet())) else {
            panic!("expected a way around");
        };
        for p in points(a, &via, b) {
            let d = part.dist(p);
            let near_end = dist(p, a) < 28.0 || dist(p, b) < 28.0;
            // The wanted distance is soft: the pulled way may cut a corner a little.
            assert!(near_end || d >= 0.85 * 28.0, "{d} at {p:?}: {via:?}");
        }
    }

    #[test]
    fn over_when_there_is_no_way_round() {
        // The part fills the sheet from edge to edge across the rapid.
        let region = BBox {
            min_x: 0.0,
            min_y: 0.0,
            max_x: 1000.0,
            max_y: 200.0,
        };
        let part = Obstacle::new(5, &rect(400.0, -10.0, 600.0, 210.0));
        assert_eq!(
            route((350.0, 100.0), (650.0, 100.0), &[&part], &rules(region)),
            Way::Over(5)
        );
    }

    #[test]
    fn a_ring_is_closed_inside_too_and_round() {
        let ring = Contour {
            verts: vec![
                Vertex::new(629.0, 120.0, 1.0),
                Vertex::new(851.0, 120.0, 1.0),
            ],
        };
        let o = Obstacle::new(7, &ring);
        assert!(o.dist((740.0, 120.0)) < -100.0);
        assert!((o.dist((740.0, -1.0)) - 10.0).abs() < 0.05);
        let (a, b) = ((743.595, 7.039), (1015.343, 114.343));
        let Way::Around(via, _) = route(a, b, &[&o], &rules(sheet())) else {
            panic!("expected a way around");
        };
        for p in points(a, &via, b) {
            assert!(o.dist(p) >= 2.0 - 1e-6, "{p:?}");
        }
    }
}
