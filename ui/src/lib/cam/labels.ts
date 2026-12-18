/**
 * Places the cut order numbers beside their pierce points so that no two overlap. Each number
 * tries four spots around its point (above right first); one that fits nowhere is left out.
 * Coordinates are on screen axes (Y down), in the units of `font` (the text height).
 */

export interface Label {
  n: number;
  /** Baseline start of the text (or its end, with anchor 'end'). */
  x: number;
  y: number;
  anchor: 'start' | 'end';
}

interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const overlaps = (a: Rect, b: Rect) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/** `points[i]` is the pierce of contour i + 1. */
export function placeLabels(points: readonly (readonly [number, number])[], font: number): Label[] {
  const gap = font / 3;
  const high = font * 0.8; // digits reach about this far above the baseline
  const taken: Rect[] = [];
  const out: Label[] = [];
  points.forEach(([px, py], i) => {
    const n = i + 1;
    const w = String(n).length * font * 0.62;
    const spots: Label[] = [
      { n, x: px + gap, y: py - gap, anchor: 'start' },
      { n, x: px + gap, y: py + gap + high, anchor: 'start' },
      { n, x: px - gap, y: py - gap, anchor: 'end' },
      { n, x: px - gap, y: py + gap + high, anchor: 'end' },
    ];
    for (const s of spots) {
      const x0 = s.anchor === 'start' ? s.x : s.x - w;
      const r = { x0, y0: s.y - high, x1: x0 + w, y1: s.y };
      if (taken.some((t) => overlaps(t, r))) continue;
      taken.push(r);
      out.push(s);
      return;
    }
  });
  return out;
}
