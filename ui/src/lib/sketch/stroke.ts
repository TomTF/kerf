/**
 * "Freihand" (Design-Konzept 20c): what a stroke of the finger was meant to be. Everything here
 * is measured in points of the screen, y up: how well a finger draws has to do with the screen,
 * not with the size of the part. `readings` gives the likely meanings, the best one first.
 */
export type XY = { x: number; y: number };

export type Read =
  | { kind: 'line'; v: [XY, XY] }
  /** Sides one after the other, both ends open. */
  | { kind: 'chain'; v: XY[] }
  /** Counter-clockwise from `a` to `b` around `c`; `back`: drawn from `b` to `a`. */
  | { kind: 'arc'; c: XY; a: XY; b: XY; back: boolean }
  | { kind: 'circle'; c: XY; r: number }
  /** `angle`: of the width against the horizontal (radians), 0 when nearly level. */
  | { kind: 'rect' | 'round' | 'slot'; c: XY; w: number; h: number; angle: number; r: number }
  /** A closed outline of straight sides. */
  | { kind: 'poly'; v: XY[] }
  /** As drawn: `hard` corners stay corners. */
  | { kind: 'free'; v: XY[]; hard: boolean[] };
export type ReadKind = Read['kind'];

/** Shorter than this is a tap, not a stroke. */
const SHORT = 14;
/** Nearly level, upright or square: what is within this is meant so (radians). */
export const NEAR = (10 * Math.PI) / 180;

const dist = (p: XY, q: XY) => Math.hypot(p.x - q.x, p.y - q.y);
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / (v.length || 1);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Points at even distances, the shake of the finger taken out a little. */
function even(raw: XY[], step = 4): XY[] {
  const out: XY[] = [raw[0]!];
  let rest = step;
  for (let i = 1; i < raw.length; i++) {
    let a = raw[i - 1]!;
    const b = raw[i]!;
    let l = dist(a, b);
    while (l >= rest) {
      a = { x: a.x + ((b.x - a.x) * rest) / l, y: a.y + ((b.y - a.y) * rest) / l };
      out.push(a);
      l = dist(a, b);
      rest = step;
    }
    rest -= l;
  }
  const last = raw[raw.length - 1]!;
  if (dist(out[out.length - 1]!, last) > step / 4) out.push(last);
  return out.map((p, i) => (i === 0 || i === out.length - 1 ? p : { x: (out[i - 1]!.x + 2 * p.x + out[i + 1]!.x) / 4, y: (out[i - 1]!.y + 2 * p.y + out[i + 1]!.y) / 4 }));
}

/** From a point to a side between two others. */
function off(p: XY, a: XY, b: XY): number {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
}

/** Where a line of points turns: the places between which it stays within `eps` of straight (Douglas-Peucker). */
function turns(q: XY[], from: number, to: number, eps: number): number[] {
  let [far, d] = [-1, eps];
  for (let i = from + 1; i < to; i++) {
    const o = off(q[i]!, q[from]!, q[to]!);
    if (o > d) [far, d] = [i, o];
  }
  return far < 0 ? [from, to] : [...turns(q, from, far, eps), ...turns(q, far, to, eps).slice(1)];
}

/** The straight line through points, by its middle and direction. */
function through(q: XY[]): { m: XY; u: XY } {
  const m = { x: mean(q.map((p) => p.x)), y: mean(q.map((p) => p.y)) };
  let [xx, xy, yy] = [0, 0, 0];
  for (const p of q) {
    xx += (p.x - m.x) ** 2;
    yy += (p.y - m.y) ** 2;
    xy += (p.x - m.x) * (p.y - m.y);
  }
  const t = Math.atan2(2 * xy, xx - yy) / 2;
  return { m, u: { x: Math.cos(t), y: Math.sin(t) } };
}

