import { describe, expect, it } from 'vitest';
import { contourBox, freeSpot, inside, overlap, svgPath } from './layout';

const sheet = { w: 300, h: 200, margin: 10, gap: 10 };

describe('layout', () => {
  it('finds the next free spot to the right, then above', () => {
    const a = freeSpot(100, 50, [], sheet)!;
    expect(a).toEqual({ x: 10, y: 10 });
    const taken = [{ minX: 10, minY: 10, maxX: 110, maxY: 60 }];
    expect(freeSpot(100, 50, taken, sheet)).toEqual({ x: 120, y: 10 });
    expect(freeSpot(200, 50, taken, sheet)).toEqual({ x: 10, y: 70 });
    expect(freeSpot(400, 50, [], sheet)).toBeNull();
  });

  it('boxes include arcs', () => {
    // Half circle from (10,0) to (-10,0), counter-clockwise: reaches y = 10.
    const b = contourBox({ verts: [{ x: 10, y: 0, b: 1 }, { x: -10, y: 0, b: 1 }] });
    expect(b.maxY).toBeCloseTo(10, 0);
    expect(b.minY).toBeCloseTo(-10, 0);
    expect(overlap(b, { minX: 15, minY: 0, maxX: 20, maxY: 5 }, 6)).toBe(true);
    expect(overlap(b, { minX: 15, minY: 0, maxX: 20, maxY: 5 }, 4)).toBe(false);
    expect(inside(b, { w: 10, h: 10, margin: 0, gap: 0 })).toBe(false);
  });

  it('writes lines and arcs', () => {
    expect(svgPath([{ x: 0, y: 0, b: 0 }, { x: 10, y: 0, b: 1 }])).toBe('M0 0L10 0A5 5 0 0 1 0 0Z');
    expect(svgPath([{ x: 0, y: 0, b: 0 }], { x: 3, y: 4 })).toBe('M0 0L3 4');
  });
});
