/**
 * "Rundum größer oder kleiner" (Design-Konzept 20b): a closed outline moved out or in by the same
 * distance all round, for a lid, a gasket, a counter plate. "Rahmen" keeps the old outline and
 * draws the new one beside it, held at that distance; "Neues Teil" changes the outline itself.
 */
import { setCorner, opening, sidesAt } from './corners';
import { addCon, addEnt, addPoint, alike, between, carrier, dropUnused, entity, gapValue, length, point, radius, spanNow, sweep, type Con, type Ent, type New, type Path, type Sized, type Sketch } from './model';
import { roundings } from './contour';
import { crossed, expand, loops, whole, type Loop, type XY } from './pattern';
import { freedom, inside } from './solve';

type Drawn = Extract<Ent, { kind: 'line' | 'arc' }>;

/** One side of the outline in its order: from `a` to `z`, `b` its bulge that way. */
interface Side {
  e: Drawn;
  a: number;
  z: number;
  b: number;
}

/** The sides of a closed chain in order; null when more than one outline runs through a point. */
function ring(s: Sketch, l: Loop): Side[] | null {
  const left = l.ents.filter((e): e is Drawn => e.kind === 'line' || e.kind === 'arc');
  if (!l.closed || left.length < 2 || left.length !== l.ents.length) return null;
  const out: Side[] = [];
  let at = left[0]!.a;
  while (left.length) {
    const next = left.filter((e) => e.a === at || e.b === at);
    if (!next.length || (out.length && next.length > 1)) return null;
    const e = next.find((x) => x.a === at) ?? next[0]!;
    left.splice(left.indexOf(e), 1);
    const z = e.a === at ? e.b : e.a;
    const b = e.kind === 'arc' ? Math.tan(sweep(s, e) / 4) : 0;
    out.push({ e, a: at, z, b: e.a === at ? b : -b });
    at = z;
  }
  return at === out[0]!.a ? out : null;
}

const FULL = 2 * Math.PI;

/** Area inside, positive when the outline runs counter-clockwise. */
function area(q: XY[], b: number[]): number {
  return q.reduce((sum, p, i) => {
    const z = q[(i + 1) % q.length]!;
    const w = 4 * Math.atan(b[i]!);
    const r = b[i] ? (Math.hypot(z.x - p.x, z.y - p.y) * (1 + b[i]! ** 2)) / (4 * Math.abs(b[i]!)) : 0;
    return sum + (p.x * z.y - z.x * p.y) / 2 + ((w - Math.sin(w)) * r * r) / 2;
  }, 0);
}

type Track = { p: XY; u: XY } | { c: XY; r: number; ccw: boolean };

/**
 * Corners and bulges of the outline moved out by `d` (in when negative), or null when a side would
 * vanish. The sides keep their number and their direction.
 */
