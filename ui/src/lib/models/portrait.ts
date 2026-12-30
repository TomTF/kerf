/** The picture of a whole model for its tile: its largest part, in greys that stand on every theme. */
import type { StudioPart } from '../cam/types';
import { corner, paint, reachOf, see } from './solid-picture';

const [W, H] = [420, 240];

/** A data URL; null without a part, or without a canvas (tests). */
export function portrait(parts: StudioPart[]): string | null {
  const [mesh] = parts.flatMap((p) => p.mesh ?? []).sort((a, b) => reachOf(b) - reachOf(a));
  if (!mesh || typeof document === 'undefined') return null;
  const eye = corner();
  const sheet = document.createElement('canvas');
  [sheet.width, sheet.height] = [W, H];
  const g = sheet.getContext('2d');
  if (!g) return null;
  g.putImageData(new ImageData(paint(see(mesh, eye, W, H, 10), eye, { lit: [214, 217, 222], shade: [92, 97, 105], edge: [20, 22, 25], chosen: [0, 0, 0] }, new Set()), W, H), 0, 0);
  return sheet.toDataURL();
}
