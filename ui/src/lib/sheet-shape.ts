/**
 * The free sheet shape (Design-Konzept 4a, M9, M9b, M9c): a closed polygon traced point by point
 * with the laser crosshair. The rectangle is the case with four points. Points are machine X/Y
 * (mm); the rules here know nothing of the machine: when the shape is closed, whether a new line
 * crosses an old one, the margin kept inside the sheet edge, and whether points lie inside it.
 */
import { TRAVEL } from './machine-limits';

export type Pt = [number, number];

/** Coming back closer than this (mm) to point 1 closes the shape. */
export const CLOSE_MM = 5;
/** A shape needs at least this many points. */
export const MIN_POINTS = 3;
/** The margin Kerf keeps inside the measured edge (mm): measuring errors, a ragged rest piece. */
export const DEFAULT_MARGIN = 10;
/** A smaller margin Kerf offers when a file only fits with it (M9d). */
export const SMALL_MARGIN = 5;

/** Where the laser crosshair points: the torch position plus the laser's offset to the torch. */
export function laserPoint(pos: { x: number; y: number }, offset: { x: number; y: number }): Pt {
  return [pos.x + offset.x, pos.y + offset.y];
}

/** Signed area: positive for a counter-clockwise polygon. */
export function signedArea(poly: readonly Pt[]): number {
  let a = 0;
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length]!;
    a += p[0] * q[1] - q[0] * p[1];
  });
  return a / 2;
}

/** The polygon counter-clockwise. */
export function ccw(poly: readonly Pt[]): Pt[] {
  return signedArea(poly) < 0 ? poly.toReversed() : [...poly];
}

export function bounds(poly: readonly Pt[]): { minX: number; minY: number; maxX: number; maxY: number } {
  return {
    minX: Math.min(...poly.map((p) => p[0])),
    minY: Math.min(...poly.map((p) => p[1])),
    maxX: Math.max(...poly.map((p) => p[0])),
    maxY: Math.max(...poly.map((p) => p[1])),
  };
}

const cross = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

/** The segments a–b and c–d cross or touch. */
export function segmentsMeet(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  const on = (p: Pt, q: Pt, r: Pt) =>
    Math.abs(cross(p, q, r)) < 1e-9 && Math.min(p[0], q[0]) - 1e-9 <= r[0] && r[0] <= Math.max(p[0], q[0]) + 1e-9 && Math.min(p[1], q[1]) - 1e-9 <= r[1] && r[1] <= Math.max(p[1], q[1]) + 1e-9;
  return on(c, d, a) || on(c, d, b) || on(a, b, c) || on(a, b, d);
}

export function pointSegDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t);
}

/** Shortest distance between two segments; 0 when they meet. */
export function segDist(a: Pt, b: Pt, c: Pt, d: Pt): number {
  if (segmentsMeet(a, b, c, d)) return 0;
  return Math.min(pointSegDist(a, c, d), pointSegDist(b, c, d), pointSegDist(c, a, b), pointSegDist(d, a, b));
}

