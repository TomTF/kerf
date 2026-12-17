/** Sheet layout helpers that need no WASM: SVG paths, boxes, free spots, overlaps. */
import type { Contour, Shape, Sheet, Vertex } from './types';

export interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Arc radius of the segment a→b with a's bulge. */
function radius(a: Vertex, b: { x: number; y: number }): number {
  const chord = Math.hypot(b.x - a.x, b.y - a.y);
  return (chord * (1 + a.b * a.b)) / (4 * Math.abs(a.b));
}

/** Open path through the vertices, ending at `end` (or closed back to the first vertex). */
export function svgPath(verts: Vertex[], end?: { x: number; y: number }): string {
  const first = verts[0];
  if (!first) return '';
  let d = `M${first.x} ${first.y}`;
  verts.forEach((a, i) => {
    const b = verts[i + 1] ?? end ?? first;
    if (a.b === 0) d += `L${b.x} ${b.y}`;
    // Drawn in a y-up group, so a positive (counter-clockwise) bulge is the positive sweep.
    else d += `A${radius(a, b)} ${radius(a, b)} 0 ${Math.abs(a.b) > 1 ? 1 : 0} ${a.b > 0 ? 1 : 0} ${b.x} ${b.y}`;
  });
  return end ? d : d + 'Z';
}

export function contourPath(c: Contour): string {
  return svgPath(c.verts);
}

/** Outline plus holes, for an even-odd filled SVG path. */
export function shapePath(s: Shape): string {
  return [s.outer, ...s.holes].map(contourPath).join(' ');
}

/** Box of a contour including arc bulges (arcs reach at most their sagitta beyond the chord). */
export function contourBox(c: Contour): Box {
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  const add = (x: number, y: number) => {
    box.minX = Math.min(box.minX, x);
    box.minY = Math.min(box.minY, y);
    box.maxX = Math.max(box.maxX, x);
    box.maxY = Math.max(box.maxY, y);
  };
  c.verts.forEach((a, i) => {
    const b = c.verts[(i + 1) % c.verts.length]!;
    add(a.x, a.y);
    if (a.b === 0) return;
    // Sample the arc; exact extremes are not needed for layout.
    const r = radius(a, b);
    const sweep = 4 * Math.atan(a.b);
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const chord = Math.hypot(b.x - a.x, b.y - a.y);
    const h = Math.sqrt(Math.max(0, r * r - (chord / 2) ** 2)) * Math.sign(a.b) * (Math.abs(a.b) > 1 ? -1 : 1);
    const cx = mx - ((b.y - a.y) / chord) * h;
    const cy = my + ((b.x - a.x) / chord) * h;
    const a0 = Math.atan2(a.y - cy, a.x - cx);
    for (let k = 1; k < 16; k++) {
      const t = a0 + (sweep * k) / 16;
      add(cx + r * Math.cos(t), cy + r * Math.sin(t));
    }
  });
  return box;
}

export function overlap(a: Box, b: Box, gap = 0): boolean {
  return a.minX < b.maxX + gap && b.minX < a.maxX + gap && a.minY < b.maxY + gap && b.minY < a.maxY + gap;
}

export function inside(b: Box, sheet: Sheet): boolean {
  const e = 1e-6;
  return b.minX >= sheet.margin - e && b.minY >= sheet.margin - e && b.maxX <= sheet.w - sheet.margin + e && b.maxY <= sheet.h - sheet.margin + e;
}

/**
 * Lowest, then leftmost free position (5 mm grid) for a part of size w × h, keeping `gap` to
 * the boxes already on the sheet. Null if there is none.
 */
export function freeSpot(w: number, h: number, taken: Box[], sheet: Sheet): { x: number; y: number } | null {
  const step = 5;
  for (let y = sheet.margin; y + h <= sheet.h - sheet.margin + 1e-6; y += step) {
    for (let x = sheet.margin; x + w <= sheet.w - sheet.margin + 1e-6; x += step) {
      const box = { minX: x, minY: y, maxX: x + w, maxY: y + h };
      if (!taken.some((t) => overlap(box, t, sheet.gap))) return { x, y };
    }
  }
  return null;
}

/** Path and viewBox to draw `s` in an SVG with Y up (the path gets `transform="scale(1 -1)"`). */
export function shapeView(s: Shape, pad = 0.08): { d: string; box: string } {
  const b = contourBox(s.outer);
  const m = Math.max(b.maxX - b.minX, b.maxY - b.minY) * pad;
  return { d: shapePath(s), box: `${b.minX - m} ${-b.maxY - m} ${b.maxX - b.minX + 2 * m} ${b.maxY - b.minY + 2 * m}` };
}

/** Whether two of the parts (at their places) are closer than `gap`, as the sheet checks it (boxes). */
export function tooClose(parts: { shape: Shape; x: number; y: number }[], gap: number): boolean {
  const boxes = parts.map((p) => {
    const b = contourBox(p.shape.outer);
    return { minX: p.x + b.minX, minY: p.y + b.minY, maxX: p.x + b.maxX, maxY: p.y + b.maxY };
  });
  return boxes.some((a, i) => boxes.some((b, j) => j > i && overlap(a, b, gap - 1e-6)));
}