export function moved(q: XY[], b: number[], d: number): { q: XY[]; b: number[] } | null {
  const n = q.length;
  const way = area(q, b) > 0 ? 1 : -1;
  const tracks: Track[] = [];
  for (let i = 0; i < n; i++) {
    const [p, z] = [q[i]!, q[(i + 1) % n]!];
    const l = Math.hypot(z.x - p.x, z.y - p.y);
    if (l < 1e-9) return null;
    const u = { x: (z.x - p.x) / l, y: (z.y - p.y) / l };
    if (!b[i]) {
      tracks.push({ p: { x: p.x + u.y * d * way, y: p.y - u.x * d * way }, u });
      continue;
    }
    const k = (1 - b[i]! ** 2) / (4 * b[i]!);
    const c = { x: (p.x + z.x) / 2 - (z.y - p.y) * k, y: (p.y + z.y) / 2 + (z.x - p.x) * k };
    const r = Math.hypot(p.x - c.x, p.y - c.y) + (b[i]! > 0 === way > 0 ? d : -d);
    if (r < 1e-6) return null;
    tracks.push({ c, r, ccw: b[i]! > 0 });
  }
  /** Which way the outline runs along side `i` at the spot `p`. */
  const dir = (i: number, p: XY): XY => {
    const t = tracks[i]!;
    if ('u' in t) return t.u;
    const l = Math.hypot(p.x - t.c.x, p.y - t.c.y) || 1;
    const k = t.ccw ? 1 : -1;
    return { x: (-(p.y - t.c.y) / l) * k, y: ((p.x - t.c.x) / l) * k };
  };
  const to: XY[] = [];
  for (let i = 0; i < n; i++) {
    const o = (i + n - 1) % n;
    const p = q[i]!;
    const [u, v] = [dir(o, p), dir(i, p)];
    const shift = (w: XY): XY => ({ x: p.x + w.y * d * way, y: p.y - w.x * d * way });
    const [e, f] = [shift(u), shift(v)];
    // Running on smoothly: the corner moves square to both.
    if (Math.abs(u.x * v.y - u.y * v.x) < 1e-6) {
      if (u.x * v.x + u.y * v.y < 0) return null;
      to.push(e);
      continue;
    }
    const hits = meet(tracks[o]!, tracks[i]!);
    if (!hits.length) return null;
    const near = { x: (e.x + f.x) / 2, y: (e.y + f.y) / 2 };
    to.push(hits.reduce((x, y) => (Math.hypot(y.x - near.x, y.y - near.y) < Math.hypot(x.x - near.x, x.y - near.y) ? y : x)));
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const [p, z, t] = [to[i]!, to[(i + 1) % n]!, tracks[i]!];
    if ('u' in t) {
      if ((z.x - p.x) * t.u.x + (z.y - p.y) * t.u.y < 1e-6) return null;
      out.push(0);
      continue;
    }
    const turn = Math.atan2(z.y - t.c.y, z.x - t.c.x) - Math.atan2(p.y - t.c.y, p.x - t.c.x);
    const w = (((t.ccw ? turn : -turn) % FULL) + FULL) % FULL;
    // Gone past its own end: nothing is left of the arc.
    if (w < 1e-6 || Math.abs(w - 4 * Math.atan(Math.abs(b[i]!))) > Math.PI) return null;
    out.push((t.ccw ? 1 : -1) * Math.tan(w / 4));
  }
  return { q: to, b: out };
}

function meet(k: Track, o: Track): XY[] {
  if ('u' in k && 'u' in o) {
    const x = k.u.x * o.u.y - k.u.y * o.u.x;
    const t = ((o.p.x - k.p.x) * o.u.y - (o.p.y - k.p.y) * o.u.x) / x;
    return [{ x: k.p.x + k.u.x * t, y: k.p.y + k.u.y * t }];
  }
  if ('u' in k || 'u' in o) {
    const [l, c] = ('u' in k ? [k, o] : [o, k]) as [Extract<Track, { u: XY }>, Extract<Track, { c: XY }>];
    const f = (c.c.x - l.p.x) * l.u.x + (c.c.y - l.p.y) * l.u.y;
    const foot = { x: l.p.x + l.u.x * f, y: l.p.y + l.u.y * f };
    const h = c.r ** 2 - (foot.x - c.c.x) ** 2 - (foot.y - c.c.y) ** 2;
    if (h < 0) return [];
    return [-Math.sqrt(h), Math.sqrt(h)].map((t) => ({ x: foot.x + l.u.x * t, y: foot.y + l.u.y * t }));
  }
  const [a, b] = [k, o] as [Extract<Track, { c: XY }>, Extract<Track, { c: XY }>];
  const d = Math.hypot(b.c.x - a.c.x, b.c.y - a.c.y);
  if (d < 1e-9 || d > a.r + b.r || d < Math.abs(a.r - b.r)) return [];
  const m = (d * d + a.r ** 2 - b.r ** 2) / (2 * d);
  const w = Math.sqrt(Math.max(0, a.r ** 2 - m * m));
  const [ux, uy] = [(b.c.x - a.c.x) / d, (b.c.y - a.c.y) / d];
  return [-w, w].map((t) => ({ x: a.c.x + ux * m - uy * t, y: a.c.y + uy * m + ux * t }));
}

