/**
 * "Glätten" (Design-Konzept 20a): what a line drawn by hand on the photo sheet was meant to be.
 * Nearly round becomes round, nearly straight straight and level, everything else one even line:
 * its shake and the kink where the pen started are gone, its sharp corners stay.
 */
import { readings, type Read, type XY } from '../sketch/stroke';
import { boxOf, cluster, type Edge, type Pair, type Part, type Seg } from './shapes';

/** On the screen a finger is about as exact as a pen on paper is with this many points a mm. */
const POINTS = 4;
/** How far off a circle a small hole and a large round may be, on average (of the radius). */
const ROUND = { small: 0.075, large: 0.04 };
const SMALL = 15;
/** The same for a box, of its shorter side: with round corners it is soon mistaken for an egg. */
const BOXY = { rect: 0.015, round: 0.006, slot: 0.006 };
/** A line turning more than this at one place has a corner there (radians). */
const SHARP = (38 * Math.PI) / 180;
/** A bow in a side is only shake up to here, by how long the side is (mm). */
const bowed = (long: number) => (long < 40 ? Math.min(1.3, Math.max(0.5, 0.045 * long)) : Math.min(3, Math.max(1.3, 0.03 * long)));
/** This close to level or upright is meant so, this close to square as well (radians). */
const LEVEL = (5 * Math.PI) / 180;
const SQUARE = (7 * Math.PI) / 180;
/** An even line stays this close to the one drawn (mm). */
const NEAR = 0.3;
/** Along the edge of a part half the line lies closer than this to straight sides and rounds (mm). */
const STEADY = 0.09;

const sub = (p: XY, q: XY): XY => ({ x: p.x - q.x, y: p.y - q.y });
const dist = (p: XY, q: XY) => Math.hypot(p.x - q.x, p.y - q.y);
const cross = (p: XY, q: XY) => p.x * q.y - p.y * q.x;
const dot = (p: XY, q: XY) => p.x * q.x + p.y * q.y;
const unit = (p: XY): XY => {
  const l = Math.hypot(p.x, p.y) || 1;
  return { x: p.x / l, y: p.y / l };
};
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / (v.length || 1);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const pair = (p: XY): Pair => [p.x, p.y];

/** The circle meant, or null when it is none. */
function circle(q: XY[]): Edge | null {
  const [xs, ys] = [q.map((p) => p.x), q.map((p) => p.y)];
  const c = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
  // To the middle that leaves the least: a few steps are enough so near to it.
  for (let i = 0; i < 20; i++) {
    const r = mean(q.map((p) => dist(p, c)));
    c.x += 2 * mean(q.map((p) => ((dist(p, c) - r) * (p.x - c.x)) / (dist(p, c) || 1)));
    c.y += 2 * mean(q.map((p) => ((dist(p, c) - r) * (p.y - c.y)) / (dist(p, c) || 1)));
  }
  const r = mean(q.map((p) => dist(p, c)));
  const off = mean(q.map((p) => Math.abs(dist(p, c) - r))) / r;
  return off < (2 * r < SMALL ? ROUND.small : ROUND.large) ? { kind: 'circle', c: pair(c), r } : null;
}

const lines = (v: XY[]): Seg[] => v.map((a, i) => ({ kind: 'line', a: pair(a), b: pair(v[(i + 1) % v.length]!) }));

