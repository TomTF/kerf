/**
 * The free sketch: points, lines, arcs and circles, and the conditions between them
 * (horizontal, length, equal, tangent …). Lines and arcs that meet share their point, so a
 * corner stays closed when the solver moves things.
 */
import type { SketchSeg } from '../cam/types';
import { contourSegs, segDistance, segLength, segReach, type Contour } from './contour';

export interface Pt {
  id: number;
  x: number;
  y: number;
}

export type Ent =
  /** `help`: a helper line ("Nur Löcher"): it carries sizes, it is never cut. */
  | { id: number; kind: 'line'; a: number; b: number; help?: true }
  /** Counter-clockwise from `a` to `b` around the centre `c`. */
  | { id: number; kind: 'arc'; c: number; a: number; b: number }
  /** `mark`: too small to be cut well; its middle is only marked, it is drilled. */
  | { id: number; kind: 'circle'; c: number; r: number; mark?: true }
  /** A free contour (contour.ts): closed, held by its corners alone; it takes no sizes or conditions. */
  | ({ id: number; kind: 'path'; /** Taken from a photo, its size not checked yet. */ from?: 'photo' } & Contour);

/** What sizes and conditions can be put on. */
export type Sized = Exclude<Ent, { kind: 'path' }>;
export type Path = Extract<Ent, { kind: 'path' }>;

/**
 * Where the operator moved a size to (Design-Konzept 22a); what is absent is placed by itself.
 * Kept in pixels where it lies beside the part, so lines stay apart at any zoom.
 */
export interface Lay {
  /** Level and upright sizes: the side of the part it stands on, 1 above or right, -1 below or left. */
  side?: 1 | -1;
  /** Pixels out from the part there; of a slanted size off its own line, of a diameter the length of its arrow, of an angle its radius. */
  out?: number;
  /** Over the part instead: mm across from the first end. */
  mm?: number;
  /** Where the number stands along the line, 0 … 1 between its ends. */
  t?: number;
  /** A diameter: which way its arrow points (degrees). */
  turn?: number;
}

/** Which way a distance is measured: level, upright or straight. */
export type Dir = 'x' | 'y' | 'd';

/** `from`: a size taken from a photo and not checked yet; typed or confirmed it goes. */
export type Con = { from?: 'photo'; lay?: Lay } & (
  | { id: number; kind: 'horizontal' | 'vertical'; e: number }
  /** Line length, or radius of an arc or circle (mm). */
  | { id: number; kind: 'length' | 'radius'; e: number; value: number }
  | { id: number; kind: 'equal' | 'parallel' | 'perpendicular'; e: number; f: number }
  /** Line touching a circle, or two circles touching (from inside when `inside`). */
  | { id: number; kind: 'tangent'; e: number; f: number; inside?: boolean }
  /**
   * Degrees. A line against the horizontal (0 … 90, `side` -1 when it rises to the left),
   * or the opening of an arc (0 … 360).
   */
  | { id: number; kind: 'angle'; e: number; value: number; side: 1 | -1 }
  /** Degrees between two lines (0 … 180), at their corner when they meet; `side`: which way round. */
  | { id: number; kind: 'between'; e: number; f: number; value: number; side: 1 | -1; /** Shown and typed as the angle outside, 180° less this one. */ outer?: true }
  /** mm, as `gap` measures it; `side`: which side of the line the other element stays on. */
  | { id: number; kind: 'distance'; e: number; f: number; value: number; side: 1 | -1 }
  /**
   * mm between two ends, each an element or a corner (the id of its point), as `spanValue` measures
   * it; `rim`: to the rim of a hole instead of its middle.
   */
  | { id: number; kind: 'span'; e: number; f: number; dir: Dir; value: number; side: 1 | -1; rim?: true }
);

export type ConKind = Con['kind'];

/** Which way a row runs: along X, along Y, or along a line of the sketch (its id). */
export type RowDir = 'x' | 'y' | number;

/**
 * A pattern (Design-Konzept 6a): copies of its template, the entities `of` (a round, a closed
 * outline, or several with "Mehrere wählen"). The solver sees only the template; the copies are
 * made from it afterwards (pattern.ts) and carry no sizes or conditions of their own. Copies are
 * numbered from 1 (0 is the template); `skip` holds those left out.
 */