/** The one closed outline all chosen elements belong to, its other half included; null when there is none. */
export function outlineOf(s: Sketch, sel: readonly number[]): Loop | null {
  if (!sel.length) return null;
  const inOne = (ls: Loop[]) => ls.find((x) => x.closed && sel.every((id) => x.ents.some((e) => e.id === id))) ?? null;
  return inOne(loops(s)) ?? (s.pats.some((p) => p.kind === 'mirror') ? inOne(loops(expand({ ...s, corners: undefined, pats: s.pats.filter((p) => p.kind === 'mirror') }).s)) : null);
}

/** The outline "Rundum größer oder kleiner" is offered for: the chosen one, holes in it may be chosen along; 'open' while it does not close, null for several shapes. */
export function aroundTarget(s: Sketch, sel: readonly number[]): number[] | 'open' | null {
  const chosen = whole(s).filter((l) => l.ents.some((e) => sel.includes(e.id)));
  if (!chosen.length) return null;
  if (chosen.some((l) => !l.closed)) return 'open';
  const size = (l: Loop) => (l.box.maxX - l.box.minX) * (l.box.maxY - l.box.minY);
  const [big, ...rest] = chosen.sort((a, b) => size(b) - size(a)) as [Loop, ...Loop[]];
  if (!rest.every((l) => inside({ x: (l.box.minX + l.box.maxX) / 2, y: (l.box.minY + l.box.maxY) / 2 }, big.traces))) return null;
  const own = big.ents.flatMap((e) => (entity(s, e.id) ? [e.id] : []));
  return outlineOf(s, own) ? own : null;
}

export type AroundAs = 'frame' | 'part';

/** Round corners of a contour after moving out by `d`: an outer one grows, an inner one shrinks. */
const rounder = (r: number, outer: boolean, d: number) => Math.max(0, r + (outer ? d : -d));

/** What is set at a corner after moving it out by `d`; 0: sharp. */
function cornerAfter(c: { kind: 'round' | 'cut'; v: number }, angle: number, d: number): number {
  if (c.kind === 'round') return c.v + d;
  const h = c.v * Math.cos(angle / 2) + d / Math.sin(angle / 2) - d;
  return h / Math.cos(angle / 2);
}

/**
 * Moves the outline of `sel` out by `d` mm (in when negative), in place. The elements of the new
 * outline, or null when a side would vanish or the outline would cross itself.
 */
export function around(s: Sketch, sel: readonly number[], d: number, as: AroundAs): number[] | null {
  const l = outlineOf(s, sel);
  if (!l) return null;
  const only = l.ents[0]!;
  if (only.kind === 'circle') {
    const r = only.r + d;
    if (r < 0.05) return null;
    if (as === 'frame') {
      const id = addEnt(s, { kind: 'circle', c: only.c, r });
      addCon(s, { kind: 'radius', e: id, value: r });
      return [id];
    } else {
      const e = entity(s, only.id) as Extract<Ent, { kind: 'circle' }>;
      leave(s, e.id);
      s.cons = s.cons.filter((c) => !(c.kind === 'tangent' && (c.e === e.id || c.f === e.id)));
      e.r = r;
      addCon(s, { kind: 'radius', e: e.id, value: r });
      // Its rim is elsewhere now, its middle is not.
      s.cons = s.cons.map((c) => (c.kind === 'span' && c.rim && (c.e === e.id || c.f === e.id) ? spanNow(s, c) : c));
      return [e.id];
    }
  }
  return only.kind === 'path' ? contour(s, only, d, as) : chain(s, l, d, as);
}