/** Corners put where the straight sides beside them meet, not where the finger went round. */
function sharpen(q: XY[], at: number[], closed: boolean): XY[] {
  const n = q.length;
  const sides = at.slice(0, closed ? undefined : -1).map((i, k) => {
    const j = at[(k + 1) % at.length]!;
    const len = (j - i + n) % n;
    const own = Array.from({ length: len + 1 }, (_, s) => q[(i + s) % n]!);
    const cut = Math.floor(own.length * 0.18);
    const core = own.slice(cut, own.length - cut);
    return core.length >= 3 ? through(core) : null;
  });
  return at.map((i, k) => {
    const p = q[i]!;
    const s = sides[(k - 1 + sides.length) % sides.length];
    const t = sides[k % sides.length];
    if (!closed && k === 0) return t ? foot(p, t) : p;
    if (!closed && k === at.length - 1) return s ? foot(p, s) : p;
    if (!s || !t) return p;
    const det = s.u.x * t.u.y - s.u.y * t.u.x;
    if (Math.abs(det) < 0.3) return p;
    const l = ((t.m.x - s.m.x) * t.u.y - (t.m.y - s.m.y) * t.u.x) / det;
    const x = { x: s.m.x + s.u.x * l, y: s.m.y + s.u.y * l };
    return dist(x, p) < 40 ? x : p;
  });
}
const foot = (p: XY, l: { m: XY; u: XY }): XY => {
  const t = (p.x - l.m.x) * l.u.x + (p.y - l.m.y) * l.u.y;
  return { x: l.m.x + l.u.x * t, y: l.m.y + l.u.y * t };
};

/** How far the points lie from a line of sides, on average. */
const offSides = (q: XY[], v: XY[]) => mean(q.map((p) => Math.min(...v.slice(1).map((b, i) => off(p, v[i]!, b)))));

/** The circle through points (least squares), or null when they lie on a line. */
function round(q: XY[]): { c: XY; r: number; err: number } | null {
  const m = { x: mean(q.map((p) => p.x)), y: mean(q.map((p) => p.y)) };
  let [xx, xy, yy, xz, yz, zz] = [0, 0, 0, 0, 0, 0];
  for (const p of q) {
    const [x, y] = [p.x - m.x, p.y - m.y];
    const z = x * x + y * y;
    xx += x * x;
    yy += y * y;
    xy += x * y;
    xz += x * z;
    yz += y * z;
    zz += z;
  }
  const det = 2 * (xx * yy - xy * xy);
  if (Math.abs(det) < 1e-6 * (xx + yy) ** 2) return null;
  const [a, b] = [(xz * yy - yz * xy) / det, (yz * xx - xz * xy) / det];
  const r = Math.sqrt(a * a + b * b + zz / q.length);
  const c = { x: m.x + a, y: m.y + b };
  return { c, r, err: mean(q.map((p) => Math.abs(dist(p, c) - r))) };
}

const boxed = (q: XY[]) => ({ x0: Math.min(...q.map((p) => p.x)), x1: Math.max(...q.map((p) => p.x)), y0: Math.min(...q.map((p) => p.y)), y1: Math.max(...q.map((p) => p.y)) });
const turned = (q: XY[], t: number): XY[] => {
  const [c, s] = [Math.cos(t), Math.sin(t)];
  return q.map((p) => ({ x: p.x * c - p.y * s, y: p.x * s + p.y * c }));
};

/**
 * The box a closed stroke fills and how round its corners are: `q` 0 for a rectangle, 1 when the
 * short sides are half circles. `err`: how far the stroke is off that shape, `uneven`: how much
 * its corners differ.
 */