export type Pattern = { id: number; of: number[]; skip: number[]; /** Its sizes taken from a photo, not checked yet. */ from?: PatternSize[]; /** Sizes moved by hand; `n`: the number on its template. */ lay?: Partial<Record<PatternSize | 'n', Lay>> } & (
  | {
      kind: 'row';
      dir: RowDir;
      /** Which way along `dir` the copies go. */
      sign: 1 | -1;
      n: number;
      /** `step`: `step` apart, centre to centre; `edges`: the last one `edge` from the outline, spread evenly. */
      spread: 'step' | 'edges';
      step: number;
      edge: number;
    }
  | {
      kind: 'grid';
      nx: number;
      ny: number;
      dx: number;
      dy: number;
      /** Which way the columns and rows go from the template. */
      sx: 1 | -1;
      sy: 1 | -1;
      /** Every second row moved by half a step (perforated sheet). */
      stagger: boolean;
    }
  | {
      kind: 'circle';
      /** Centre: a point of the sketch (the pattern follows it) or a fixed spot. */
      about: number | { x: number; y: number };
      n: number;
      /** The whole circle, or `span` degrees from the first copy to the last. Copies go clockwise. */
      whole: boolean;
      span: number;
    }
  | {
      /** One copy on the other side of an axis; it may close an open template to a shape. */
      kind: 'mirror';
      /** Upright or level through the middle of the outline around the template (without one: through `at`), or a line of the sketch. */
      axis: 'v' | 'h' | number;
      at: { x: number; y: number };
    }
);

export type PatternKind = Pattern['kind'];

/**
 * A corner between two lines that is cut round or slanted (Design-Konzept 20b). The lines still
 * meet in it: sizes and conditions reach to the corner, corners.ts takes it off when drawn and cut.
 */
export interface CornerCut {
  /** The point the two lines share. */
  p: number;
  kind: 'round' | 'cut';
  /** Radius, or what is taken off each side (mm). */
  v: number;
}
/** A size of a pattern: the step of a row or a grid, the diameter of a bolt circle. */
export type PatternSize = 'step' | 'dx' | 'dy' | 'd';

/** Omit that keeps the variants of a union apart. */
export type New<T> = T extends unknown ? Omit<T, 'id'> : never;

export interface Sketch {
  pts: Pt[];
  ents: Ent[];
  cons: Con[];
  /** Sizes that follow from the others, shown in brackets: they hold nothing, their `value` is not used. */
  follow?: Con[];
  /** Patterns; sketches saved before they existed have none until `repair`. */
  pats: Pattern[];
  /** Corners that are not sharp; absent: all are. */
  corners?: CornerCut[];
  /** Next free id (points, entities, conditions and patterns share it). */
  next: number;
  /**
   * "Schneidet: Nur Löcher" (Design-Konzept 6b): every closed shape is a hole in a part that is
   * already on the table, nothing is cut around them. Absent: a part with its outline.
   */
  holes?: true;
  /** The reference point ("Ecke links vorne") chosen by hand: a point of the sketch. Absent: the corner of the helper lines. */
  ref?: number;
  /** Drawn roughly by hand, no size typed so far: the first one makes everything larger or smaller with it. */
  rough?: true;
  /** "Scheiben sind richtig": separate shapes are meant as discs, the question is not asked again. */
  discs?: true;
}

/** Corners of free contours: they stay where they are put, no condition moves them. */
export const contourPoints = (s: Sketch): Set<number> => new Set(s.ents.flatMap((e) => (e.kind === 'path' ? e.v : [])));

/** A helper line: drawn dashed, carries sizes, never cut. */
export const isHelp = (e: Ent): boolean => e.kind === 'line' && e.help === true;

export const emptySketch = (): Sketch => ({ pts: [], ents: [], cons: [], pats: [], next: 1 });

export function point(s: Sketch, id: number): Pt {
  const p = s.pts.find((q) => q.id === id);
  if (!p) throw new Error(`Punkt ${id} fehlt`);
  return p;
}

export function entity(s: Sketch, id: number): Ent | undefined {
  return s.ents.find((e) => e.id === id);
}

export function addPoint(s: Sketch, x: number, y: number): number {
  const id = s.next++;
  s.pts.push({ id, x, y });
  return id;
}

export function addEnt(s: Sketch, e: New<Ent>): number {
  const id = s.next++;
  s.ents.push({ ...e, id } as Ent);
  return id;
}

export function addCon(s: Sketch, c: New<Con>): number {
  const id = s.next++;
  s.cons.push({ ...c, id } as Con);
  return id;
}

