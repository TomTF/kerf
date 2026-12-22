import { describe, expect, it } from 'vitest';
import type { Contour, Shape } from './types';
import { quickest } from '../quickest';
import { thinWeb, webFor } from './web';

/** A round hole as two half circles (bulge 1). */
const hole = (x: number, y: number, d: number): Contour => ({ verts: [{ x: x - d / 2, y, b: 1 }, { x: x + d / 2, y, b: 1 }] });
const plate = (w: number, h: number, holes: Contour[]): Shape => ({
  outer: { verts: [{ x: 0, y: 0, b: 0 }, { x: w, y: 0, b: 0 }, { x: w, y: h, b: 0 }, { x: 0, y: h, b: 0 }] },
  holes,
});

describe('narrowest web', () => {
  it('needs at least 5 mm, and the sheet thickness on thick sheets', () => {
    expect(webFor(3)).toBe(5);
    expect(webFor(10)).toBe(10);
  });

  it('measures between holes and from a hole to the outline', () => {
    expect(thinWeb(plate(100, 50, [hole(20, 25, 10), hole(34, 25, 10)]), 5)).toBe(4);
    expect(thinWeb(plate(100, 50, [hole(20, 25, 10), hole(40, 25, 10)]), 5)).toBeNull();
    // 6 mm between: enough on 3 mm sheet, too narrow on 10 mm.
    const s = plate(100, 50, [hole(20, 25, 10), hole(36, 25, 10)]);
    expect(thinWeb(s, webFor(3))).toBeNull();
    expect(thinWeb(s, webFor(10))).toBe(6);
    expect(thinWeb(plate(100, 50, [hole(8, 25, 10)]), 5)).toBe(3);
  });

  it('measures arcs exactly: 4.9 mm is too narrow for 5 mm, 5 mm is not', () => {
    expect(thinWeb(plate(100, 50, [hole(20, 25, 10), hole(34.9, 25, 10)]), 5)).toBe(4.9);
    expect(thinWeb(plate(100, 50, [hole(20, 25, 10), hole(35, 25, 10)]), 5)).toBeNull();
    expect(thinWeb(plate(100, 50, [hole(9.9, 25, 10)]), 5)).toBe(4.9);
    // A slot 30 × 10 (two half circles and two lines), its round end 4.9 mm from the edge.
    const slot: Contour = {
      verts: [
        { x: 9.9, y: 30, b: 1 },
        { x: 9.9, y: 20, b: 0 },
        { x: 29.9, y: 20, b: 1 },
        { x: 29.9, y: 30, b: 0 },
      ],
    };
    expect(thinWeb(plate(100, 50, [slot]), 5)).toBe(4.9);
  });

  it('stays quick for a large perforated sheet', () => {
    const holes: Contour[] = [];
    for (let i = 0; i < 50; i++) for (let j = 0; j < 40; j++) holes.push(hole(10 + i * 12, 10 + j * 12, 6));
    const sheet = plate(620, 500, holes);
    expect(thinWeb(sheet, 8)).toBe(6);
    expect(quickest(500, () => thinWeb(sheet, 8))).toBeLessThan(500);
  });
});