function box(q: XY[]): { c: XY; w: number; h: number; angle: number; q: number; err: number; uneven: number } {
  let [best, angle] = [Infinity, 0];
  for (let d = 0; d < 90; d++) {
    const b = boxed(turned(q, (-d * Math.PI) / 180));
    const area = (b.x1 - b.x0) * (b.y1 - b.y0);
    if (area < best) [best, angle] = [area, (d * Math.PI) / 180];
  }
  if (angle > Math.PI / 4) angle -= Math.PI / 2;
  const own = turned(q, -angle);
  const b = boxed(own);
  const [w0, h0] = [b.x1 - b.x0, b.y1 - b.y0];
  const near = 0.2 * Math.min(w0, h0);
  // Each side where most of its middle half lies, not where the finger went furthest.
  const side = (v: (p: XY) => number, at: number, along: (p: XY) => number, lo: number, hi: number) => {
    const pts = own.filter((p) => Math.abs(v(p) - at) < near && along(p) > lo + (hi - lo) / 4 && along(p) < hi - (hi - lo) / 4);
    return pts.length ? mean(pts.map(v)) : at;
  };
  const [X, Y] = [(p: XY) => p.x, (p: XY) => p.y];
  const [x0, x1] = [side(X, b.x0, Y, b.y0, b.y1), side(X, b.x1, Y, b.y0, b.y1)];
  const [y0, y1] = [side(Y, b.y0, X, b.x0, b.x1), side(Y, b.y1, X, b.x0, b.x1)];
  const [w, h] = [x1 - x0, y1 - y0];
  const short = Math.min(w, h);
  const gaps = [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }].map((c) => Math.min(...own.map((p) => dist(p, c))));
  // A corner rounded by r is missed by (√2 − 1) · r.
  const r = Math.min(short / 2, mean(gaps) / (Math.SQRT2 - 1));
  const mid = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
  const err = mean(
    own.map((p) => {
      const [a, c] = [Math.abs(p.x - mid.x) - w / 2 + r, Math.abs(p.y - mid.y) - h / 2 + r];
      return Math.abs(Math.hypot(Math.max(a, 0), Math.max(c, 0)) + Math.min(Math.max(a, c), 0) - r);
    }),
  );
  return { c: turned([mid], angle)[0]!, w, h, angle: Math.abs(angle) < NEAR ? 0 : angle, q: r / (short / 2), err, uneven: (Math.max(...gaps) - Math.min(...gaps)) / short };
}

/** Where a stroke that comes back to its start is cut, so it closes; null when it stays open. */
function closing(q: XY[], length: number): XY[] | null {
  const n = q.length;
  const part = Math.max(1, Math.floor(n * 0.14));
  let [gap, from, to] = [Infinity, 0, n - 1];
  for (let i = 0; i < part; i++) {
    for (let j = n - part; j < n; j++) {
      // What is cut off counts a little: the ends themselves are preferred.
      const d = dist(q[i]!, q[j]!) + (i + n - 1 - j) * 0.6;
      if (d < gap) [gap, from, to] = [d, i, j];
    }
  }
  return dist(q[from]!, q[to]!) < 0.12 * length ? q.slice(from, to + 1) : null;
}

/** A closed stroke as sides, from the corner that sticks out most. */
function outline(q: XY[], eps: number): { v: XY[]; at: number[]; q: XY[] } {
  const m = { x: mean(q.map((p) => p.x)), y: mean(q.map((p) => p.y)) };
  const start = q.reduce((b, p, i) => (dist(p, m) > dist(q[b]!, m) ? i : b), 0);
  const ring = [...q.slice(start), ...q.slice(0, start)];
  const far = ring.reduce((b, p, i) => (dist(p, ring[0]!) > dist(ring[b]!, ring[0]!) ? i : b), 0);
  const all = [...ring, ring[0]!];
  let at = [...turns(all, 0, far, eps).slice(0, -1), ...turns(all, far, ring.length, eps).slice(0, -1)];
  // The two places it was cut at may lie on a side.
  at = at.filter((i, k) => {
    const [a, b] = [ring[at[(k - 1 + at.length) % at.length]!]!, ring[at[(k + 1) % at.length]!]!];
    return at.length <= 3 || off(ring[i]!, a, b) > eps * 0.7;
  });
  return { v: sharpen(ring, at, true), at, q: ring };
}

