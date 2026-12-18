import { describe, expect, it } from 'vitest';
import { outsideSpot } from './draw';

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
