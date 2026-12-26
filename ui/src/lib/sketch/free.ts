/**
 * What the operator does with a free contour: make one from a closed outline drawn with lines and
 * arcs, add and remove corners, change its overall size, and place holes in it.
 */
import { bake, cornerOf } from './corners';
import { cornersOf, roundings, sideAt, type Piece } from './contour';
import { addEnt, addPoint, bounds, dropCorner, entity, isHelp, point, pointsOf, removeEnt, sweep, type Ent, type Path, type Sketch } from './model';
import { crossed, loops, middleOf, outline, patternOf, shiftTemplate, type XY } from './pattern';

/** The contour a point is a corner of, if any. */
export function contourAt(s: Sketch, pt: number): Path | undefined {
  return s.ents.find((e): e is Path => e.kind === 'path' && e.v.includes(pt));
}

type Drawn = Extract<Ent, { kind: 'line' | 'arc' }>;

/** The closed chain of lines and arcs all of `sel` belong to, in order; null when there is none. */
function chainOf(s: Sketch, sel: number[]): { ids: number[]; pieces: Piece[] } | null {
  const l = loops(s).find((x) => x.ents.some((e) => e.id === sel[0]));
  if (!l?.closed || !sel.every((id) => l.ents.some((e) => e.id === id))) return null;
  const left = l.ents.filter((e): e is Drawn => (e.kind === 'line' || e.kind === 'arc') && !isHelp(e));
  if (left.length < 2 || left.length !== l.ents.length || left.some((e) => patternOf(s, e.id))) return null;
  const ids = left.map((e) => e.id);
  const pieces: Piece[] = [];
  let at = left[0]!.a;
  while (left.length) {
    const next = left.filter((e) => e.a === at || e.b === at);
    // Where more than two meet, it is not one outline.
    if (!next.length || (pieces.length && next.length > 1)) return null;
    const e = next.find((x) => x.a === at) ?? next[0]!;
    left.splice(left.indexOf(e), 1);
    const z = e.a === at ? e.b : e.a;
    const bulge = e.kind === 'arc' ? Math.tan(sweep(s, e) / 4) : 0;
    const [from, to] = [point(s, at), point(s, z)];
    pieces.push({ from: { x: from.x, y: from.y }, to: { x: to.x, y: to.y }, a: at, z, b: e.a === at ? bulge : -bulge });
    at = z;
  }
  return at === pieces[0]!.a ? { ids, pieces } : null;
}

/** Whether "Als freie Kontur" can be offered for the chosen elements. */
export function canFree(s: Sketch, sel: number[]): boolean {
  const c = sel.length ? chainOf(s, sel) : null;
  return !!c && cornersOf(c.pieces).length >= 3;
}

/**
 * "Als freie Kontur": the outline the chosen elements belong to becomes a contour with the same
 * course. Its sizes and conditions go, and with them what was measured from it: holes stay where
 * they are.
 */
export function makeFree(s: Sketch, sel: number[]): number | null {
  const own = chainOf(s, sel);
  if (!own) return null;
  // Slanted corners become sides, round ones go over as they are.
  for (const e of own.pieces) if (cornerOf(s, e.a)?.kind === 'cut') bake(s, e.a);
  const c = chainOf(s, sel)!;
  const cut = new Map((s.corners ?? []).map((k) => [k.p, k.v]));
  const corners = cornersOf(c.pieces).map((q) => (q.id !== undefined && cut.has(q.id) ? { ...q, r: cut.get(q.id)! } : q));
  if (corners.length < 3) return null;
  const v = corners.map((q) => q.id ?? addPoint(s, q.at.x, q.at.y));
  const id = addEnt(s, { kind: 'path', v, r: corners.map((q) => q.r), b: corners.map((q) => q.b) });
  for (const e of c.ids) removeEnt(s, e);
  return id;
}

/**
 * A corner on the outline next to (x, y); it does not change the course until it is moved. Next to
 * a soft corner it is soft itself (and that one may use a little more of the side).
 */
export function addCorner(s: Sketch, id: number, x: number, y: number): number | null {
  const e = entity(s, id);
  if (e?.kind !== 'path') return null;
  const at = sideAt((p) => point(s, p), e, x, y);
  if (!at) return null;
  const p = addPoint(s, at.x, at.y);
  const [before, after] = at.split;
  const soft = !before && !after && (e.r[at.i] === 'soft' || e.r[(at.i + 1) % e.r.length] === 'soft');
  e.v.splice(at.i + 1, 0, p);
  e.r.splice(at.i + 1, 0, soft ? 'soft' : 0);
  e.b.splice(at.i, 1, before, after);
  return p;
}

