/**
 * The narrowest web of a part: the least material between two holes or between a hole and the
 * outline. Schneiden checks it against the sheet: thin webs warp or burn through in thick plate.
 * Lines and arcs are measured exactly, so a web is never reported wider than it is.
 */
import type { Contour, Shape } from './types';

type XY = { x: number; y: number };
type Box = { x0: number; y0: number; x1: number; y1: number };
/** A piece of a contour: a straight line, or an arc around `c` from angle `t0` by `sweep` (signed). */
type Piece = { kind: 'line'; a: XY; b: XY } | { kind: 'arc'; a: XY; b: XY; c: XY; r: number; t0: number; sweep: number };

/** Least web in any sheet (mm); thicker sheets need at least their thickness. */
export const MIN_WEB = 5;

/** The web a sheet of `thickness` mm needs. */
export const webFor = (thickness: number) => Math.max(MIN_WEB, thickness);

/** The pieces of a closed contour; a bulge is tan(sweep / 4). */
function piecesOf(c: Contour): Piece[] {
  const out: Piece[] = [];
  const n = c.verts.length;
  for (let i = 0; i < n; i++) {
    const v = c.verts[i]!;
    const w = c.verts[(i + 1) % n]!;
    const a = { x: v.x, y: v.y };
    const b = { x: w.x, y: w.y };
    const chord = Math.hypot(b.x - a.x, b.y - a.y);
    if (Math.abs(v.b) < 1e-9 || chord < 1e-12) {
      out.push({ kind: 'line', a, b });
      continue;
    }
    const sweep = 4 * Math.atan(v.b);
    const r = chord / (2 * Math.sin(Math.abs(sweep) / 2));
    // The centre lies off the chord's middle, to the left for a counter-clockwise arc.
    const h = r * Math.cos(sweep / 2) * Math.sign(v.b);
    const c0 = { x: (a.x + b.x) / 2 - ((b.y - a.y) / chord) * h, y: (a.y + b.y) / 2 + ((b.x - a.x) / chord) * h };
    out.push({ kind: 'arc', a, b, c: c0, r, t0: Math.atan2(a.y - c0.y, a.x - c0.x), sweep });
  }
  return out;
}

const TAU = 2 * Math.PI;

/** Whether direction `t` (radians) lies within the arc. */
function onArc(p: Extract<Piece, { kind: 'arc' }>, t: number): boolean {
  const d = (((p.sweep > 0 ? t - p.t0 : p.t0 - t) % TAU) + TAU) % TAU;
  return d <= Math.abs(p.sweep) + 1e-12;
}

/** Distance from point q to a piece. */
function toPiece(q: XY, p: Piece): number {
  if (p.kind === 'line') {
    const dx = p.b.x - p.a.x;
    const dy = p.b.y - p.a.y;
    const l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((q.x - p.a.x) * dx + (q.y - p.a.y) * dy) / l2)) : 0;
    return Math.hypot(q.x - p.a.x - dx * t, q.y - p.a.y - dy * t);
  }
  if (onArc(p, Math.atan2(q.y - p.c.y, q.x - p.c.x))) return Math.abs(Math.hypot(q.x - p.c.x, q.y - p.c.y) - p.r);
  return Math.min(Math.hypot(q.x - p.a.x, q.y - p.a.y), Math.hypot(q.x - p.b.x, q.y - p.b.y));
}

/**
 * Points of arc `p` where it may come closest to `o`: square to a line, or on the line through
 * both centres. With the ends of both pieces these hold the least distance of two pieces apart.
 */
function nearPoints(p: Extract<Piece, { kind: 'arc' }>, o: Piece): XY[] {
  const dirs: number[] = [];
  if (o.kind === 'line') {
    const t = Math.atan2(o.b.y - o.a.y, o.b.x - o.a.x);
    dirs.push(t + Math.PI / 2, t - Math.PI / 2);
  } else {
    const t = Math.atan2(o.c.y - p.c.y, o.c.x - p.c.x);
    dirs.push(t, t + Math.PI);
  }
  return dirs.filter((t) => onArc(p, t)).map((t) => ({ x: p.c.x + p.r * Math.cos(t), y: p.c.y + p.r * Math.sin(t) }));
}

