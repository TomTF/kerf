/**
 * Places the labels of the sketch canvas (sizes, tags) so none lies on the drawing or on another
 * label (screen pixels, Y down). Each label tries spots in order: where it wants to be, then
 * further out along its direction (a size moves off its line into the next free lane), then
 * sideways. Labels placed earlier win; the drawing, dimension lines and placed labels are in the
 * way of the later ones.
 */
import type { XY } from './pattern';

export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Something a label must not cover: a stroke, the outline of a circle, or a filled box. */
export type Obstacle = { kind: 'seg'; a: XY; b: XY } | { kind: 'ring'; c: XY; r: number } | { kind: 'box'; box: Rect };

export interface Label {
  key: string;
  /** Wanted centre. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Unit direction to move away in (out of the drawing); without one, a spiral around the spot. */
  dir?: XY;
  /** Spots to try first, in this order. */
  tries?: XY[];
  /** Unit direction it may slide along (a size along its dimension line), instead of moving out. */
  along?: XY;
  /** Length of that line (px): a value longer than its line goes beside it first. */
  span?: number;
  /** Keys of obstacles the label may cover: its own dimension line, the lane it belongs to. */
  own?: string[];
  /** Secondary: left out when it finds no free spot, instead of covering something. */
  optional?: boolean;
}

export interface Placed {
  x: number;
  y: number;
  /** Moved off its wanted spot: a tag then gets a leader line to what it names. */
  moved: boolean;
}

/** Room kept around each label (px). */
const PAD = 3;
/** Step between tries (px). */
const STEP = 12;

const rectOf = (x: number, y: number, w: number, h: number): Rect => ({ x0: x - w / 2 - PAD, y0: y - h / 2 - PAD, x1: x + w / 2 + PAD, y1: y + h / 2 + PAD });

export const overlaps = (a: Rect, b: Rect) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/** Whether the segment a–b passes through the rectangle. */
export function segHits(r: Rect, a: XY, b: XY): boolean {
  if (Math.max(a.x, b.x) < r.x0 || Math.min(a.x, b.x) > r.x1 || Math.max(a.y, b.y) < r.y0 || Math.min(a.y, b.y) > r.y1) return false;
  const inside = (p: XY) => p.x >= r.x0 && p.x <= r.x1 && p.y >= r.y0 && p.y <= r.y1;
  if (inside(a) || inside(b)) return true;
  // Liang–Barsky: clip the segment to the rectangle.
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let t0 = 0;
  let t1 = 1;
  for (const [p, q] of [
    [-dx, a.x - r.x0],
    [dx, r.x1 - a.x],
    [-dy, a.y - r.y0],
    [dy, r.y1 - a.y],
  ] as const) {
    if (p === 0) {
      if (q < 0) return false;
      continue;
    }
    const t = q / p;
    if (p < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 > t1) return false;
  }
  return true;
}

/** Whether a circle's outline passes through the rectangle (its inside may hold the label). */
export function ringHits(r: Rect, c: XY, radius: number): boolean {
  const nx = Math.max(r.x0, Math.min(c.x, r.x1));
  const ny = Math.max(r.y0, Math.min(c.y, r.y1));
  const near = Math.hypot(nx - c.x, ny - c.y);
  const far = Math.max(Math.hypot(r.x0 - c.x, r.y0 - c.y), Math.hypot(r.x1 - c.x, r.y0 - c.y), Math.hypot(r.x0 - c.x, r.y1 - c.y), Math.hypot(r.x1 - c.x, r.y1 - c.y));
  return near <= radius && radius <= far;
}

function bounds(o: Obstacle): Rect {
  if (o.kind === 'seg') return { x0: Math.min(o.a.x, o.b.x), y0: Math.min(o.a.y, o.b.y), x1: Math.max(o.a.x, o.b.x), y1: Math.max(o.a.y, o.b.y) };
  if (o.kind === 'ring') return { x0: o.c.x - o.r, y0: o.c.y - o.r, x1: o.c.x + o.r, y1: o.c.y + o.r };
  return o.box;
}

function hits(r: Rect, o: Obstacle): boolean {
  if (o.kind === 'seg') return segHits(r, o.a, o.b);
  if (o.kind === 'ring') return ringHits(r, o.c, o.r);
  return overlaps(r, o.box);
}