/** How far a closed line of sides turns at each corner (radians). */
const bend = (v: XY[], k: number) => {
  const [a, p, b] = [v[(k - 1 + v.length) % v.length]!, v[k]!, v[(k + 1) % v.length]!];
  return Math.abs(wrap(Math.atan2(b.y - p.y, b.x - p.x) - Math.atan2(p.y - a.y, p.x - a.x)));
};

/**
 * Whether the finger turned at the corners of these sides and not along them: how much of each
 * turn happens right at its corner, for the middle one of them. Around 1 for corners, small on a curve.
 */
function crisp(q: XY[], at: number[], closed: boolean): number {
  const n = q.length;
  const near = 5;
  const to = (i: number, j: number) => {
    const [a, b] = [q[(i + n) % n]!, q[(j + n) % n]!];
    return Math.atan2(b.y - a.y, b.x - a.x);
  };
  const parts = at.flatMap((i, k) => {
    if (!closed && (k === 0 || k === at.length - 1)) return [];
    const [a, z] = [at[(k - 1 + at.length) % at.length]!, at[(k + 1) % at.length]!];
    const all = Math.abs(wrap(to(i, z) - to(a, i)));
    if (!closed && (i < near || i + near >= n)) return [];
    return all < 0.2 ? [] : [Math.abs(wrap(to(i, i + near) - to(i - near, i))) / all];
  });
  return parts.length ? parts.sort((a, b) => a - b)[Math.floor(parts.length / 2)]! : 1;
}

function closedReadings(q: XY[], size: number): Read[] {
  const b = box(q);
  const r = (Math.min(b.w, b.h) / 2) * Math.min(1, b.q);
  const long = Math.max(b.w, b.h) / Math.min(b.w, b.h);
  const as = (kind: 'rect' | 'round' | 'slot', r: number): Read => ({ kind, c: b.c, w: b.w, h: b.h, angle: b.angle, r });
  const ring = round(q)!;
  const circle: Read = { kind: 'circle', c: ring.c, r: ring.r };
  const slot = as('slot', Math.min(b.w, b.h) / 2);
  const soft = as('round', Math.max(r, Math.min(b.w, b.h) * 0.12));
  const rect = as('rect', 0);
  const o = outline(q, Math.max(0.05 * size, 9));
  const poly: Read = { kind: 'poly', v: o.v };
  const straight = o.v.length >= 3 && o.v.length <= 12;
  const errPoly = straight ? offSides(q, [...o.v, o.v[0]!]) : Infinity;
  const f = outline(q, Math.max(0.012 * size, 3));
  const free: Read = { kind: 'free', v: f.at.map((i) => f.q[i]!), hard: f.at.map((_, k) => bend(f.at.map((i) => f.q[i]!), k) > (55 * Math.PI) / 180) };
  const short = Math.min(b.w, b.h);
  // As small as a hole, the shake looks like corners: no one draws rounded ones there.
  const three = o.v.length === 3 && crisp(o.q, o.at, true) > 0.8;
  const wheel = long < (short < 55 ? 1.65 : 1.35) && b.q > 0.4 && b.uneven < 0.34 && !three && (short < 90 ? ring.err < 0.1 * size : ring.err < 0.05 * size && ring.err < b.err * 1.1);
  const boxy: Read[] = wheel ? [circle, soft, rect, slot] : b.q > 0.72 ? (long > 1.25 ? [slot, soft, rect, circle] : [circle, soft, rect, slot]) : b.q > 0.36 ? [soft, rect, ...(long > 1.25 ? [slot, circle] : [circle, slot])] : [rect, soft, ...(long > 1.25 ? [slot] : [circle])];
  // Four square corners are a rectangle, even when the finger bowed a side.
  const square = o.v.length === 4 && o.v.every((_, k) => Math.abs(bend(o.v, k) - Math.PI / 2) < NEAR) && b.q < 0.72;
  const list =
    wheel || square || (b.err < Math.max(0.035 * size, 5) && b.uneven < (b.q > 0.72 ? 0.34 : 0.2))
      ? [...boxy, free]
      : errPoly < Math.max(0.025 * size, 4) && crisp(o.q, o.at, true) > 0.6
        ? [poly, free, ...boxy.slice(0, 2)]
        : [free, ...(straight ? [poly] : []), ...boxy.slice(0, 2)];
  // A slot as wide as long has no straight sides left.
  return list.filter((x) => x.kind !== 'slot' || long > 1.05);
}