/** A box with its corners rounded by `r`, a slot when that is half of it. */
function boxed(x: Extract<Read, { w: number }>): Edge {
  const [c, s] = [Math.cos(x.angle), Math.sin(x.angle)];
  const at = (u: number, v: number): XY => ({ x: x.c.x + u * c - v * s, y: x.c.y + u * s + v * c });
  const [w, h] = [x.w / 2, x.h / 2];
  if (x.kind === 'rect') return { kind: 'path', segs: lines([at(-w, -h), at(w, -h), at(w, h), at(-w, h)]) };
  const r = x.kind === 'slot' ? Math.min(w, h) : Math.min(x.r, w, h);
  const [a, b] = [w - r, h - r];
  const segs: Seg[] = [];
  const side = (p: XY, q: XY) => dist(p, q) > 1e-6 && segs.push({ kind: 'line', a: pair(p), b: pair(q) });
  const bend = (m: XY, p: XY, q: XY) => segs.push({ kind: 'arc', a: pair(p), b: pair(q), c: pair(m), r, ccw: true });
  if (x.kind === 'slot') {
    // Half circles at the ends of its longer way.
    if (w >= h) {
      side(at(-a, -h), at(a, -h));
      bend(at(a, 0), at(a, -h), at(a, h));
      side(at(a, h), at(-a, h));
      bend(at(-a, 0), at(-a, h), at(-a, -h));
    } else {
      side(at(w, -b), at(w, b));
      bend(at(0, b), at(w, b), at(-w, b));
      side(at(-w, b), at(-w, -b));
      bend(at(0, -b), at(-w, -b), at(w, -b));
    }
    return { kind: 'path', segs };
  }
  side(at(-a, -h), at(a, -h));
  bend(at(a, -b), at(a, -h), at(w, -b));
  side(at(w, -b), at(w, b));
  bend(at(a, b), at(w, b), at(a, h));
  side(at(a, h), at(-a, h));
  bend(at(-a, b), at(-a, h), at(-w, b));
  side(at(-w, b), at(-w, -b));
  bend(at(-a, -b), at(-w, -b), at(-a, -h));
  return { kind: 'path', segs };
}

/** The way an edge has at the start and the end of a piece. */
function ways(s: Seg): [XY, XY] {
  const [a, b] = [{ x: s.a[0], y: s.a[1] }, { x: s.b[0], y: s.b[1] }];
  if (s.kind === 'line') return [unit(sub(b, a)), unit(sub(b, a))];
  const side = s.ccw ? 1 : -1;
  const at = (p: XY) => unit({ x: -(p.y - s.c[1]) * side, y: (p.x - s.c[0]) * side });
  return [at(a), at(b)];
}

/** The sharp corners of an edge. */
function corners(segs: Seg[]): XY[] {
  return segs.flatMap((s, i) => {
    const p = segs[(i + segs.length - 1) % segs.length]!;
    const [u, w] = [ways(p)[1], ways(s)[0]];
    const turn = Math.abs(Math.atan2(cross(u, w), dot(u, w)));
    const both = p.kind === 'line' && s.kind === 'line';
    return segs.length > 1 && turn > (both ? SHARP / 2 : SHARP) ? [{ x: s.a[0], y: s.a[1] }] : [];
  });
}

/** Points along a way made even, by a mean over their neighbours that keeps bows as wide as they are. */
function even(q: XY[], closed: boolean): XY[] {
  const n = q.length;
  const step = q.slice(1).reduce((l, p, i) => l + dist(p, q[i]!), 0) / Math.max(1, n - 1);
  const s = Math.max(1, Math.min(5 / step, n / 30));
  const w = Array.from({ length: Math.ceil(3 * s) + 1 }, (_, i) => Math.exp((-i * i) / (2 * s * s)));
  // Past an open end it goes on as if turned round it: the end stays where it is.
  const get = (v: XY[], i: number): XY => {
    if (closed) return v[((i % n) + n) % n]!;
    if (i < 0) return { x: 2 * v[0]!.x - v[Math.min(n - 1, -i)]!.x, y: 2 * v[0]!.y - v[Math.min(n - 1, -i)]!.y };
    if (i < n) return v[i]!;
    const j = Math.max(0, 2 * (n - 1) - i);
    return { x: 2 * v[n - 1]!.x - v[j]!.x, y: 2 * v[n - 1]!.y - v[j]!.y };
  };
  const blur = (v: XY[]) =>
    v.map((_, i) => {
      let [x, y, all] = [0, 0, 0];
      for (let k = -w.length + 1; k < w.length; k++) {
        const p = get(v, i + k);
        x += p.x * w[Math.abs(k)]!;
        y += p.y * w[Math.abs(k)]!;
        all += w[Math.abs(k)]!;
      }
      return { x: x / all, y: y / all };
    });
  const once = blur(q);
  // A mean pulls every bow inwards: by as much as it did it is put back.
  const twice = blur(once);
  return once.map((p, i) => ({ x: 2 * p.x - twice[i]!.x, y: 2 * p.y - twice[i]!.y }));
}

