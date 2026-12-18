import { describe, expect, it } from 'vitest';
import { placeLabels } from './labels';

describe('cut order numbers', () => {
  it('puts a lone number above right of its point', () => {
    expect(placeLabels([[100, 100]], 12)).toEqual([{ n: 1, x: 104, y: 96, anchor: 'start' }]);
  });

  it('moves a number that would cover an earlier one instead of stacking them', () => {
    // Two pierces 8 apart across and 14 apart down, as "4" and "5" at 1280×720.
    const [a, b] = placeLabels([[228, 412], [220, 398]], 13);
    expect(a?.anchor).toBe('start');
    expect(b).toBeDefined();
    const box = (l: NonNullable<typeof a>, w: number) => {
      const x0 = l.anchor === 'start' ? l.x : l.x - w;
      return { x0, x1: x0 + w, y0: l.y - 13 * 0.8, y1: l.y };
    };
    const ra = box(a!, 13 * 0.62);
    const rb = box(b!, 13 * 0.62);
    expect(ra.x0 < rb.x1 && rb.x0 < ra.x1 && ra.y0 < rb.y1 && rb.y0 < ra.y1).toBe(false);
  });

  it('leaves a number out only when all four spots are taken', () => {
    const same = Array.from({ length: 5 }, () => [50, 50] as const);
    expect(placeLabels(same, 10).map((l) => l.n)).toEqual([1, 2, 3, 4]);
  });
});