/** Takes a corner out; a contour keeps at least three. */
export function removeCorner(s: Sketch, pt: number): boolean {
  const e = contourAt(s, pt);
  if (!e || e.v.length <= 3) return false;
  dropCorner(e, e.v.indexOf(pt));
  if (s.ref === pt) delete s.ref;
  if (!s.ents.some((x) => pointsOf(x).includes(pt))) s.pts = s.pts.filter((p) => p.id !== pt);
  return true;
}

/** Box around a contour as drawn, its corners rounded. */
export const boxAround = (s: Sketch, e: Path) => bounds({ ...s, ents: [e] })!;

/**
 * Stretches a contour into a box. Rounding an outermost corner takes a little off the width or
 * height, which is often the one size of such a shape anybody asked for: the corners move out by it.
 */
export function fill(s: Sketch, e: Path, box: { minX: number; minY: number; maxX: number; maxY: number }) {
  const own = s.pts.filter((p) => e.v.includes(p.id));
  // Rounding follows the corners, so the last bit takes a few rounds.
  for (let i = 0; i < 12; i++) {
    const b = boxAround(s, e);
    const [kx, ky] = [(box.maxX - box.minX) / (b.maxX - b.minX), (box.maxY - box.minY) / (b.maxY - b.minY)];
    if (!Number.isFinite(kx) || !Number.isFinite(ky)) return;
    for (const p of own) {
      p.x = box.minX + (p.x - b.minX) * kx;
      p.y = box.minY + (p.y - b.minY) * ky;
    }
  }
}

/** A corner that turns further than this is a tip, not a bend in a curve (radians). */
const TIP = 0.6;

/**
 * The corners "Ecken weich runden" would change: all but those next to an arc. In an outline that
 * is mostly rounded, a sharp tip was meant to be one (an ear, a hoof) and stays.
 */
export function hardCorners(s: Sketch, e: Path): number[] {
  const n = e.v.length;
  const round = e.r.filter((r) => r !== 0).length >= n / 2;
  const ws = roundings((p) => point(s, p), e);
  return e.v.flatMap((_, i) => (e.r[i] === 'soft' || e.b[i] || e.b[(i + n - 1) % n] || (round && !e.r[i] && Math.abs(ws[i]!.turn) > TIP) ? [] : [i]));
}

/** "Ecken weich runden": all of them, the contour as large as before. */
export function soften(s: Sketch, id: number) {
  const e = entity(s, id);
  if (e?.kind !== 'path') return;
  const box = boxAround(s, e);
  for (const i of hardCorners(s, e)) e.r[i] = 'soft';
  fill(s, e, box);
}

/** Makes a contour as wide (or as high) as given, its shape kept; its lower left stays. */
export function resize(s: Sketch, id: number, to: { w?: number; h?: number }) {
  const e = entity(s, id);
  if (e?.kind !== 'path') return;
  const b = boxAround(s, e);
  const k = to.w !== undefined ? to.w / (b.maxX - b.minX) : to.h! / (b.maxY - b.minY);
  if (!Number.isFinite(k) || k <= 0) return;
  const own = new Set(e.v);
  for (const p of s.pts) {
    if (!own.has(p.id)) continue;
    p.x = b.minX + (p.x - b.minX) * k;
    p.y = b.minY + (p.y - b.minY) * k;
  }
  e.r = e.r.map((r) => (r === 'soft' ? r : r * k));
}

/**
 * Whether a free contour crosses itself or another shape. Its corners go anywhere, no size holds
 * them back, and the CAM core would cut most of what comes of it without a word.
 */
export const tangled = (s: Sketch): boolean => s.ents.some((e) => e.kind === 'path') && crossed(s);

/** A closed shape in a free contour: its elements, and its middle from the left and the bottom of the contour. */
export interface Placed extends XY {
  of: number[];
  /** The left and bottom edge it is measured from. */
  box: { minX: number; minY: number };
}

/** Where the shape element `id` belongs to lies in a free contour; null when none is around it. */
export function placeIn(s: Sketch, id: number): Placed | null {
  if (!s.ents.some((e) => e.kind === 'path')) return null;
  const ls = loops(s);
  const own = ls.find((l) => l.ents.some((e) => e.id === id));
  if (!own?.closed) return null;
  const of = own.ents.map((e) => e.id);
  const around = outline(s, of, undefined, ls)?.ents[0];
  if (around?.kind !== 'path') return null;
  const box = boxAround(s, around);
  const m = middleOf(s, of);
  return { of, box, x: m.x - box.minX, y: m.y - box.minY };
}

/** Moves that shape so its middle lies there. */
export function placeAt(s: Sketch, id: number, to: Partial<XY>) {
  const p = placeIn(s, id);
  if (p) shiftTemplate(s, p.of, { x: (to.x ?? p.x) - p.x, y: (to.y ?? p.y) - p.y });
}