/** One arc (or line) that leaves `a` in the direction `u` and ends in `b`. */
function arc(a: XY, u: XY, b: XY): Seg {
  const d = sub(b, a);
  const k = (2 * cross(u, d)) / (dot(d, d) || 1);
  if (Math.abs(k) * Math.hypot(d.x, d.y) < 0.01) return { kind: 'line', a: pair(a), b: pair(b) };
  return { kind: 'arc', a: pair(a), b: pair(b), c: [a.x - u.y / k, a.y + u.x / k], r: Math.abs(1 / k), ccw: k > 0 };
}

/** Two arcs from `a` to `b` that start and end in the directions given and run into each other. */
function biarc(a: XY, u: XY, b: XY, w: XY): Seg[] {
  const v = sub(b, a);
  const t = { x: u.x + w.x, y: u.y + w.y };
  const [vt, vv] = [dot(v, t), dot(v, v)];
  const q = 2 * (1 - dot(u, w));
  const d = q < 1e-9 ? vv / (4 * dot(v, w) || 1e-9) : (-vt + Math.sqrt(vt * vt + q * vv)) / q;
  const p = { x: (a.x + b.x + d * (u.x - w.x)) / 2, y: (a.y + b.y + d * (u.y - w.y)) / 2 };
  const first = arc(a, u, p);
  const back = arc(b, { x: -w.x, y: -w.y }, p);
  const second: Seg = back.kind === 'line' ? { kind: 'line', a: back.b, b: back.a } : { ...back, a: back.b, b: back.a, ccw: !back.ccw };
  return [first, second];
}

