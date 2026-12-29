/** Puts what a stroke was read as (stroke.ts) into the sketch: with the conditions meant by it, its loose ends joined to those near by. */
import { setCorner } from './corners';
import { looseEnds } from './hints';
import { addCon, addEnt, addPoint, entity, point, type Sketch } from './model';
import { NEAR, type Read, type XY } from './stroke';

/** Lines between points one after the other, with the conditions they nearly keep. */
function sides(s: Sketch, ids: number[], closed: boolean, auto: boolean): number[] {
  const n = ids.length;
  const own = ids.slice(0, closed ? n : n - 1).map((a, i) => addEnt(s, { kind: 'line', a, b: ids[(i + 1) % n]! }));
  if (!auto) return own;
  const dir = own.map((id) => {
    const e = entity(s, id)!;
    if (e.kind !== 'line') return 0;
    const [a, b] = [point(s, e.a), point(s, e.b)];
    return Math.atan2(b.y - a.y, b.x - a.x);
  });
  const held = own.map((e, i) => {
    const kind = Math.abs(Math.sin(dir[i]!)) < Math.sin(NEAR) ? 'horizontal' : Math.abs(Math.cos(dir[i]!)) < Math.sin(NEAR) ? 'vertical' : null;
    if (kind) addCon(s, { kind, e });
    return !!kind;
  });
  // Nearly square to its neighbour, unless both are level and upright already. Round a closed outline one is left out: it follows.
  let square = 0;
  own.forEach((e, i) => {
    const j = (i + 1) % own.length;
    if ((!closed && j === 0) || (held[i] && held[j]) || square >= (closed ? own.length - 1 : own.length)) return;
    if (Math.abs(Math.cos(dir[j]! - dir[i]!)) >= Math.sin(NEAR)) return;
    addCon(s, { kind: 'perpendicular', e, f: own[j]! });
    square++;
  });
  return own;
}

/** The loose end of the sketch near `p`, else a new point there. */
function end(s: Sketch, p: XY, reach: number, not: number[] = []): number {
  let [best, d] = [-1, reach];
  for (const id of looseEnds(s).pts) {
    if (not.includes(id)) continue;
    const q = point(s, id);
    const o = Math.hypot(q.x - p.x, q.y - p.y);
    if (o < d) [best, d] = [id, o];
  }
  return best >= 0 ? best : addPoint(s, p.x, p.y);
}

/** Adds the shape; `reach`: how near a loose end has to be to be joined (mm). Returns its elements. */
export function put(s: Sketch, r: Read, reach: number, auto = true): number[] {
  const add = (p: XY) => addPoint(s, p.x, p.y);
  switch (r.kind) {
    case 'line':
    case 'chain': {
      const a = end(s, r.v[0]!, reach);
      const b = end(s, r.v[r.v.length - 1]!, reach, [a]);
      return sides(s, [a, ...r.v.slice(1, -1).map(add), b], false, auto);
    }
    case 'arc': {
      const a = end(s, r.a, reach);
      const b = end(s, r.b, reach, [a]);
      return [addEnt(s, { kind: 'arc', c: add(r.c), a, b })];
    }
    case 'circle': {
      // Holes drawn nearly alike are meant alike: one diameter to type for all of them.
      const like = s.ents.find((e) => e.kind === 'circle' && Math.abs(e.r - r.r) < 0.15 * Math.max(e.r, r.r));
      const e = addEnt(s, { kind: 'circle', c: add(r.c), r: like?.kind === 'circle' ? like.r : r.r });
      if (like && auto) addCon(s, { kind: 'equal', e: like.id, f: e });
      return [e];
    }
    case 'poly':
      return sides(s, r.v.map(add), true, auto);
    case 'free':
      return [addEnt(s, { kind: 'path', v: r.v.map(add), r: r.hard.map((h) => (h ? 0 : 'soft')), b: r.v.map(() => 0) })];
  }
  const [c, d] = [Math.cos(r.angle), Math.sin(r.angle)];
  const at = (x: number, y: number) => add({ x: r.c.x + x * c - y * d, y: r.c.y + x * d + y * c });
  const [w, h] = [r.w / 2, r.h / 2];
  if (r.kind !== 'slot') {
    const v = [at(-w, -h), at(w, -h), at(w, h), at(-w, h)];
    const own = v.map((a, i) => addEnt(s, { kind: 'line', a, b: v[(i + 1) % 4]! }));
    if (r.angle === 0) own.forEach((e, i) => addCon(s, { kind: i % 2 ? 'vertical' : 'horizontal', e }));
    else own.slice(0, 3).forEach((e, i) => addCon(s, { kind: 'perpendicular', e, f: own[i + 1]! }));
    if (r.kind === 'round') for (const p of v) setCorner(s, p, { kind: 'round', v: r.r });
    return own;
  }
  // Along its longer way: two sides, and a half circle at each end that runs into them.
  const flat = r.w >= r.h;
  const q = Math.min(w, h);
  const l = Math.max(w, h) - q;
  const on = (x: number, y: number) => (flat ? at(x, y) : at(-y, x));
  const [p1, p2, p3, p4] = [on(-l, -q), on(l, -q), on(l, q), on(-l, q)] as const;
  const low = addEnt(s, { kind: 'line', a: p1, b: p2 });
  const right = addEnt(s, { kind: 'arc', c: on(l, 0), a: p2, b: p3 });
  const top = addEnt(s, { kind: 'line', a: p3, b: p4 });
  const left = addEnt(s, { kind: 'arc', c: on(-l, 0), a: p4, b: p1 });
  if (r.angle === 0) addCon(s, { kind: flat ? 'horizontal' : 'vertical', e: low });
  addCon(s, { kind: 'parallel', e: low, f: top });
  for (const e of [right, left]) for (const f of [low, top]) addCon(s, { kind: 'tangent', e: f, f: e });
  return [low, right, top, left];
}

/** Everything `k` times as large: a rough sketch gets its size from the first one typed. */
export function scale(s: Sketch, k: number) {
  for (const p of s.pts) {
    p.x *= k;
    p.y *= k;
  }
  for (const e of s.ents) if (e.kind === 'circle') e.r *= k;
    else if (e.kind === 'path') e.r = e.r.map((r) => (r === 'soft' ? r : r * k));
  // No one draws a rounding to a tenth.
  for (const c of s.corners ?? []) c.v = Math.max(0.5, Math.round(c.v * k));
  for (const c of s.cons) if (c.kind === 'length' || c.kind === 'radius' || c.kind === 'distance' || c.kind === 'span') c.value *= k;
  for (const p of s.pats) {
    if (p.kind === 'row') {
      p.step *= k;
      p.edge *= k;
    } else if (p.kind === 'grid') {
      p.dx *= k;
      p.dy *= k;
    }
  }
}
