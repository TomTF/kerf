import { describe, expect, it } from 'vitest';
import { fitView, HINT_BAND, LABEL_ROOM } from './view';

describe('fitting the sketch view', () => {
  const box = { minX: 0, minY: 0, maxX: 160, maxY: 90 };
  /** Screen y (px from the top) of a world y. */
  const sy = (v: { cy: number; k: number }, h: number, y: number) => h / 2 - (y - v.cy) * v.k;

  it('keeps the label under the bottom edge clear of the hint line (1280 × 720 canvas)', () => {
    const w = 786;
    const h = 358;
    const v = fitView(box, w, h);
    const bottom = sy(v, h, 0);
    // The size label sits about 16 px under the edge and is about 18 px high.
    expect(bottom + 16 + 9).toBeLessThanOrEqual(h - HINT_BAND);
    expect(sy(v, h, 90)).toBeGreaterThanOrEqual(LABEL_ROOM - 1);
  });

  it('still uses most of a tall canvas', () => {
    const v = fitView(box, 800, 800);
    expect(160 * v.k).toBeCloseTo(640);
  });
});