/** The size that holds a line's length or a round's radius: its own, or that of an element held equal to it. */
export function carrier(s: Sketch, e: number, kind: 'length' | 'radius'): Extract<Con, { kind: 'length' | 'radius' }> | undefined {
  for (const id of alike(s, e)) {
    const c = s.cons.find((x) => x.kind === kind && x.e === id);
    if (c?.kind === kind) return c;
  }
  return undefined;
}

/** The element and all held equal to it. */
export function alike(s: Sketch, e: number): number[] {
  const out = [e];
  for (const id of out)
    for (const c of s.cons) {
      if (c.kind !== 'equal') continue;
      const other = c.e === id ? c.f : c.f === id ? c.e : null;
      if (other !== null && !out.includes(other)) out.push(other);
    }
  return out;
}

/** Whether what the condition stands on is there: its elements, and of a `span` its corners. */
const standing = (ents: Set<number>, pts: Set<number>) => (c: Con) =>
  c.kind === 'span' ? c.e !== c.f && [c.e, c.f].every((id) => ents.has(id) || pts.has(id)) : ents.has(c.e) && (!('f' in c) || ents.has(c.f));

/** Drops the sizes in brackets that stand on nothing any more. */
function tidyFollow(s: Sketch, ok: (c: Con) => boolean) {
  if (!s.follow) return;
  s.follow = s.follow.filter(ok);
  if (!s.follow.length) delete s.follow;
}

const sane = (l: unknown): l is Lay => !!l && typeof l === 'object' && Object.values(l).every((v) => typeof v === 'number' && Number.isFinite(v));

/** Drops what refers to missing points or entities (a sketch read from storage). */
export function repair(s: Sketch): Sketch {
  const pts = new Set(s.pts.map((p) => p.id));
  s.ents = s.ents.filter((e) => (e.kind !== 'path' || validContour(e)) && pointsOf(e).every((id) => pts.has(id)) && (e.kind !== 'circle' || (Number.isFinite(e.r) && e.r > 0)));
  for (const e of s.ents) if (e.kind === 'line' && e.help !== undefined && e.help !== true) delete e.help;
  for (const e of s.ents) if (e.kind === 'circle' && e.mark !== undefined && e.mark !== true) delete e.mark;
  const corners = Array.isArray(s.corners) ? s.corners.filter((c) => !!c && pts.has(c.p) && (c.kind === 'round' || c.kind === 'cut') && Number.isFinite(c.v) && c.v > 0) : [];
  if (corners.length) s.corners = corners;
  else delete s.corners;
  for (const e of s.ents) if (e.kind === 'path' && e.from !== undefined && e.from !== 'photo') delete e.from;
  if (s.holes !== undefined && s.holes !== true) delete s.holes;
  if (s.discs !== undefined && s.discs !== true) delete s.discs;
  if (s.rough !== undefined && s.rough !== true) delete s.rough;
  if (s.ref !== undefined && !(typeof s.ref === 'number' && pts.has(s.ref))) delete s.ref;
  const ents = new Set(s.ents.map((e) => e.id));
  const sized = new Set(s.ents.filter((e) => e.kind !== 'path').map((e) => e.id));
  const known = (c: Con) => standing(sized, pts)(c) && (c.kind !== 'span' || (['x', 'y', 'd'].includes(c.dir) && Number.isFinite(c.value) && (c.side === 1 || c.side === -1)));
  s.cons = s.cons.filter(known);
  if (!Array.isArray(s.follow)) delete s.follow;
  tidyFollow(s, (c) => !!c && 'value' in c && known(c));
  for (const c of [...s.cons, ...(s.follow ?? [])]) if (c.lay !== undefined && !sane(c.lay)) delete c.lay;
  for (const c of s.cons) if (c.from !== undefined && (c.from !== 'photo' || !('value' in c))) delete c.from;
  const pats = Array.isArray(s.pats) ? (s.pats as unknown[]) : [];
  s.pats = [];
  for (const p of pats) {
    const ok = validPattern(p, pts, ents);
    // Within what the patterns before it left: fewer places, or none when no room is left.
    const room = ok ? roomFor(s, ok) : 0;
    if (!ok || room < 2) continue;
    if (ok.kind === 'grid') {
      ok.ny = Math.min(ok.ny, Math.floor(room / ok.nx));
      if (ok.ny < 1) [ok.nx, ok.ny] = [room, 1];
    } else if (ok.kind !== 'mirror') ok.n = Math.min(ok.n, room);
    s.pats.push(ok);
  }
  return s;
}

