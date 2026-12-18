import { describe, expect, it } from 'vitest';
import { fitView, LABEL_ROOM, PATTERN_ROOM } from './view';

describe('fitting the sketch view', () => {
  const box = { minX: 0, minY: 0, maxX: 160, maxY: 90 };
  /** Screen y (px from the top) of a world y. */
  const sy = (v: { cy: number; k: number }, h: number, y: number) => h / 2 - (y - v.cy) * v.k;

  it('keeps room for the labels above and below (1280 × 720 canvas)', () => {
    const w = 786;
    const h = 358;
    for (const room of [LABEL_ROOM, PATTERN_ROOM]) {
      const v = fitView(box, w, h, room);
      expect(sy(v, h, 0)).toBeLessThanOrEqual(h - room + 1e-9);
      expect(sy(v, h, 90)).toBeGreaterThanOrEqual(room - 1e-9);
    }
  });

  it('lets a round part fill most of a low canvas (flange ⌀ 350 at 1280 × 720)', () => {
    const v = fitView({ minX: -175, minY: -175, maxX: 175, maxY: 175 }, 786, 358, LABEL_ROOM);
    expect(350 * v.k).toBeGreaterThan(0.75 * 358);
  });

  it('still uses most of a tall canvas', () => {
    const v = fitView(box, 800, 800);
    expect(160 * v.k).toBeCloseTo(680);
  });
});
