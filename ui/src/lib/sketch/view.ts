/** The sketch canvas view: centre (mm) and scale (px per mm). */
export interface View {
  cx: number;
  cy: number;
  k: number;
}

/** Room kept free at the bottom of the canvas for the hint line ("Startpunkt antippen · Raster"). */
export const HINT_BAND = 36;
/** Room around the drawing for its size labels (px). */
export const LABEL_ROOM = 36;

/**
 * Fits the box into a `w` × `h` canvas: at most 80 % of either side, with room for the size
 * labels around it, and above the hint line, so a label under the bottom edge never sits on it.
 */
export function fitView(b: { minX: number; minY: number; maxX: number; maxY: number }, w: number, h: number): View {
  const bw = Math.max(b.maxX - b.minX, 20);
  const bh = Math.max(b.maxY - b.minY, 20);
  const usableH = Math.max(h - HINT_BAND, h * 0.5);
  const k = Math.min((w * 0.8) / bw, (w - 2 * LABEL_ROOM) / bw, (usableH * 0.8) / bh, (usableH - 2 * LABEL_ROOM) / bh);
  // Centre in the area above the band: the centre moves up by half the band.
  const lift = (h - usableH) / 2 / k;
  return { cx: (b.minX + b.maxX) / 2, cy: (b.minY + b.maxY) / 2 - lift, k: Math.max(k, 1e-3) };
}