/** A stored contour as it can be drawn: three corners or more, a radius and a side for each. */
export function validContour(e: { v?: unknown; r?: unknown; b?: unknown }): boolean {
  const list = (x: unknown): x is number[] => Array.isArray(x) && x.every((k) => typeof k === 'number' && Number.isFinite(k));
  const rounds = Array.isArray(e.r) && e.r.every((r) => r === 'soft' || (typeof r === 'number' && Number.isFinite(r) && r >= 0)) ? e.r.length : -1;
  return list(e.v) && list(e.b) && e.v.length >= 3 && new Set(e.v).size === e.v.length && rounds === e.v.length && e.b.length === e.v.length;
}

/** Most places one pattern may have. */
export const MAX_COPIES = 2000;
/**
 * Most elements all patterns may make together (places × elements of the template): more makes
 * the checks and the cut paths too slow for the touch screen.
 */
export const MAX_ELEMENTS = 4000;

/** Places of a pattern, the template's own included. */
export function total(p: Pattern): number {
  return p.kind === 'grid' ? p.nx * p.ny : p.kind === 'mirror' ? 2 : p.n;
}

/** Elements a pattern makes: its places times its template's elements. */
const load = (p: Pattern) => total(p) * p.of.length;

/** Most places pattern `p` may have beside the other patterns of `s`. */
export function roomFor(s: Sketch, p: Pattern): number {
  const others = s.pats.reduce((a, q) => a + (q.id === p.id ? 0 : load(q)), 0);
  return Math.max(0, Math.min(MAX_COPIES, Math.floor((MAX_ELEMENTS - others) / p.of.length)));
}

/** The first pattern of `s` over the caps, or null. */
export const overCap = (s: Sketch): Pattern | null => s.pats.find((p) => total(p) > roomFor(s, p)) ?? null;

const count = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 1 && x <= MAX_COPIES;
const size = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x >= 0;
const sign = (x: unknown): x is 1 | -1 => x === 1 || x === -1;

/** A stored pattern as it can be used, or null: its template must exist, its numbers make sense. */
function validPattern(x: unknown, pts: Set<number>, ents: Set<number>): Pattern | null {
  if (!x || typeof x !== 'object') return null;
  const p = x as Record<string, unknown>;
  if (!Number.isInteger(p.id) || !Array.isArray(p.of)) return null;
  const of = (p.of as unknown[]).filter((id): id is number => typeof id === 'number' && ents.has(id));
  if (!of.length) return null;
  const skip = Array.isArray(p.skip) ? (p.skip as unknown[]).filter((k): k is number => Number.isInteger(k) && (k as number) > 0) : [];
  const from = Array.isArray(p.from) ? (p.from as unknown[]).filter((k): k is PatternSize => ['step', 'dx', 'dy', 'd'].includes(k as string)) : [];
  const lay = p.lay && typeof p.lay === 'object' ? Object.fromEntries(Object.entries(p.lay).filter(([, l]) => sane(l))) : {};
  const base = { id: p.id as number, of, skip, ...(from.length ? { from } : {}), ...(Object.keys(lay).length ? { lay } : {}) };
  if (p.kind === 'row' && count(p.n) && size(p.step) && size(p.edge) && sign(p.sign) && (p.spread === 'step' || p.spread === 'edges')) {
    const dir: RowDir = p.dir === 'x' || p.dir === 'y' ? p.dir : typeof p.dir === 'number' && ents.has(p.dir) ? p.dir : 'x';
    return { ...base, kind: 'row', dir, sign: p.sign, n: p.n, spread: p.spread, step: p.step, edge: p.edge };
  }
  if (p.kind === 'grid' && count(p.nx) && count(p.ny) && size(p.dx) && size(p.dy) && sign(p.sx) && sign(p.sy)) {
    return { ...base, kind: 'grid', nx: p.nx, ny: p.ny, dx: p.dx, dy: p.dy, sx: p.sx, sy: p.sy, stagger: p.stagger === true };
  }
  if (p.kind === 'mirror') {
    const a = p.at as { x?: unknown; y?: unknown } | undefined;
    if (!(p.axis === 'v' || p.axis === 'h' || (typeof p.axis === 'number' && ents.has(p.axis))) || !Number.isFinite(a?.x) || !Number.isFinite(a?.y)) return null;
    return { ...base, skip: [], kind: 'mirror', axis: p.axis, at: { x: a!.x as number, y: a!.y as number } };
  }
  if (p.kind === 'circle' && count(p.n) && size(p.span)) {
    const a = p.about as unknown;
    const spot = a && typeof a === 'object' && Number.isFinite((a as { x: unknown }).x) && Number.isFinite((a as { y: unknown }).y);
    if (!(typeof a === 'number' && pts.has(a)) && !spot) return null;
    return { ...base, kind: 'circle', about: a as number | { x: number; y: number }, n: p.n, whole: p.whole !== false, span: p.span };
  }
  return null;
}

