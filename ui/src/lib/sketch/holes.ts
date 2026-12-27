/**
 * "Schneidet: Nur Löcher" (Design-Konzept 6b): holes for a part that already lies on the table.
 * Every closed shape is a hole, nothing is cut around them; helper lines carry sizes and are
 * never cut; the reference point ("Ecke links vorne") is where the laser crosshair goes at the
 * machine and becomes the work zero of the job.
 */
import { contourBox } from '../cam/layout';
import type { Contour, ImportedPart, Placement, Shape } from '../cam/types';
import { isHelp, point, type Ent, type Sketch } from './model';
import { loops, type Loop } from './pattern';

export type PartType = 'part' | 'holes';

export const partType = (s: Sketch): PartType => (s.holes ? 'holes' : 'part');

/**
 * In "Teil mit Umriss": two or more closed shapes and none around another would be cut as discs.
 * Often holes for a part on the table were meant; the sketch asks once ("Scheiben sind richtig"
 * keeps it quiet).
 */
export function looksLikeDiscs(s: Sketch, parts: readonly ImportedPart[]): boolean {
  return !s.holes && !s.discs && parts.length >= 2 && parts.every((p) => p.shape.holes.length === 0);
}

/**
 * In "Nur Löcher": closed shapes around another one (a part's outline drawn as well). Every
 * closed shape is cut as a hole, so such an outline would cut the part out. Each entry is the
 * elements of one such shape; `lines`: all of them are lines, so they can become helper lines.
 */
export function enclosing(s: Sketch): { ents: number[]; lines: boolean }[] {
  const closed = loops(s).filter((l) => l.closed);
  const inside = (a: Loop['box'], b: Loop['box']) => a.minX > b.minX && a.minY > b.minY && a.maxX < b.maxX && a.maxY < b.maxY;
  return closed
    .filter((o) => closed.some((i) => i !== o && inside(i.box, o.box)))
    .map((o) => ({ ents: o.ents.map((e) => e.id), lines: o.ents.every((e) => e.kind === 'line') }));
}

/** How the reference point was found: the corner of the helper lines, a point or a circle's centre chosen. */
export type RefHow = 'corner' | 'point' | 'centre';

export interface Ref {
  pt: number;
  x: number;
  y: number;
  how: RefHow;
}

type Line = Extract<Ent, { kind: 'line' }>;
/** The axis a half is mirrored about is no edge of the part. */
const helpLines = (s: Sketch): Line[] => {
  const axes = new Set(s.pats.flatMap((p) => (p.kind === 'mirror' ? [p.axis] : [])));
  return s.ents.filter((e): e is Line => e.kind === 'line' && isHelp(e) && !axes.has(e.id));
};

/**
 * Where two helper lines meet at a shared point and are not parallel: the corner of the part.
 * Of several, the one furthest to the front left (smallest x + y).
 */
export function helperCorner(s: Sketch): number | null {
  const lines = helpLines(s);
  let best: { id: number; key: number } | null = null;
  for (const [i, e] of lines.entries()) {
    for (const f of lines.slice(i + 1)) {
      const shared = [e.a, e.b].find((p) => p === f.a || p === f.b);
      if (shared === undefined) continue;
      const [p, q] = [point(s, e.a), point(s, e.b)];
      const [r, t] = [point(s, f.a), point(s, f.b)];
      const cross = (q.x - p.x) * (t.y - r.y) - (q.y - p.y) * (t.x - r.x);
      if (Math.abs(cross) < 1e-9 * Math.hypot(q.x - p.x, q.y - p.y) * Math.hypot(t.x - r.x, t.y - r.y)) continue;
      const c = point(s, shared);
      if (!best || c.x + c.y < best.key) best = { id: shared, key: c.x + c.y };
    }
  }
  return best?.id ?? null;
}

/** The reference point: the one chosen, else the corner of the helper lines; null when there is none. */
export function reference(s: Sketch): Ref | null {
  const chosen = s.ref !== undefined ? s.pts.find((p) => p.id === s.ref) : undefined;
  if (chosen) {
    const centre = s.ents.some((e) => (e.kind === 'circle' || e.kind === 'arc') && e.c === chosen.id);
    return { pt: chosen.id, x: chosen.x, y: chosen.y, how: centre ? 'centre' : 'point' };
  }
  const c = helperCorner(s);
  if (c === null) return null;
  const p = point(s, c);
  return { pt: c, x: p.x, y: p.y, how: 'corner' };
}

/** The point a tap on `e` makes the reference: a round's centre, a line's end or a contour's corner furthest to the front left. */
export function refOf(s: Sketch, e: Ent): number {
  if (e.kind === 'path') return e.v.map((id) => point(s, id)).reduce((a, b) => (b.x + b.y < a.x + a.y ? b : a)).id;
  if (e.kind !== 'line') return e.c;
  const a = point(s, e.a);
  const b = point(s, e.b);
  return b.x + b.y < a.x + a.y ? e.b : e.a;
}

/** Which edge of the part a helper line from the reference marks: along X the front, along Y the left. */
export type Edge = 'front' | 'left';

export function edgeOf(s: Sketch, e: Ent, ref: Ref | null): Edge | null {
  if (!ref || e.kind !== 'line' || !isHelp(e) || (e.a !== ref.pt && e.b !== ref.pt)) return null;
  const o = point(s, e.a === ref.pt ? e.b : e.a);
  return edgeTo(o.x - ref.x, o.y - ref.y);
}