/** Spots to try, nearest first: out along `dir`, sliding along `along`, or a spiral. */
function candidates(l: Label): XY[] {
  const out: XY[] = [{ x: l.x, y: l.y }];
  if (l.along) {
    const u = l.along;
    // On the line, else beside its middle (a line too short for its value), else further along.
    const n = { x: -u.y, y: u.x };
    const off = (Math.abs(n.x) * l.w + Math.abs(n.y) * l.h) / 2 + PAD + 4;
    const beside = (t: number) => [1, -1].map((s) => ({ x: l.x + n.x * s * off + u.x * t, y: l.y + n.y * s * off + u.y * t }));
    const long = Math.abs(u.x) * l.w + Math.abs(u.y) * l.h;
    if (l.span !== undefined && l.span < long) out.push(...beside(0));
    for (let k = 1; k <= 12; k++) for (const s of [1, -1]) out.push({ x: l.x + u.x * s * k * STEP, y: l.y + u.y * s * k * STEP });
    if (l.span === undefined || l.span >= long) out.push(...beside(0));
    for (let k = 1; k <= 3; k++) for (const s of [1, -1]) out.push(...beside(s * k * STEP));
    return out;
  }
  if (l.dir) {
    const side = { x: -l.dir.y, y: l.dir.x };
    for (let k = 0; k <= 10; k++) {
      for (const s of [0, 1, -1, 2, -2]) {
        if (k === 0 && s === 0) continue;
        const o = s * (Math.abs(side.x) * l.w + Math.abs(side.y) * l.h) * 0.5;
        out.push({ x: l.x + l.dir.x * k * STEP + side.x * o, y: l.y + l.dir.y * k * STEP + side.y * o });
      }
    }
    return out;
  }
  for (let k = 1; k <= 8; k++) {
    for (let a = 0; a < 8; a++) {
      const t = (a * Math.PI) / 4;
      out.push({ x: l.x + Math.cos(t) * k * STEP * 1.5, y: l.y + Math.sin(t) * k * STEP });
    }
  }
  return out;
}

/**
 * Places `labels` in order inside `view`, around `obstacles` (keyed ones are skipped for the
 * label that owns them). A label with no free spot takes the one with the fewest overlaps (no
 * other label if at all possible); an optional one is left out then. `numbers`: labels that
 * stand already.
 */
export function place(labels: Label[], obstacles: (Obstacle & { key?: string })[], view: Rect, numbers: Rect[] = []): Map<string, Placed> {
  const done = new Map<string, Placed>();
  const taken: Rect[] = [...numbers];
  const boxes = obstacles.map(bounds);
  for (const l of labels) {
    let best: { p: XY; n: number } | null = null;
    const spots = [...(l.tries ?? []), ...candidates(l)];
    // Only what lies near any of the spots is tested: a thousand copies cost one box test each.
    const reach = spots.reduce((r, p) => ({ x0: Math.min(r.x0, p.x - l.w), y0: Math.min(r.y0, p.y - l.h), x1: Math.max(r.x1, p.x + l.w), y1: Math.max(r.y1, p.y + l.h) }), { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
    const near = obstacles.filter((_, i) => overlaps(boxes[i]!, reach));
    for (const p of spots) {
      const r = rectOf(p.x, p.y, l.w, l.h);
      if (r.x0 < view.x0 || r.y0 < view.y0 || r.x1 > view.x1 || r.y1 > view.y1) continue;
      let n = 0;
      // Covering another label is far worse than crossing a line: text on text cannot be read.
      for (const t of taken) if (overlaps(r, t)) n += 100;
      for (const o of near) if (!(o.key !== undefined && l.own?.includes(o.key)) && hits(r, o)) n++;
      if (!best || n < best.n) best = { p, n };
      if (n === 0) break;
    }
    if (l.optional && best?.n !== 0) continue;
    // Nothing inside the view: the wanted spot, pushed in from the edges.
    const p = best?.p ?? {
      x: Math.min(Math.max(l.x, view.x0 + l.w / 2 + PAD), view.x1 - l.w / 2 - PAD),
      y: Math.min(Math.max(l.y, view.y0 + l.h / 2 + PAD), view.y1 - l.h / 2 - PAD),
    };
    done.set(l.key, { x: p.x, y: p.y, moved: Math.hypot(p.x - l.x, p.y - l.y) > 4 });
    taken.push(rectOf(p.x, p.y, l.w, l.h));
  }
  return done;
}