/** Replaces point `from` by `to` everywhere and drops lines that shrink to nothing. */
export function mergePoints(s: Sketch, from: number, to: number) {
  const swap = (id: number) => (id === from ? to : id);
  for (const e of s.ents) {
    if (e.kind === 'line') {
      e.a = swap(e.a);
      e.b = swap(e.b);
    } else if (e.kind === 'arc') {
      e.c = swap(e.c);
      e.a = swap(e.a);
      e.b = swap(e.b);
    } else if (e.kind === 'circle') e.c = swap(e.c);
    else {
      const at = e.v.indexOf(from);
      // Onto a corner of its own: that one stays, the merged one goes.
      if (at >= 0 && e.v.includes(to)) dropCorner(e, at);
      else e.v = e.v.map(swap);
    }
  }
  for (const p of s.pats) if (p.kind === 'circle' && typeof p.about === 'number') p.about = swap(p.about);
  if (s.ref !== undefined) s.ref = swap(s.ref);
  for (const c of [...s.cons, ...(s.follow ?? [])]) if (c.kind === 'span') [c.e, c.f] = [swap(c.e), swap(c.f)];
  s.cons = s.cons.filter((c) => c.kind !== 'span' || c.e !== c.f);
  tidyFollow(s, (c) => c.kind !== 'span' || c.e !== c.f);
  // Joined to another corner: what was taken off this one goes.
  if (s.corners) s.corners = s.corners.filter((c) => c.p !== from);
  for (const e of s.ents.filter((x) => (x.kind === 'path' ? x.v.length < 3 : x.kind !== 'circle' && x.a === x.b))) removeEnt(s, e.id);
  s.pts = s.pts.filter((p) => p.id !== from);
}

/** Takes a corner out of a contour: its two sides become one straight one. */
export function dropCorner(e: Path, i: number) {
  const o = (i + e.v.length - 1) % e.v.length;
  e.b[o] = 0;
  for (const list of [e.v, e.r, e.b]) list.splice(i, 1);
}

/**
 * Removes an entity, the conditions on it and the points nothing else uses. A pattern whose
 * template loses it goes (its copies would be open shapes), a mirrored half only loses its
 * counterpart; without its axis a mirror goes. A row along it runs along X; a circle around one of
 * its points keeps the spot.
 */
export function removeEnt(s: Sketch, id: number) {
  s.ents = s.ents.filter((e) => e.id !== id);
  s.cons = s.cons.filter((c) => c.e !== id && !('f' in c && c.f === id));
  tidyFollow(s, (c) => c.e !== id && !('f' in c && c.f === id));
  for (const p of s.pats) if (p.kind === 'mirror' && p.of.length > 1) p.of = p.of.filter((e) => e !== id);
  s.pats = s.pats.filter((p) => !p.of.includes(id) && !(p.kind === 'mirror' && p.axis === id));
  for (const p of s.pats) if (p.kind === 'row' && p.dir === id) p.dir = 'x';
  dropUnused(s);
}

/** Drops the points nothing uses any more, and what hung on them: a circle around one keeps the spot. */
export function dropUnused(s: Sketch) {
  const used = new Set(s.ents.flatMap(pointsOf));
  for (const p of s.pats) {
    if (p.kind === 'circle' && typeof p.about === 'number' && !used.has(p.about)) {
      const c = s.pts.find((q) => q.id === p.about);
      p.about = { x: c?.x ?? 0, y: c?.y ?? 0 };
    }
  }
  s.pts = s.pts.filter((p) => used.has(p.id));
  const there = standing(new Set(s.ents.map((e) => e.id)), used);
  s.cons = s.cons.filter((c) => c.kind !== 'span' || there(c));
  tidyFollow(s, there);
  if (s.corners) s.corners = s.corners.filter((c) => used.has(c.p));
  if (s.ref !== undefined && !used.has(s.ref)) delete s.ref;
}

export function pointsOf(e: Ent): number[] {
  if (e.kind === 'path') return e.v;
  return e.kind === 'line' ? [e.a, e.b] : e.kind === 'arc' ? [e.c, e.a, e.b] : [e.c];
}