/** The edge a line from the reference to (dx, dy) runs along: right is the front, up the left. */
function edgeTo(dx: number, dy: number): Edge | null {
  if (dx > 0 && Math.abs(dy) < dx * 0.2) return 'front';
  if (dy > 0 && Math.abs(dx) < dy * 0.2) return 'left';
  return null;
}

/** The edge a helper line of a pattern marks (one end at the reference, the zero); null for another line. */
export function edgeOfLine([x1, y1, x2, y2]: readonly [number, number, number, number]): Edge | null {
  const at = (x: number, y: number) => Math.hypot(x, y) < 1e-6;
  if (at(x1, y1)) return edgeTo(x2, y2);
  if (at(x2, y2)) return edgeTo(x1, y1);
  return null;
}

/** A hole pattern made from a sketch, everything relative to its reference point (the work zero). */
export interface HolePattern {
  name: string;
  /** The holes; the outline is the box around the drawing, it stands for the extent and is not cut. */
  shape: Shape;
  /** Helper lines `[x1, y1, x2, y2]`, for the picture. */
  help: [number, number, number, number][];
  /** How the reference was found, for the words beside the picture. */
  how: RefHow;
  /** What it was drawn from, to change it again; absent when nobody knows. */
  sketch?: Sketch;
}

const moved = (c: Contour, dx: number, dy: number): Contour => ({ verts: c.verts.map((v) => ({ x: v.x + dx, y: v.y + dy, b: v.b })) });

/**
 * The hole pattern of a sketch from the CAM core's parts (`cam.sketch`): every contour, outline or
 * hole, becomes a hole, moved so the reference point is (0, 0). Null without a reference or holes.
 */
export function holePattern(name: string, s: Sketch, parts: readonly ImportedPart[], ref: Ref | null = reference(s)): HolePattern | null {
  if (!ref) return null;
  const holes = parts.flatMap((p) => [p.shape.outer, ...p.shape.holes].map((c) => moved(c, p.x - ref.x, p.y - ref.y)));
  if (!holes.length) return null;
  const help = helpers(s, ref);
  const box = { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  for (const b of holes.map(contourBox)) {
    box.minX = Math.min(box.minX, b.minX);
    box.minY = Math.min(box.minY, b.minY);
    box.maxX = Math.max(box.maxX, b.maxX);
    box.maxY = Math.max(box.maxY, b.maxY);
  }
  for (const [x1, y1, x2, y2] of help) {
    box.minX = Math.min(box.minX, x1, x2);
    box.minY = Math.min(box.minY, y1, y2);
    box.maxX = Math.max(box.maxX, x1, x2);
    box.maxY = Math.max(box.maxY, y1, y2);
  }
  const outer: Contour = {
    verts: [
      { x: box.minX, y: box.minY, b: 0 },
      { x: box.maxX, y: box.minY, b: 0 },
      { x: box.maxX, y: box.maxY, b: 0 },
      { x: box.minX, y: box.maxY, b: 0 },
    ],
  };
  return { name, shape: { outer, holes }, help, how: ref.how };
}

/** The helper lines of `s` from its reference point. */
function helpers(s: Sketch, ref: Ref): [number, number, number, number][] {
  return helpLines(s).map((e) => {
    const a = point(s, e.a);
    const b = point(s, e.b);
    return [a.x - ref.x, a.y - ref.y, b.x - ref.x, b.y - ref.y];
  });
}

/**
 * A pattern kept in the library: its shape (saved as made, see holePattern) with the helper lines
 * of the sketch it came from; null when that sketch has no reference.
 */
export function storedPattern(name: string, shape: Shape, s: Sketch): HolePattern | null {
  const ref = reference(s);
  return ref && shape.holes.length ? { name, shape, help: helpers(s, ref), how: ref.how, sketch: s } : null;
}

/**
 * The pattern as the planner places it: the box's corner where it lies to the reference, so the
 * program's zero is the reference point (cam `placed` moves the outline's box to x, y).
 */
export function holePlacement(p: HolePattern): Placement {
  const b = contourBox(p.shape.outer);
  return { shape: p.shape, x: b.minX, y: b.minY, rot: 0, name: p.name };
}

/** A stored pattern as it can be used, or null. */
export function readHolePattern(x: unknown): HolePattern | null {
  if (!x || typeof x !== 'object') return null;
  const p = x as Partial<HolePattern>;
  const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
  const contour = (c: unknown) =>
    !!c && typeof c === 'object' && Array.isArray((c as Contour).verts) && (c as Contour).verts.length >= 2 && (c as Contour).verts.every((v) => num(v.x) && num(v.y) && num(v.b));
  if (typeof p.name !== 'string' || !p.shape || !contour(p.shape.outer) || !Array.isArray(p.shape.holes) || !p.shape.holes.length || !p.shape.holes.every(contour)) return null;
  const help = Array.isArray(p.help) ? p.help.filter((h) => Array.isArray(h) && h.length === 4 && h.every(num)) : [];
  const how: RefHow = p.how === 'point' || p.how === 'centre' ? p.how : 'corner';
  return { name: p.name, shape: p.shape, help, how, ...(p.sketch ? { sketch: p.sketch } : {}) };
}
