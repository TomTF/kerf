import { describe, expect, it } from 'vitest';
import { sheetBreaks } from './sheet-view-box';

describe('break lines where the sheet runs out of the picture', () => {
  const view = { x: 0, y: 0, w: 400, h: 300 };
  it('none when the whole sheet is inside', () => {
    expect(sheetBreaks(view, { x: 20, y: 20, w: 300, h: 200 }, 1)).toEqual([]);
  });
  it('one at the top when the sheet goes on behind', () => {
    const b = sheetBreaks(view, { x: 20, y: -500, w: 300, h: 780 }, 1);
    expect(b).toHaveLength(1);
    // Straight, with one kink in the middle, 12 px inside the picture.
    expect(b[0]!.line[0]).toEqual([19, 12]);
    expect(b[0]!.line.at(-1)).toEqual([321, 12]);
    expect(Math.min(...b[0]!.line.map((p) => p[1]))).toBeLessThan(12);
  });
  it('top and right meet at their corner, neither runs past the other', () => {
    const b = sheetBreaks(view, { x: 20, y: -500, w: 900, h: 780 }, 1);
    expect(b).toHaveLength(2);
    const top = b[0]!;
    const right = b[1]!;
    expect(top.line.at(-1)![0]).toBe(388);
    expect(right.line[0]![1]).toBe(12);
    // The corner beyond both is hidden.
    expect(top.cover.some(([x, y]) => x > 400 && y < 0)).toBe(true);
  });
});