/** The lines and arcs of a contour as drawn. */
export function pathSegs(s: Sketch, e: Path): SketchSeg[] {
  const own = new Set(e.v);
  const at = new Map(s.pts.filter((p) => own.has(p.id)).map((p) => [p.id, p]));
  return contourSegs((id) => at.get(id)!, e);
}

export function radius(s: Sketch, e: Ent): number {
  if (e.kind === 'circle') return e.r;
  if (e.kind === 'arc') {
    const c = point(s, e.c);
    const a = point(s, e.a);
    return Math.hypot(a.x - c.x, a.y - c.y);
  }
  return 0;
}

/** Sweep of an arc, counter-clockwise, 0 … 2π. */
export function sweep(s: Sketch, e: Extract<Ent, { kind: 'arc' }>): number {
  return sweepOf(point(s, e.c), point(s, e.a), point(s, e.b));
}

/** Counter-clockwise sweep from a to b around c, in (0, 2π]. */
function sweepOf(c: Pt, a: Pt, b: Pt): number {
  let d = Math.atan2(b.y - c.y, b.x - c.x) - Math.atan2(a.y - c.y, a.x - c.x);
  while (d <= 1e-9) d += 2 * Math.PI;
  while (d > 2 * Math.PI) d -= 2 * Math.PI;
  return d;
}

type Line = Extract<Ent, { kind: 'line' }>;
export const DEG = Math.PI / 180;

/** Signed angle turning from (ux, uy) to (vx, vy), −π … π. */
export function turn(ux: number, uy: number, vx: number, vy: number): number {
  return Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
}

/** Point ids of two lines' legs (from, to, from, to): out of the shared point when they meet, else as drawn. */
export function legs(e: Line, f: Line): [number, number, number, number] {
  const shared = [e.a, e.b].find((p) => p === f.a || p === f.b);
  if (shared === undefined) return [e.a, e.b, f.a, f.b];
  return [shared, shared === e.a ? e.b : e.a, shared, shared === f.a ? f.b : f.a];
}

export type GapKind = 'centres' | 'centre-line' | 'lines';

/**
 * Signed distance between two elements: between the centres of two rounds, from a round's
 * centre to a line, or from the middle of line `f` to line `e` (for parallel lines, the distance
 * between them). For a line it is positive on the left of its direction. Shared by the solver
 * and the panel, so both measure the same.
 */
export function gapValue(P: (id: number) => { x: number; y: number }, e: Sized, f: Sized): { kind: GapKind; d: number } {
  if (e.kind !== 'line' && f.kind !== 'line') {
    const m = P(e.c);
    const q = P(f.c);
    return { kind: 'centres', d: Math.hypot(m.x - q.x, m.y - q.y) };
  }
  const line = e.kind === 'line' ? e : (f as Line);
  const other = line === e ? f : e;
  const a = P(line.a);
  const b = P(line.b);
  const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  let q: { x: number; y: number };
  if (other.kind === 'line') {
    const p = P(other.a);
    const r = P(other.b);
    q = { x: (p.x + r.x) / 2, y: (p.y + r.y) / 2 };
  } else q = P(other.c);
  return { kind: other.kind === 'line' ? 'lines' : 'centre-line', d: ((b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x)) / l };
}

/** One end of a `span`: a line, or a spot with the radius around it (0 for a corner). */
export type End = { line: [XY, XY] } | { at: XY; r: number };
type XY = { x: number; y: number };

export function endOf(s: Sketch, id: number): End | null {
  const p = s.pts.find((q) => q.id === id);
  if (p) return { at: p, r: 0 };
  const e = entity(s, id);
  if (!e || e.kind === 'path') return null;
  return e.kind === 'line' ? { line: [point(s, e.a), point(s, e.b)] } : { at: point(s, e.c), r: radius(s, e) };
}

/**
 * Signed distance from end `e` to end `f`: along X or Y, straight, or square onto a line (positive
 * on the left of its direction). `off`: what `rim` takes away from it.
 */
export function spanValue(e: End, f: End, dir: Dir): { d: number; off: number } {
  if ('line' in e || 'line' in f) {
    const [line, other] = 'line' in e ? [e, f] : [f as { line: [XY, XY] }, e];
    if ('line' in other) return { d: 0, off: 0 };
    const [a, b] = line.line;
    const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { d: ((b.x - a.x) * (other.at.y - a.y) - (b.y - a.y) * (other.at.x - a.x)) / l, off: other.r };
  }
  const [dx, dy] = [f.at.x - e.at.x, f.at.y - e.at.y];
  return { d: dir === 'x' ? dx : dir === 'y' ? dy : Math.hypot(dx, dy), off: e.r + f.r };
}