/** How far a point lies off a piece, along whichever of them it is beside. */
function off(p: XY, s: Seg): number {
  const [a, b] = [{ x: s.a[0], y: s.a[1] }, { x: s.b[0], y: s.b[1] }];
  if (s.kind === 'line') {
    const d = sub(b, a);
    const t = Math.max(0, Math.min(1, dot(sub(p, a), d) / (dot(d, d) || 1)));
    return dist(p, { x: a.x + d.x * t, y: a.y + d.y * t });
  }
  const c = { x: s.c[0], y: s.c[1] };
  const at = (q: XY) => Math.atan2(q.y - c.y, q.x - c.x);
  const full = (t: number) => ((t % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  const [from, to] = s.ccw ? [at(a), at(b)] : [at(b), at(a)];
  return full(at(p) - from) <= full(to - from) ? Math.abs(dist(p, c) - s.r) : Math.min(dist(p, a), dist(p, b));
}

/** How far points lie off an edge, on average. */
function away(q: XY[], e: Edge): number {
  return mean(q.map((p) => (e.kind === 'circle' ? Math.abs(Math.hypot(p.x - e.c[0], p.y - e.c[1]) - e.r) : Math.min(...e.segs.map((s) => off(p, s))))));
}

/** An even line through points as few arcs that run into each other. */
function flowing(raw: XY[], closed: boolean): Seg[] {
  const q = even(raw, closed);
  if (closed) q.push(q[0]!);
  const n = q.length;
  const way = (i: number): XY => {
    const k = Math.min(4, Math.floor(n / 6) || 1);
    if (closed) return unit(sub(q[(i + k) % (n - 1)]!, q[(i - k + n - 1) % (n - 1)]!));
    // At an end it goes on turning as it does beside it.
    const j = Math.max(k, Math.min(n - 1 - k, i));
    const [u, w] = [unit(sub(q[j]!, q[j - k]!)), unit(sub(q[j + k]!, q[j]!))];
    const [d, t] = [Math.atan2(u.y + w.y, u.x + w.x), Math.atan2(cross(u, w), dot(u, w))];
    const on = d + (t * (i - j)) / k;
    return { x: Math.cos(on), y: Math.sin(on) };
  };
  const fits = (i: number, j: number): Seg[] | null => {
    const [u, w, d] = [way(i), way(j), unit(sub(q[j]!, q[i]!))];
    if (dot(u, d) < 0.35 || dot(w, d) < 0.35) return null;
    const two = biarc(q[i]!, u, q[j]!, w);
    for (let k = i + 1; k < j; k++) if (Math.min(off(q[k]!, two[0]!), off(q[k]!, two[1]!)) > NEAR) return null;
    return two;
  };
  const out: Seg[] = [];
  for (let i = 0; i < n - 1; ) {
    // As far as it goes, found by halves.
    let [good, bad] = [i + 1, n];
    let best = fits(i, i + 1) ?? [arc(q[i]!, unit(sub(q[i + 1]!, q[i]!)), q[i + 1]!)];
    while (bad - good > 1) {
      const j = Math.floor((good + bad) / 2);
      const s = fits(i, j);
      if (s) [good, best] = [j, s];
      else bad = j;
    }
    out.push(...best.filter((s) => Math.hypot(s.a[0] - s.b[0], s.a[1] - s.b[1]) > 1e-6));
    i = good;
  }
  return out;
}

interface Side {
  pts: XY[];
  /** A straight one: its middle and direction. */
  line: { m: XY; d: number; long: number } | null;
}

function side(pts: XY[]): Side {
  const [a, b] = [pts[0]!, pts[pts.length - 1]!];
  const long = dist(a, b);
  const d = unit(sub(b, a));
  const bow = pts.length > 2 ? Math.max(...pts.map((p) => Math.abs(cross(d, sub(p, a))))) : 0;
  if (long < 1e-6 || bow > bowed(long)) return { pts, line: null };
  // Without its ends: there the pen turned.
  const cut = Math.floor(pts.length * 0.1);
  const core = pts.slice(cut, pts.length - cut);
  const m = { x: mean(core.map((p) => p.x)), y: mean(core.map((p) => p.y)) };
  let [xx, xy, yy] = [0, 0, 0];
  for (const p of core) {
    xx += (p.x - m.x) ** 2;
    yy += (p.y - m.y) ** 2;
    xy += (p.x - m.x) * (p.y - m.y);
  }
  let t = core.length > 2 ? Math.atan2(2 * xy, xx - yy) / 2 : Math.atan2(d.y, d.x);
  if (Math.cos(t) * d.x + Math.sin(t) * d.y < 0) t += Math.PI;
  const quarter = (Math.round(t / (Math.PI / 2)) * Math.PI) / 2;
  return { pts, line: { m, d: Math.abs(wrap(t - quarter)) < LEVEL ? quarter : t, long } };
}

/** Straight sides that are nearly square to a longer neighbour are so. */
function squared(sides: Side[]) {
  const level = (d: number) => Math.abs(Math.sin(2 * d)) < 1e-9;
  const order = sides.map((_, i) => i).sort((i, j) => (sides[j]!.line?.long ?? 0) - (sides[i]!.line?.long ?? 0));
  const done = new Set<number>();
  for (const i of order) {
    const l = sides[i]!.line;
    if (!l) continue;
    if (!level(l.d)) {
      for (const j of [(i + sides.length - 1) % sides.length, (i + 1) % sides.length]) {
        const o = sides[j]!.line;
        if (!o || !done.has(j)) continue;
        const turn = wrap(l.d - o.d);
        const right = (Math.sign(turn) * Math.PI) / 2;
        if (Math.abs(turn - right) < SQUARE) {
          l.d = o.d + right;
          break;
        }
      }
    }
    done.add(i);
  }
}

/** Sides and bows between the sharp corners. */
function between(q: XY[], sharp: XY[]): Seg[] {
  const n = q.length;
  // The point near the corner where the line turns most.
  const turn = (i: number) => {
    const [a, p, b] = [q[(i - 5 + n) % n]!, q[i]!, q[(i + 5) % n]!];
    return Math.abs(Math.atan2(cross(sub(p, a), sub(b, p)), dot(sub(p, a), sub(b, p))));
  };
  const peak = (c: XY) => {
    const near = q.flatMap((p, i) => (dist(p, c) < 3 ? [i] : []));
    return near.length ? near.reduce((b, i) => (turn(i) > turn(b) ? i : b)) : q.reduce((b, p, i) => (dist(p, c) < dist(q[b]!, c) ? i : b), 0);
  };
  const at = [...new Set(sharp.map(peak))].sort((a, b) => a - b);
  if (!at.length) return flowing(q, true);
  const sides = at.map((from, k) => {
    const len = ((at[(k + 1) % at.length]! - from + n - 1) % n) + 1;
    return side(Array.from({ length: len + 1 }, (_, i) => q[(from + i) % n]!));
  });
  squared(sides);
  const foot = (p: XY, l: { m: XY; d: number }): XY => {
    const u = { x: Math.cos(l.d), y: Math.sin(l.d) };
    const t = dot(sub(p, l.m), u);
    return { x: l.m.x + u.x * t, y: l.m.y + u.y * t };
  };
  const corner = at.map((i, k): XY => {
    const [s, t] = [sides[(k + sides.length - 1) % sides.length]!.line, sides[k]!.line];
    const p = q[i]!;
    if (!s || !t) return s ? foot(p, s) : t ? foot(p, t) : p;
    const [u, w] = [{ x: Math.cos(s.d), y: Math.sin(s.d) }, { x: Math.cos(t.d), y: Math.sin(t.d) }];
    const det = cross(u, w);
    if (Math.abs(det) < 0.2) return p;
    const l = cross(sub(t.m, s.m), w) / det;
    const x = { x: s.m.x + u.x * l, y: s.m.y + u.y * l };
    return dist(x, p) < 6 ? x : p;
  });
  return sides.flatMap((s, k): Seg[] => {
    const [a, b] = [corner[k]!, corner[(k + 1) % corner.length]!];
    if (s.line) return [{ kind: 'line', a: pair(a), b: pair(b) }];
    // Moved along with its ends.
    const [da, db] = [sub(a, s.pts[0]!), sub(b, s.pts[s.pts.length - 1]!)];
    const m = s.pts.length - 1;
    return flowing(s.pts.map((p, i) => ({ x: p.x + (da.x * (m - i) + db.x * i) / m, y: p.y + (da.y * (m - i) + db.y * i) / m })), false);
  });
}

/** What a closed line drawn by hand was meant to be; `calm`: its edge as lines and arcs, for its corners. */
export function smooth(points: Pair[], calm: Edge): Edge {
  const q = points.map(([x, y]) => ({ x, y }));
  const round = circle(q);
  if (round) return round;
  const first = readings([...q, q[0]!].map((p) => ({ x: p.x * POINTS, y: p.y * POINTS }))).find((r) => r.kind !== 'circle');
  if (first && (first.kind === 'rect' || first.kind === 'round' || first.kind === 'slot')) {
    const box = boxed({ ...first, c: { x: first.c.x / POINTS, y: first.c.y / POINTS }, w: first.w / POINTS, h: first.h / POINTS, r: first.r / POINTS });
    // An egg has a box as well, but does not lie on it.
    if (away(q, box) < Math.max(0.35, (BOXY[first.kind] * Math.min(first.w, first.h)) / POINTS)) return box;
  }
  return calm.kind === 'circle' ? calm : { kind: 'path', segs: between(q, corners(calm.segs)) };
}

/** Rounds this near to each other in size are meant to be equal (of their diameter); equal ones lie in line up to this (of the whole). */
const ALIKE = 0.11;
const IN_LINE = 0.025;

/** Every line of a drawing as it was meant. */
export function smoothed(part: Part): Part {
  const shapes = part.shapes.map((s) => (s.drawn ? { ...s, edge: smooth(s.drawn.points, s.drawn.calm) } : s));
  const rounds = shapes.flatMap((s, i) => (i && s.hole && s.edge.kind === 'circle' ? [{ i, c: s.edge.c, r: s.edge.r }] : []));
  const size = cluster(rounds.map((o) => Math.log(o.r)), ALIKE);
  const b = boxOf(shapes[0]!.edge);
  const near = Math.max(1, IN_LINE * Math.max(b.maxX - b.minX, b.maxY - b.minY));
  for (const v of new Set(size)) {
    const own = rounds.filter((_, k) => size[k] === v);
    const [xs, ys] = [0, 1].map((k) => cluster(own.map((o) => o.c[k]!), near));
    own.forEach((o, k) => (shapes[o.i] = { ...shapes[o.i]!, edge: { kind: 'circle', c: [xs![k]!, ys![k]!], r: Math.exp(v) } }));
  }
  return { ...part, shapes };
}

/** Bowed lines have no sides to round: their width and height come out in steps, `k` times as large as here. */
export function stepped(part: Part, k: number, step: number): Part {
  return {
    ...part,
    shapes: part.shapes.map((s, i) => {
      if (s.edge.kind === 'circle' || !s.edge.segs.some((x) => x.kind === 'arc')) return s;
      const b = boxOf(s.edge);
      const to = (v: number) => Math.max(step, Math.round((v * k) / step) * step) / (v * k || step);
      const [fx, fy] = [to(b.maxX - b.minX), to(b.maxY - b.minY)];
      const mid = i ? [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2] : [b.minX, b.minY];
      const p = ([x, y]: Pair): Pair => [mid[0]! + (x - mid[0]!) * fx, mid[1]! + (y - mid[1]!) * fy];
      const segs = s.edge.segs.map((x): Seg => {
        if (x.kind === 'line') return { ...x, a: p(x.a), b: p(x.b) };
        // Stretched, an arc is one no more: through its new ends, as far round as before.
        const [a, z] = [p(x.a), p(x.b)];
        const [u, w] = [Math.hypot(x.b[0] - x.a[0], x.b[1] - x.a[1]), Math.hypot(z[0] - a[0], z[1] - a[1])];
        const r = (x.r * w) / u;
        const [cx, cy] = [x.c[0] - (x.a[0] + x.b[0]) / 2, x.c[1] - (x.a[1] + x.b[1]) / 2];
        const side = Math.sign((x.b[0] - x.a[0]) * cy - (x.b[1] - x.a[1]) * cx) || 1;
        const h = (Math.hypot(cx, cy) * w) / u;
        return { ...x, a, b: z, r, c: [(a[0] + z[0]) / 2 - (side * h * (z[1] - a[1])) / w, (a[1] + z[1]) / 2 + (side * h * (z[0] - a[0])) / w] };
      });
      return { ...s, edge: { kind: 'path', segs } };
    }),
  };
}

/** Drawn along the edge of a part, not by a free hand: straight sides, right angles, clean rounds. */
export function guided(part: Part): boolean {
  const s = part.shapes[0];
  if (!s?.drawn) return false;
  const { points, calm } = s.drawn;
  const q = points.map(([x, y]) => ({ x, y }));
  const far = calm.kind === 'circle' ? q.map((p) => Math.abs(Math.hypot(p.x - calm.c[0], p.y - calm.c[1]) - calm.r)) : q.map((p) => Math.min(...calm.segs.map((x) => off(p, x))));
  return far.sort((a, b) => a - b)[Math.floor(far.length / 2)]! < STEADY && (calm.kind === 'circle' || calm.segs.some((x) => x.kind === 'line' && Math.hypot(x.b[0] - x.a[0], x.b[1] - x.a[1]) > 15));
}
