/**
 * Corners between two lines, cut round or slanted (Design-Konzept 20b). In the sketch the lines
 * still meet: sizes reach to the corner, and "Scharf" brings it back. What is drawn and cut comes
 * from `shaped`.
 */
import { addEnt, addPoint, isHelp, type CornerCut, type Ent, type Pt, type Sketch } from './model';

type Line = Extract<Ent, { kind: 'line' }>;
type XY = { x: number; y: number };

/** The two lines that meet in a point and nothing else does; null for any other point, or where they run straight on. */
export function sidesAt(s: Sketch, p: number): [Line, Line] | null {
  const at = s.ents.filter((e) => !isHelp(e) && (e.kind === 'line' || e.kind === 'arc') && (e.a === p || e.b === p));
  const [e, f] = at;
  if (at.length !== 2 || e?.kind !== 'line' || f?.kind !== 'line') return null;
  return Math.abs(Math.sin(opening(s, p, e, f))) < 1e-4 ? null : [e, f];
}

const far = (e: Line, p: number) => (e.a === p ? e.b : e.a);
const spot = (s: Sketch, id: number): Pt => s.pts.find((q) => q.id === id)!;

/** Unit vector and length from the corner along a side. */
function leg(s: Sketch, p: number, e: Line): XY & { l: number } {
  const [a, b] = [spot(s, p), spot(s, far(e, p))];
  const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { x: (b.x - a.x) / l, y: (b.y - a.y) / l, l };
}

/** The angle between two sides at their corner (radians, 0 … π). */
export function opening(s: Sketch, p: number, e: Line, f: Line): number {
  const [u, v] = [leg(s, p, e), leg(s, p, f)];
  return Math.abs(Math.atan2(u.x * v.y - u.y * v.x, u.x * v.x + u.y * v.y));
}

/** What is taken off each side for a corner of this kind and size (mm). */
const taken = (c: Pick<CornerCut, 'kind' | 'v'>, angle: number) => (c.kind === 'cut' ? c.v : c.v / Math.tan(angle / 2));

/**
 * How much of every corner there is room for: 1 as set, less where two corners would take more of
 * the side between them than there is.
 */
export function fits(s: Sketch): Map<number, { sides: [Line, Line]; angle: number; k: number; cut: CornerCut }> {
  const all = new Map<number, { sides: [Line, Line]; angle: number; k: number; cut: CornerCut }>();
  for (const cut of s.corners ?? []) {
    const sides = sidesAt(s, cut.p);
    if (sides) all.set(cut.p, { sides, angle: opening(s, cut.p, ...sides), k: 1, cut });
  }
  const want = (p: number) => {
    const c = all.get(p);
    return c ? taken(c.cut, c.angle) : 0;
  };
  for (const c of all.values()) for (const e of c.sides) c.k = Math.min(c.k, leg(s, c.cut.p, e).l / (want(e.a) + want(e.b)));
  return all;
}

/** The sketch as it is drawn and cut: lines shortened at their corners, an arc or a slanted line in between; `made`: these, with their corner. */
export function shaped(s: Sketch): { s: Sketch; made: Map<number, number> } {
  const made = new Map<number, number>();
  if (!s.corners?.length) return { s, made };
  const all = fits(s);
  const out: Sketch = { ...s, pts: [...s.pts], ents: [...s.ents] };
  const swap = new Map<number, Line>();
  for (const [p, c] of all) {
    const at = spot(s, p);
    const t = taken(c.cut, c.angle) * c.k;
    const [a, b] = c.sides.map((e) => {
      const u = leg(s, p, e);
      const id = addPoint(out, at.x + u.x * t, at.y + u.y * t);
      const now = swap.get(e.id) ?? { ...e };
      if (e.a === p) now.a = id;
      else now.b = id;
      swap.set(e.id, now);
      return { id, u };
    }) as { id: number; u: XY }[] as [{ id: number; u: XY }, { id: number; u: XY }];
    if (c.cut.kind === 'cut') {
      made.set(addEnt(out, { kind: 'line', a: a.id, b: b.id }), p);
      continue;
    }
    // The centre lies between the sides, as far from both as the radius.
    const r = c.cut.v * c.k;
    const [mx, my] = [a.u.x + b.u.x, a.u.y + b.u.y];
    const d = r / Math.sin(c.angle / 2) / Math.hypot(mx, my);
    const o = addPoint(out, at.x + mx * d, at.y + my * d);
    // Counter-clockwise round the centre, on the side of the corner.
    const left = a.u.x * b.u.y - a.u.y * b.u.x < 0;
    made.set(addEnt(out, { kind: 'arc', c: o, a: left ? a.id : b.id, b: left ? b.id : a.id }), p);
  }
  out.ents = out.ents.map((e) => swap.get(e.id) ?? e);
  return { s: out, made };
}

/** The corner as it is set. */
export const cornerOf = (s: Sketch, p: number): CornerCut | undefined => s.corners?.find((c) => c.p === p);

/** Sets a corner, or makes it sharp again. */
export function setCorner(s: Sketch, p: number, to: { kind: CornerCut['kind']; v: number } | null) {
  const rest = (s.corners ?? []).filter((c) => c.p !== p);
  if (to && to.v > 0) rest.push({ p, ...to });
  if (rest.length) s.corners = rest;
  else delete s.corners;
}

/** Makes a slanted corner a line of its own. */
export function bake(s: Sketch, p: number) {
  const c = fits(s).get(p);
  if (!c) return;
  const at = { ...spot(s, p) };
  const ends = c.sides.map((e) => {
    const u = leg(s, p, e);
    return [e, addPoint(s, at.x + u.x * c.cut.v * c.k, at.y + u.y * c.cut.v * c.k)] as const;
  });
  for (const [e, id] of ends) {
    if (e.a === p) e.a = id;
    else e.b = id;
  }
  addEnt(s, { kind: 'line', a: ends[0]![1], b: ends[1]![1] });
  setCorner(s, p, null);
}

/** Corners of the closed outline this one belongs to that point the same way (out of the part, or into it), itself included; alone when the outline is open. */
export function likeCorners(s: Sketch, p: number): { all: number[]; outer: boolean } {
  const order: number[] = [];
  let at = p;
  let via = 0;
  for (let i = 0; i <= s.ents.length; i++) {
    order.push(at);
    const next = s.ents.filter((e): e is Extract<Ent, { kind: 'line' | 'arc' }> => (e.kind === 'line' || e.kind === 'arc') && !isHelp(e) && e.id !== via && (e.a === at || e.b === at));
    // Open, or more than one outline meets here.
    if (next.length !== (via ? 1 : 2)) return { all: [p], outer: true };
    const e = next[0]!;
    via = e.id;
    at = e.a === at ? e.b : e.a;
    if (at === p) break;
  }
  if (at !== p) return { all: [p], outer: true };
  const n = order.length;
  const q = order.map((id) => spot(s, id));
  const turn = (i: number) => {
    const [a, b, c] = [q[(i + n - 1) % n]!, q[i]!, q[(i + 1) % n]!];
    return (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
  };
  const area = q.reduce((sum, a, i) => sum + a.x * q[(i + 1) % n]!.y - q[(i + 1) % n]!.x * a.y, 0);
  const out = (i: number) => turn(i) * area > 0;
  return { all: order.filter((id, i) => sidesAt(s, id) && out(i) === out(0)), outer: out(0) };
}

/** Forgets corners where two lines no longer meet. */
export function tidyCorners(s: Sketch) {
  if (!s.corners) return;
  s.corners = s.corners.filter((c) => sidesAt(s, c.p));
  if (!s.corners.length) delete s.corners;
}