/** Least distance between two pieces that do not cross. */
function between(p: Piece, o: Piece): number {
  let d = Math.min(toPiece(p.a, o), toPiece(p.b, o), toPiece(o.a, p), toPiece(o.b, p));
  if (p.kind === 'arc') for (const q of nearPoints(p, o)) d = Math.min(d, toPiece(q, o));
  if (o.kind === 'arc') for (const q of nearPoints(o, p)) d = Math.min(d, toPiece(q, p));
  return d;
}

function boxOf(p: Piece): Box {
  // An arc stays within its circle's box.
  if (p.kind === 'arc') return { x0: p.c.x - p.r, y0: p.c.y - p.r, x1: p.c.x + p.r, y1: p.c.y + p.r };
  return { x0: Math.min(p.a.x, p.b.x), y0: Math.min(p.a.y, p.b.y), x1: Math.max(p.a.x, p.b.x), y1: Math.max(p.a.y, p.b.y) };
}

function around(bs: Box[]): Box {
  return bs.reduce((r, b) => ({ x0: Math.min(r.x0, b.x0), y0: Math.min(r.y0, b.y0), x1: Math.max(r.x1, b.x1), y1: Math.max(r.y1, b.y1) }), {
    x0: Infinity,
    y0: Infinity,
    x1: -Infinity,
    y1: -Infinity,
  });
}

/** Gap between two boxes (0 when they overlap). */
const boxGap = (a: Box, b: Box) => Math.hypot(Math.max(0, a.x0 - b.x1, b.x0 - a.x1), Math.max(0, a.y0 - b.y1, b.y0 - a.y1));

type Outline = { pieces: Piece[]; boxes: Box[]; box: Box };

function outlineOf(c: Contour): Outline {
  const pieces = piecesOf(c);
  const boxes = pieces.map(boxOf);
  return { pieces, boxes, box: around(boxes) };
}

/** Least distance between two contours, looked for only where they come within `limit`. */
function gap(a: Outline, b: Outline, limit: number): number {
  let best = Infinity;
  a.pieces.forEach((p, i) => {
    if (boxGap(a.boxes[i]!, b.box) >= limit) return;
    b.pieces.forEach((o, j) => {
      if (boxGap(a.boxes[i]!, b.boxes[j]!) < Math.min(limit, best)) best = Math.min(best, between(p, o));
    });
  });
  return best;
}

/** The narrowest web of `shape` below `min` (mm, rounded down to 0.1), or null when every web is wide enough. */
export function thinWeb(shape: Shape, min: number): number | null {
  const outer = outlineOf(shape.outer);
  const holes = shape.holes.map(outlineOf);
  let best = Infinity;
  // Holes sorted into cells about one hole plus a web across, so only neighbours are measured.
  const first = holes[0]?.box;
  const size = Math.max(min, first ? Math.max(first.x1 - first.x0, first.y1 - first.y0) + min : min);
  const cells = new Map<string, number[]>();
  holes.forEach((h, i) => {
    for (let x = Math.floor(h.box.x0 / size); x <= Math.floor(h.box.x1 / size); x++) {
      for (let y = Math.floor(h.box.y0 / size); y <= Math.floor(h.box.y1 / size); y++) {
        const k = `${x},${y}`;
        const c = cells.get(k);
        if (c) c.push(i);
        else cells.set(k, [i]);
      }
    }
  });
  holes.forEach((h, i) => {
    best = Math.min(best, gap(h, outer, min));
    const seen = new Set<number>();
    for (let x = Math.floor((h.box.x0 - min) / size); x <= Math.floor((h.box.x1 + min) / size); x++) {
      for (let y = Math.floor((h.box.y0 - min) / size); y <= Math.floor((h.box.y1 + min) / size); y++) {
        for (const j of cells.get(`${x},${y}`) ?? []) {
          if (j <= i || seen.has(j)) continue;
          seen.add(j);
          const o = holes[j]!;
          if (boxGap(h.box, o.box) < min) best = Math.min(best, gap(h, o, min));
        }
      }
    }
  });
  // Only rounding noise is let through: a web a hair under the minimum is reported.
  return best < min - 1e-6 ? Math.floor(best * 10 + 1e-9) / 10 : null;
}