/** A span with the value and side it has now. */
export function spanNow<T extends { e: number; f: number; dir: Dir; rim?: true }>(s: Sketch, c: T): T & { value: number; side: 1 | -1 } {
  const [e, f] = [endOf(s, c.e), endOf(s, c.f)];
  const g = e && f ? spanValue(e, f, c.dir) : { d: 0, off: 0 };
  return { ...c, value: Math.abs(g.d) - (c.rim ? g.off : 0), side: g.d < 0 ? -1 : 1 };
}

/**
 * The distance the panel offers between two elements, or null: two lines only when they are
 * parallel and do not meet.
 */
export function gap(s: Sketch, e: Ent, f: Ent): { kind: GapKind; value: number; side: 1 | -1 } | null {
  if (e.id === f.id || e.kind === 'path' || f.kind === 'path') return null;
  if (e.kind === 'line' && f.kind === 'line') {
    if ([e.a, e.b].some((p) => p === f.a || p === f.b)) return null;
    const [p, q, r, t] = [e.a, e.b, f.a, f.b].map((id) => point(s, id)) as [Pt, Pt, Pt, Pt];
    const cross = (q.x - p.x) * (t.y - r.y) - (q.y - p.y) * (t.x - r.x);
    if (Math.abs(cross) > 1e-6 * Math.hypot(q.x - p.x, q.y - p.y) * Math.hypot(t.x - r.x, t.y - r.y)) return null;
  }
  const g = gapValue((id) => point(s, id), e, f);
  return { kind: g.kind, value: Math.abs(g.d), side: g.d < 0 ? -1 : 1 };
}

/** Where a distance is drawn: from the middle of `f` (or a centre) square onto the line, or centre to centre. */
export function gapEnds(s: Sketch, e: Sized, f: Sized): { from: { x: number; y: number }; to: { x: number; y: number }; foot?: { a: Pt; b: Pt } } {
  if (e.kind !== 'line' && f.kind !== 'line') return { from: point(s, e.c), to: point(s, f.c) };
  const line = e.kind === 'line' ? e : (f as Line);
  const other = line === e ? f : e;
  const from = other.kind === 'line' ? middle(s, other) : point(s, other.c);
  const a = point(s, line.a);
  const b = point(s, line.b);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = ((from.x - a.x) * dx + (from.y - a.y) * dy) / (dx * dx + dy * dy || 1);
  return { from, to: { x: a.x + dx * t, y: a.y + dy * t }, foot: { a, b } };
}

/** A line's angle against the horizontal, 0 … 90°, and which way it rises (1: to the right). */
export function slope(s: Sketch, e: Line): { value: number; side: 1 | -1 } {
  const a = point(s, e.a);
  const b = point(s, e.b);
  const l = (((Math.atan2(b.y - a.y, b.x - a.x) % Math.PI) + Math.PI) % Math.PI) / DEG;
  return l <= 90 + 1e-9 ? { value: l, side: 1 } : { value: 180 - l, side: -1 };
}

/** Angle between two lines, 0 … 180°, at their corner when they meet. */
export function between(s: Sketch, e: Line, f: Line): { value: number; side: 1 | -1 } {
  const [p, q, r, t] = legs(e, f).map((id) => point(s, id)) as [Pt, Pt, Pt, Pt];
  const th = turn(q.x - p.x, q.y - p.y, t.x - r.x, t.y - r.y);
  return { value: Math.abs(th) / DEG, side: th < 0 ? -1 : 1 };
}

export function length(s: Sketch, e: Ent): number {
  if (e.kind === 'line') {
    const a = point(s, e.a);
    const b = point(s, e.b);
    return Math.hypot(b.x - a.x, b.y - a.y);
  }
  if (e.kind === 'arc') return radius(s, e) * sweep(s, e);
  if (e.kind === 'path') return pathSegs(s, e).reduce((a, x) => a + segLength(x), 0);
  return 2 * Math.PI * e.r;
}

