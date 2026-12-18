/** The sketch canvas view: centre (mm) and scale (px per mm). */
export interface View {
  cx: number;
  cy: number;
  k: number;
}

/** Room around the drawing for its size labels (px): one lane of labels. */
export const LABEL_ROOM = 40;
/** Room with patterns: their size lane and the overall sizes outside it. */
export const PATTERN_ROOM = 84;

/**
 * Fits the box into a `w` × `h` canvas: at most 85 % of either side, with `room` px around it
 * for the labels, so a size under the bottom edge never falls off the canvas.
 */
export function fitView(b: { minX: number; minY: number; maxX: number; maxY: number }, w: number, h: number, room = LABEL_ROOM): View {
  const bw = Math.max(b.maxX - b.minX, 20);
  const bh = Math.max(b.maxY - b.minY, 20);
  const k = Math.min((w * 0.85) / bw, (w - 2 * room) / bw, (h * 0.85) / bh, (h - 2 * room) / bh);
  return { cx: (b.minX + b.maxX) / 2, cy: (b.minY + b.maxY) / 2, k: Math.max(k, 1e-3) };
}