function openReadings(q: XY[], length: number, size: number): Read[] {
  const [a, z] = [q[0]!, q[q.length - 1]!];
  const chord = dist(a, z);
  const most = Math.max(...q.map((p) => off(p, a, z)));
  const line: Read = { kind: 'line', v: [a, z] };
  const at = turns(q, 0, q.length - 1, Math.max(0.05 * size, 9));
  const v = sharpen(q, at, false);
  const chain: Read | null = v.length > 2 ? { kind: 'chain', v } : null;
  const ring = round(q);
  let arc: Read | null = null;
  if (ring && ring.r < 6 * size) {
    let sweep = 0;
    const ang = q.map((p) => Math.atan2(p.y - ring.c.y, p.x - ring.c.x));
    for (let i = 1; i < ang.length; i++) sweep += wrap(ang[i]! - ang[i - 1]!);
    const on = (p: XY): XY => {
      const d = dist(p, ring.c) || 1;
      return { x: ring.c.x + ((p.x - ring.c.x) / d) * ring.r, y: ring.c.y + ((p.y - ring.c.y) / d) * ring.r };
    };
    if (Math.abs(sweep) > 0.25 && Math.abs(sweep) < 6.1) arc = sweep > 0 ? { kind: 'arc', c: ring.c, a: on(a), b: on(z), back: false } : { kind: 'arc', c: ring.c, a: on(z), b: on(a), back: true };
  }
  if (most < Math.max(0.055 * chord, 5) && length < 1.12 * chord) return [line, ...(arc ? [arc] : [])];
  const errChain = chain ? offSides(q, v) : Infinity;
  const bent = arc && ring!.err < 0.05 * size && (ring!.err < errChain * 1.15 || crisp(q, at, false) < 0.6);
  const rest = [...(chain ? [chain] : []), line];
  return bent ? [arc!, ...rest] : chain ? [chain, ...(arc ? [arc] : []), line] : [line, ...(arc ? [arc] : [])];
}

/** What the stroke may be, the likeliest first; empty when it is too short to say. */
export function readings(raw: XY[]): Read[] {
  if (raw.length < 2) return [];
  const q = even(raw);
  const length = q.slice(1).reduce((n, p, i) => n + dist(p, q[i]!), 0);
  const b = boxed(q);
  const size = Math.hypot(b.x1 - b.x0, b.y1 - b.y0);
  if (size < SHORT || q.length < 3) return [];
  const loop = q.length > 8 ? closing(q, length) : null;
  const flat = Math.min(b.x1 - b.x0, b.y1 - b.y0) / size;
  // There and back again on the same line encloses nothing.
  return loop && (flat > 0.08 || box(loop).h > 8) && loop.length > 8 ? closedReadings(loop, size) : openReadings(q, length, size);
}

/** The same in another measure, moved: from the screen into the drawing. */
export function mapped(r: Read, at: (p: XY) => XY, k: number): Read {
  switch (r.kind) {
    case 'line':
      return { ...r, v: [at(r.v[0]), at(r.v[1])] };
    case 'chain':
    case 'poly':
    case 'free':
      return { ...r, v: r.v.map(at) };
    case 'arc':
      return { ...r, c: at(r.c), a: at(r.a), b: at(r.b) };
    case 'circle':
      return { ...r, c: at(r.c), r: r.r * k };
    default:
      return { ...r, c: at(r.c), w: r.w * k, h: r.h * k, r: r.r * k };
  }
}