/** Point in the middle of the entity (for labels). */
export function middle(s: Sketch, e: Ent): { x: number; y: number } {
  if (e.kind === 'line') {
    const a = point(s, e.a);
    const b = point(s, e.b);
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }
  if (e.kind === 'path') {
    const b = bounds({ ...s, ents: [e] })!;
    return { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
  }
  const c = point(s, e.c);
  if (e.kind === 'circle') return { x: c.x + e.r * Math.SQRT1_2, y: c.y + e.r * Math.SQRT1_2 };
  const a = point(s, e.a);
  const t = Math.atan2(a.y - c.y, a.x - c.x) + sweep(s, e) / 2;
  const r = radius(s, e);
  return { x: c.x + r * Math.cos(t), y: c.y + r * Math.sin(t) };
}

/** Distance from (x, y) to the entity's line (mm). */
export function distance(s: Sketch, e: Ent, x: number, y: number): number {
  if (e.kind === 'line') {
    const a = point(s, e.a);
    const b = point(s, e.b);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / l2)) : 0;
    return Math.hypot(x - a.x - dx * t, y - a.y - dy * t);
  }
  if (e.kind === 'path') return Math.min(...pathSegs(s, e).map((g) => segDistance(g, x, y)));
  const c = point(s, e.c);
  const r = radius(s, e);
  const d = Math.abs(Math.hypot(x - c.x, y - c.y) - r);
  if (e.kind === 'circle') return d;
  const a = point(s, e.a);
  let t = Math.atan2(y - c.y, x - c.x) - Math.atan2(a.y - c.y, a.x - c.x);
  while (t < 0) t += 2 * Math.PI;
  if (t <= sweep(s, e)) return d;
  const b = point(s, e.b);
  return Math.min(Math.hypot(x - a.x, y - a.y), Math.hypot(x - b.x, y - b.y));
}

/** Segments for the CAM core: lines, arcs as bulges, circles as two half arcs. */
export function toSegments(s: Sketch): SketchSeg[] {
  const out: SketchSeg[] = [];
  // One lookup table: thousands of copies would make a search per point quadratic.
  const P = new Map(s.pts.map((q) => [q.id, q]));
  const point = (_: Sketch, id: number): Pt => {
    const p = P.get(id);
    if (!p) throw new Error(`Punkt ${id} fehlt`);
    return p;
  };
  for (const e of s.ents) {
    if (e.kind === 'line') {
      const a = point(s, e.a);
      const b = point(s, e.b);
      // Taken off at both corners: nothing is left between them.
      if (Math.hypot(a.x - b.x, a.y - b.y) > 1e-9) out.push({ a: [a.x, a.y], z: [b.x, b.y], b: 0 });
    } else if (e.kind === 'arc') {
      const a = point(s, e.a);
      const b = point(s, e.b);
      out.push({ a: [a.x, a.y], z: [b.x, b.y], b: Math.tan(sweepOf(point(s, e.c), a, b) / 4) });
    } else if (e.kind === 'path') out.push(...contourSegs((id) => point(s, id), e));
    else {
      const c = point(s, e.c);
      out.push({ a: [c.x - e.r, c.y], z: [c.x + e.r, c.y], b: 1 });
      out.push({ a: [c.x + e.r, c.y], z: [c.x - e.r, c.y], b: 1 });
    }
  }
  return out;
}

/** Box around everything drawn, or null for an empty sketch. Of an arc only what is drawn counts, not its whole circle. */
export function bounds(s: Sketch): { minX: number; minY: number; maxX: number; maxY: number } | null {
  if (s.ents.length === 0) return null;
  let b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  const add = (x: number, y: number) => {
    b = { minX: Math.min(b.minX, x), minY: Math.min(b.minY, y), maxX: Math.max(b.maxX, x), maxY: Math.max(b.maxY, y) };
  };
  for (const e of s.ents) {
    if (e.kind === 'line') {
      for (const id of [e.a, e.b]) add(point(s, id).x, point(s, id).y);
    } else if (e.kind !== 'circle') {
      for (const g of toSegments({ ...s, ents: [e] })) for (const q of segReach(g)) add(q.x, q.y);
    } else {
      const c = point(s, e.c);
      const r = e.r;
      add(c.x - r, c.y - r);
      add(c.x + r, c.y + r);
    }
  }
  return b;
}

/** Which conditions fit the selected entities. */
export function possible(s: Sketch, sel: number[]): ConKind[] {
  const es = sel.map((id) => entity(s, id)).filter((e): e is Ent => !!e);
  const [e, f] = es;
  if (es.length === 1 && e?.kind === 'line') return ['horizontal', 'vertical'];
  if (es.length !== 2 || !e || !f || e.kind === 'path' || f.kind === 'path') return [];
  const lines = (e.kind === 'line' ? 1 : 0) + (f.kind === 'line' ? 1 : 0);
  if (lines === 2) return ['equal', 'parallel', 'perpendicular'];
  if (lines === 1) return ['tangent'];
  return ['equal', 'tangent'];
}