/** Takes a round out of those held equal: only it changes, the others stay equal and keep their size. */
function leave(s: Sketch, id: number) {
  const size = carrier(s, id, 'radius');
  const rest = alike(s, id).filter((x) => x !== id);
  s.cons = s.cons.filter((c) => c !== size && !(c.kind === 'equal' && (c.e === id || c.f === id)));
  const [first] = rest;
  if (first === undefined) return;
  if (size) s.cons.push({ ...size, e: first });
  for (const o of rest) if (!alike(s, first).includes(o)) addCon(s, { kind: 'equal', e: first, f: o });
}

function contour(s: Sketch, from: Path, d: number, as: AroundAs): number[] | null {
  const at = (id: number) => point(s, id);
  const q = from.v.map((id) => ({ x: at(id).x, y: at(id).y }));
  const to = moved(q, from.b, d);
  if (!to) return null;
  const way = area(q, from.b) > 0;
  const ws = roundings(at, from);
  const r = from.r.map((x, i) => (typeof x === 'number' && x > 0 ? rounder(ws[i]!.r, ws[i]!.turn > 0 === way, d) : x));
  let e = from;
  if (as === 'frame') {
    const v = to.q.map((p) => addPoint(s, p.x, p.y));
    e = entity(s, addEnt(s, { kind: 'path', v, r, b: to.b })) as Path;
  } else {
    from.v.forEach((id, i) => Object.assign(at(id), to.q[i]));
    [e.r, e.b] = [r, to.b];
    delete e.from;
  }
  return crossed({ ...s, pats: [], ents: [e] }) ? null : [e.id];
}

function chain(s: Sketch, l: Loop, d: number, as: AroundAs): number[] | null {
  // The other half as elements, to run all round.
  const x = l.ents.every((e) => entity(s, e.id)) ? s : expand({ ...s, corners: undefined, pats: s.pats.filter((p) => p.kind === 'mirror') }).s;
  let sides = ring(x, l);
  if (!sides) return null;
  const spot = (id: number): XY => point(x, id);
  const q0 = sides.map((k) => spot(k.a));
  const way = area(q0, sides.map((k) => k.b)) > 0;
  const convex = (k: Side) => k.b !== 0 && k.b > 0 === way;
  // A round corner smaller than the way in is a sharp one afterwards: its arc goes first.
  const gone = sides.filter((k) => k.e.kind === 'arc' && radius(x, k.e) + (convex(k) ? d : -d) < 1e-6);
  const swap = new Map<number, XY>();
  for (const k of gone) {
    const i = sides.indexOf(k);
    const [o, n] = [sides[(i + sides.length - 1) % sides.length]!, sides[(i + 1) % sides.length]!];
    if (x !== s || o.b || n.b || o === n) return null;
    const line = (y: Side): Track => ({ p: spot(y.a), u: { x: spot(y.z).x - spot(y.a).x, y: spot(y.z).y - spot(y.a).y } });
    const [p, r] = [line(o), line(n)] as [Extract<Track, { u: XY }>, Extract<Track, { u: XY }>];
    if (Math.abs(p.u.x * r.u.y - p.u.y * r.u.x) < 1e-9) return null;
    swap.set(k.a, meet(p, r)[0]!);
    n.a = k.a;
  }
  sides = sides.filter((k) => !gone.includes(k));
  // Taken out, the neighbours of a corner that went meet in its first point.
  sides.forEach((k, i) => (k.z = sides![(i + 1) % sides!.length]!.a));
  const q = sides.map((k) => swap.get(k.a) ?? spot(k.a));
  const to = moved(q, sides.map((k) => k.b), d);
  if (!to) return null;
  const corners = new Map((s.corners ?? []).flatMap((c) => {
    const two = sidesAt(s, c.p);
    if (!two) return [];
    const i = sides!.findIndex((k) => k.a === c.p);
    if (i < 0) return [];
    const [a, p, z] = [q[(i + q.length - 1) % q.length]!, q[i]!, q[(i + 1) % q.length]!];
    const outer = (p.x - a.x) * (z.y - p.y) - (p.y - a.y) * (z.x - p.x) > 0 === way;
    return [[c.p, { kind: c.kind, v: cornerAfter(c, opening(s, c.p, ...two), outer ? d : -d) }] as const];
  }));

  if (as === 'frame' && x !== s) {
    // Beside a mirrored outline: one free contour all round.
    const v = to.q.map((p) => addPoint(s, p.x, p.y));
    const e = entity(s, addEnt(s, { kind: 'path', v, r: v.map(() => 0), b: to.b })) as Path;
    return crossed({ ...s, pats: [], ents: [e] }) ? null : [e.id];
  }
  return as === 'frame' ? frame(s, sides, to, corners, Math.abs(d)) : inPlace(s, sides, gone, to, corners);
}

