import { describe, expect, it } from 'vitest';
import { addEnt, addPoint, emptySketch } from './model';
import { dimTap } from './dim';

/** A plate 100 × 50 (bottom, right, top, left) with a hole and an arc. */
function sketch() {
  const s = emptySketch();
  const p = [addPoint(s, 0, 0), addPoint(s, 100, 0), addPoint(s, 100, 50), addPoint(s, 0, 50)];
  const [bottom, right, top, left] = p.map((a, i) => addEnt(s, { kind: 'line', a, b: p[(i + 1) % 4]! })) as [number, number, number, number];
  const hole = addEnt(s, { kind: 'circle', c: addPoint(s, 30, 25), r: 5 });
  const arc = addEnt(s, { kind: 'arc', c: addPoint(s, 70, 25), a: addPoint(s, 75, 25), b: addPoint(s, 65, 25) });
  return { s, bottom, right, top, left, hole, arc };
}

describe('the tool "Bemaßen"', () => {
  it('chooses an element at the first tap and opens its own size at the second', () => {
    const { s, bottom, hole, arc } = sketch();
    const one = dimTap(s, null, bottom);
    expect(one).toEqual({ first: bottom, select: [bottom], open: null, none: false });
    expect(dimTap(s, bottom, bottom).open).toEqual({ ids: [bottom], field: 'length' });
    expect(dimTap(s, hole, hole).open).toEqual({ ids: [hole], field: 'diameter' });
    expect(dimTap(s, arc, arc).open).toEqual({ ids: [arc], field: 'radius' });
  });

  it('opens the size between two elements, without "Mehrere wählen"', () => {
    const { s, bottom, top, left, hole } = sketch();
    // Parallel lines and a hole to a line: a distance; two lines that meet: their angle.
    expect(dimTap(s, bottom, top)).toEqual({ first: null, select: [bottom, top], open: { ids: [bottom, top], field: 'distance' }, none: false });
    expect(dimTap(s, left, hole).open).toEqual({ ids: [left, hole], field: 'distance' });
    expect(dimTap(s, bottom, left).open).toEqual({ ids: [bottom, left], field: 'between' });
  });

  it('starts over on empty space and finds a size for any two elements', () => {
    const { s, bottom, arc } = sketch();
    expect(dimTap(s, bottom, null)).toEqual({ first: null, select: [], open: null, none: false });
    const lone = emptySketch();
    const a = addEnt(lone, { kind: 'line', a: addPoint(lone, 0, 0), b: addPoint(lone, 10, 0) });
    const b = addEnt(lone, { kind: 'line', a: addPoint(lone, 0, 5), b: addPoint(lone, 10, 8) });
    // Two lines that are neither parallel nor meeting still have an angle.
    expect(dimTap(lone, a, b).open?.field).toBe('between');
    // An element that is gone counts as empty space.
    expect(dimTap(s, 999, arc)).toMatchObject({ first: arc, open: null });
  });
});