/** Even-odd test, either direction. */
export function pointInPolygon(p: Pt, poly: readonly Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/** Distance from `p` to the polygon's edge. */
export function edgeDist(p: Pt, poly: readonly Pt[]): number {
  return Math.min(...poly.map((a, i) => pointSegDist(p, a, poly[(i + 1) % poly.length]!)));
}

/** `p` lies inside the polygon and at least `margin` from its edge. */
export function insideMargin(p: Pt, poly: readonly Pt[], margin: number): boolean {
  return poly.length >= MIN_POINTS && pointInPolygon(p, poly) && edgeDist(p, poly) >= margin - 1e-6;
}

/** Two lines of the shape that cross: line `a` runs from point a to a + 1 (1-based numbers for the text: a + 1, a + 2). */
export interface Crossing {
  /** The new line (the last one, or the closing one), as the index of its first point. */
  a: number;
  /** The old line it crosses. */
  b: number;
}

/** The last line (from the point before to the last point) crosses an earlier, not adjoining line. */
export function lastLineCrossing(points: readonly Pt[]): Crossing | null {
  const n = points.length;
  if (n < 4) return null;
  const a = points[n - 2]!;
  const b = points[n - 1]!;
  for (let i = 0; i < n - 3; i++) {
    if (segmentsMeet(a, b, points[i]!, points[i + 1]!)) return { a: n - 2, b: i };
  }
  return null;
}

/** The closing line (last point back to point 1) crosses a line that does not end in either. */
export function closingCrossing(points: readonly Pt[]): Crossing | null {
  const n = points.length;
  if (n < 4) return null;
  const a = points[n - 1]!;
  const b = points[0]!;
  for (let i = 1; i < n - 2; i++) {
    if (segmentsMeet(a, b, points[i]!, points[i + 1]!)) return { a: n - 1, b: i };
  }
  return null;
}

/** Why the points make no sheet yet: too `few`, lines that `cross`, or no area (`flat`); null when fine. */
export function shapeProblem(points: readonly Pt[]): 'few' | 'cross' | 'flat' | null {
  if (points.length < MIN_POINTS) return 'few';
  for (let k = 4; k <= points.length; k++) if (lastLineCrossing(points.slice(0, k))) return 'cross';
  if (closingCrossing(points)) return 'cross';
  return Math.abs(signedArea(points)) < 100 ? 'flat' : null;
}

/** Point 1 approached again (closer than CLOSE_MM, with at least MIN_POINTS points): the shape closes. */
/**
 * How near a Kerf sheet job's cuts may come to the shape's edge (mm). Its parts keep the margin
 * (at least the clearance, as Schneiden arranges them); what reaches past a part is the lead-in
 * and half the kerf, with 0.5 mm to spare. Never less than the pierce crater and half the kerf:
 * a cut on the measured edge itself is outside, whatever the margin.
 */
export function sheetCutMargin(f: { margin: number; clearance: number; leadIn: number; kerf: number; crater: number }): number {
  const half = f.kerf / 2;
  return Math.max(f.crater + half, Math.max(f.margin, f.clearance) - (f.leadIn + half) - 0.5);
}

/** A new point this close to the last one (mm) is a double tap, not a point (gloves). */
export const DUP_MM = 1;

/** "Punkt hier" again on the last point: nothing to add. */
export function repeatsLast(points: readonly Pt[], here: Pt): boolean {
  const last = points[points.length - 1];
  return !!last && Math.hypot(here[0] - last[0], here[1] - last[1]) < DUP_MM;
}

export function closesAt(points: readonly Pt[], here: Pt): boolean {
  const first = points[0];
  return points.length >= MIN_POINTS && !!first && Math.hypot(here[0] - first[0], here[1] - first[1]) < CLOSE_MM;
}

/**
 * The polygon moved `margin` inward: each edge moved along its inner normal, the corners where the
 * moved edges meet. Exact at convex corners and on the safe side at inner ones. Null when the
 * margin eats the shape (an edge turns round, or the result crosses itself).
 */
export function insetPolygon(poly: readonly Pt[], margin: number): Pt[] | null {
  const p = ccw(poly);
  const n = p.length;
  if (n < MIN_POINTS) return null;
  if (margin <= 0) return p;
  // Each edge moved inward (left of a counter-clockwise edge).
  const lines = p.map((a, i) => {
    const b = p[(i + 1) % n]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = -(b[1] - a[1]) / len;
    const ny = (b[0] - a[0]) / len;
    return { a: [a[0] + nx * margin, a[1] + ny * margin] as Pt, d: [b[0] - a[0], b[1] - a[1]] as Pt };
  });
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const l1 = lines[(i - 1 + n) % n]!;
    const l2 = lines[i]!;
    const den = l1.d[0] * l2.d[1] - l1.d[1] * l2.d[0];
    if (Math.abs(den) < 1e-9) {
      // Straight on: the moved point itself.
      out.push(l2.a);
      continue;
    }
    const t = ((l2.a[0] - l1.a[0]) * l2.d[1] - (l2.a[1] - l1.a[1]) * l2.d[0]) / den;
    out.push([l1.a[0] + l1.d[0] * t, l1.a[1] + l1.d[1] * t]);
  }
  // An edge that turned round (shorter than the margin needs), or a result crossing itself.
  for (let i = 0; i < n; i++) {
    const a = out[i]!;
    const b = out[(i + 1) % n]!;
    const d = lines[i]!.d;
    if ((b[0] - a[0]) * d[0] + (b[1] - a[1]) * d[1] <= 0) return null;
  }
  if (shapeProblem(out) || signedArea(out) <= 0) return null;
  return out;
}