type Corners = Map<number, { kind: 'round' | 'cut'; v: number }>;

/** The new outline beside the old one: each side as far from its old one all along, so the frame keeps its width. */
function frame(s: Sketch, sides: Side[], to: { q: XY[]; b: number[] }, corners: Corners, d: number): number[] | null {
  const before = freedom(s).open;
  const v = to.q.map((p) => addPoint(s, p.x, p.y));
  const n = v.length;
  const twin = new Map<number, number>();
  sides.forEach((k, i) => {
    const [a, z] = [v[i]!, v[(i + 1) % n]!];
    twin.set(k.e.id, addEnt(s, k.e.kind === 'line' ? { kind: 'line', a, b: z } : { kind: 'arc', c: k.e.c, a: k.b > 0 ? a : z, b: k.b > 0 ? z : a }));
  });
  sides.forEach((k, i) => {
    const c = corners.get(k.a);
    if (c && c.v > 0.05) setCorner(s, v[i]!, c);
  });
  for (const k of sides) {
    const e = twin.get(k.e.id)!;
    if (k.e.kind === 'arc') {
      addCon(s, { kind: 'radius', e, value: radius(s, entity(s, e)!) });
      continue;
    }
    const g = gapValue((id) => point(s, id), k.e, entity(s, e) as Sized);
    addCon(s, { kind: 'parallel', e: k.e.id, f: e });
    addCon(s, { kind: 'distance', e: k.e.id, f: e, value: d, side: g.d < 0 ? -1 : 1 });
  }
  for (const c of s.cons.filter((c) => c.kind === 'tangent')) if ('f' in c && twin.has(c.e) && twin.has(c.f)) addCon(s, { ...c, e: twin.get(c.e)!, f: twin.get(c.f)! } as New<Con>);
  hold(s, [...twin.values()], before);
  const own = new Set(twin.values());
  return crossed({ ...s, pats: [], ents: s.ents.filter((e) => own.has(e.id)) }) ? null : [...own];
}

/** Sets lengths of `ents` as they are while that leaves less open than before, until nothing new is open. */
function hold(s: Sketch, ents: number[], before: number) {
  let open = freedom(s).open;
  for (const id of ents) {
    if (open <= before) return;
    const e = entity(s, id)!;
    const c = e.kind === 'line' ? ({ kind: 'length', e: id, value: length(s, e) } as const) : ({ kind: 'angle', e: id, value: (sweep(s, e as Extract<Ent, { kind: 'arc' }>) * 180) / Math.PI, side: 1 } as const);
    const con = addCon(s, c);
    const now = freedom(s).open;
    if (now < open) open = now;
    else s.cons = s.cons.filter((x) => x.id !== con);
  }
}

