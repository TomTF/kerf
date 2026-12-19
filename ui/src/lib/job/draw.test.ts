import { describe, expect, it } from 'vitest';
import { headAt, labelSpot, outsideSpot } from './draw';
import { readProgram } from './program';

describe('note outside the travel', () => {
  it('goes into the widest strip beside the table', () => {
    // Table on the right half of a 400 × 300 canvas: the left strip holds the note.
    expect(outsideSpot(400, 300, { x: 200, y: 0, w: 200, h: 300 })).toEqual({ x: 100, y: 150 });
    // Table at the bottom: the strip above.
    expect(outsideSpot(400, 300, { x: 0, y: 100, w: 400, h: 200 })).toEqual({ x: 200, y: 50 });
    // Never below the table: the legend sits there.
    expect(outsideSpot(400, 300, { x: 0, y: 0, w: 400, h: 200 })).toBeNull();
  });

  it('leaves it out when no strip is large enough', () => {
    expect(outsideSpot(400, 300, { x: 20, y: 10, w: 360, h: 280 })).toBeNull();
    expect(outsideSpot(400, 300, { x: -50, y: -50, w: 500, h: 400 })).toBeNull();
  });
});

describe('label beside a point', () => {
  const size = { w: 80, h: 22 };

  it('sits above right of the point', () => {
    expect(labelSpot({ x: 100, y: 100 }, size, 400, 300)).toEqual({ x: 110, y: 68, w: 80, h: 22 });
  });

  it('flips to the other side at the right and top edge, and stays on the canvas', () => {
    expect(labelSpot({ x: 380, y: 10 }, size, 400, 300)).toEqual({ x: 290, y: 20, w: 80, h: 22 });
    expect(labelSpot({ x: 50, y: 295 }, size, 70, 300)).toEqual({ x: 2, y: 263, w: 80, h: 22 });
  });
});

describe('headAt', () => {
  const circle = (x: number) => [
    `G0 X${x - 10} Y0`,
    'G38.2 Z-20 F300',
    'G10 L20 Z0',
    'G0 Z3.8',
    'M3 S1000',
    'G4 P0.5',
    'G1 Z1.5 F2000',
    `G1 X${x} F3000`,
    `G2 X${x} Y0 I0 J10`,
    'M5',
    'G0 Z15',
  ];
  const p = readProgram(['G21 G90', ...circle(20), ...circle(60), ...circle(100), 'M30'].join('\n'));

  it('stays at the current circle during pierce dwell and probing, never jumps to the next or last one', () => {
    for (const ct of p.contours) {
      const t = ct.t0 + 0.25; // in the pierce dwell, before the first move of this contour
      const at = headAt(p, t);
      expect(at[0]).toBeLessThan(ct.pierce[0] + 11);
      expect(at[0]).toBeGreaterThan(ct.pierce[0] - 11);
    }
  });

  it('never moves backwards along X while playing through the pauses', () => {
    let prev = -Infinity;
    for (let t = 0; t <= p.duration; t += 0.05) {
      const x = headAt(p, t)[0];
      expect(x).toBeGreaterThanOrEqual(prev - 11); // circle radius: X varies at most 10 around its centre
      prev = Math.max(prev, x - 11);
    }
  });
});