/** Segments of a path or of a closed polygon. */
export function segments(pts: readonly Pt[], closed: boolean): [Pt, Pt][] {
  const out: [Pt, Pt][] = [];
  const last = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < last; i++) out.push([pts[i]!, pts[(i + 1) % pts.length]!]);
  return out;
}

/**
 * How far the segments keep inside the polygon: the smallest distance to its edge (mm), negative
 * when a point lies outside (minus how far out the farthest one is). Empty: Infinity.
 */
export function clearance(segs: readonly [Pt, Pt][], poly: readonly Pt[]): number {
  let out = 0;
  for (const [a, b] of segs) {
    for (const p of [a, b]) if (!pointInPolygon(p, poly)) out = Math.max(out, edgeDist(p, poly));
  }
  if (out > 0) return -out;
  let min = Infinity;
  const edges = segments(poly, true);
  for (const [a, b] of segs) for (const [c, d] of edges) min = Math.min(min, segDist(a, b, c, d));
  return min;
}

/** The polygon moved by (dx, dy). */
export function moved(poly: readonly Pt[], dx: number, dy: number): Pt[] {
  return poly.map((p) => [p[0] + dx, p[1] + dy]);
}

/**
 * Where Kerf probes the surface (M9b): inside the shape and the margin and at least `keep` away
 * from the job's cuts (`avoid`, so it does not land on a cut line), as near `near` as the grid
 * allows (the first part's pierce), else near the middle. Null when no point qualifies.
 */
export function probeSpot(poly: readonly Pt[], margin: number, near: Pt | null, avoid: readonly [Pt, Pt][] = [], keep = 0): Pt | null {
  if (poly.length < MIN_POINTS) return null;
  const free = (p: Pt) => !avoid.length || avoid.every(([a, b]) => pointSegDist(p, a, b) >= keep);
  if (near && insideMargin(near, poly, margin) && free(near)) return near;
  const b = bounds(poly);
  const target: Pt = near ?? [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2];
  const step = Math.max(5, Math.max(b.maxX - b.minX, b.maxY - b.minY) / 80);
  let best: Pt | null = null;
  let bestD = Infinity;
  for (let x = b.minX + margin; x <= b.maxX - margin + 1e-9; x += step) {
    for (let y = b.minY + margin; y <= b.maxY - margin + 1e-9; y += step) {
      const p: Pt = [x, y];
      const d = Math.hypot(x - target[0], y - target[1]);
      // Cheapest test first: most points lose on the distance alone.
      if (d < bestD && insideMargin(p, poly, margin) && free(p)) {
        best = p;
        bestD = d;
      }
    }
  }
  return best;
}

/** Z of the move to a point (machine, mm): 1 mm below the top of the travel, clear of the sheet. */
export const MOVE_Z = TRAVEL.z[1] - 1;

/**
 * Moves the torch to machine X/Y `p` ("Zu Punkt 1 fahren", "Zum Antastpunkt"): Z up first, then
 * X/Y in machine coordinates, so the work zero does not matter.
 */
export function moveToLines(p: Pt): string[] {
  const f = (v: number) => String(Math.round(v * 1000) / 1000);
  return ['G90 G21', `G53 G0 Z${f(MOVE_Z)}`, `G53 G0 X${f(p[0])} Y${f(p[1])}`];
}