/** The outline itself, its sizes measured again; what lies in it stays where it is. */
function inPlace(s: Sketch, sides: Side[], gone: Side[], to: { q: XY[]; b: number[] }, corners: Corners): number[] | null {
  const own = new Set(sides.map((k) => k.e.id));
  const kindOf = (e: Ent) => (e.kind === 'line' ? 'length' : 'radius');
  const sized = s.ents.filter((e) => e.kind !== 'path' && carrier(s, e.id, kindOf(e))).map((e) => e.id);
  const lost = new Set(gone.map((k) => k.e.id));
  s.ents = s.ents.filter((e) => !lost.has(e.id));
  s.cons = s.cons.filter((c) => !lost.has(c.e) && !('f' in c && lost.has(c.f)));
  for (const k of sides) {
    // Where a corner went, the sides beside it meet in the point that is left.
    const e = entity(s, k.e.id);
    if (e?.kind === 'line' || e?.kind === 'arc') [e.a, e.b] = (e.kind === 'arc' ? k.b > 0 : e.a === k.a || e.b === k.z) ? [k.a, k.z] : [k.z, k.a];
  }
  sides.forEach((k, i) => {
    const p = s.pts.find((o) => o.id === k.a);
    if (p) Object.assign(p, to.q[i]);
  });
  const P = (id: number) => point(s, id);
  s.cons = s.cons.flatMap((c): Con[] => {
    const mine = own.has(c.e);
    const both = 'f' in c && own.has(c.f);
    if (c.kind === 'span') return [spanNow(s, c)];
    if (!mine && !both) return [c];
    const e = entity(s, c.e)!;
    const f = 'f' in c ? entity(s, c.f) : undefined;
    // Changed: no longer from the photo.
    const { from: _, ...plain } = c;
    const same = plain as Con;
    switch (c.kind) {
      case 'length':
        return [{ ...same, value: length(s, e) } as Con];
      case 'radius':
        return [{ ...same, value: radius(s, e) } as Con];
      case 'angle':
        return e.kind === 'arc' ? [{ ...same, value: (sweep(s, e) * 180) / Math.PI } as Con] : [c];
      case 'between':
        return e.kind === 'line' && f?.kind === 'line' ? [{ ...c, ...between(s, e, f) }] : [];
      case 'distance': {
        if (e.kind === 'path' || !f || f.kind === 'path') return [];
        const g = gapValue(P, e, f);
        const side = c.side * g.d < 0 && g.kind !== 'centres' && Math.abs(g.d) > 1e-6 ? (-c.side as 1 | -1) : c.side;
        return [{ ...(Math.abs(Math.abs(g.d) - c.value) < 1e-6 ? c : same), value: Math.abs(g.d), side } as Con];
      }
      case 'equal': {
        // Held equal to something that did not change with it: no longer so.
        const size = (x: Ent) => (x.kind === 'line' ? length(s, x) : radius(s, x));
        return f && Math.abs(size(e) - size(f)) < 1e-6 ? [c] : [];
      }
      case 'tangent':
        return mine && both ? [c] : [];
      default:
        return [c];
    }
  });
  // An element that had its size through one held equal to it keeps it as its own.
  for (const id of sized) {
    const e = entity(s, id);
    if (e && !carrier(s, id, kindOf(e))) addCon(s, { kind: kindOf(e), e: id, value: e.kind === 'line' ? length(s, e) : radius(s, e) });
  }
  for (const [p, c] of corners) setCorner(s, p, c.v > 0.05 ? c : null);
  dropUnused(s);
  const all = s.ents.filter((e) => own.has(e.id) || s.pats.some((p) => p.kind === 'mirror' && p.of.includes(e.id)));
  return crossed({ ...s, ents: all, pats: s.pats.filter((p) => p.kind === 'mirror') }) ? null : [...own];
}

/** The furthest in (or out) the outline can go, to a tenth (mm). */
export function furthest(s: Sketch, sel: readonly number[], sign: 1 | -1, limit = 1000): number {
  const ok = (d: number) => around(JSON.parse(JSON.stringify(s)) as Sketch, sel, sign * d, 'part') !== null;
  let [lo, hi] = [0, limit];
  if (ok(hi)) return hi;
  while (hi - lo > 0.05) {
    const m = (lo + hi) / 2;
    if (ok(m)) lo = m;
    else hi = m;
  }
  return Math.floor(lo * 10) / 10;
}
