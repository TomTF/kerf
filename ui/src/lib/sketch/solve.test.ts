import { describe, expect, it } from 'vitest';
import { addCon, addEnt, addPoint, between, emptySketch, entity, length, slope, mergePoints, point, radius, repair, sweep, toSegments, type Sketch } from './model';
import { solve } from './solve';

/** A rough rectangle from four lines sharing their corners. */
function rough(): { s: Sketch; lines: number[] } {
  const s = emptySketch();
  const p = [addPoint(s, 0, 0), addPoint(s, 98, 3), addPoint(s, 101, 52), addPoint(s, -2, 49)];
  const lines = p.map((a, i) => addEnt(s, { kind: 'line', a, b: p[(i + 1) % 4]! }));
  return { s, lines };
}

describe('sketch solver', () => {
  it('squares a rough rectangle and gives it its sizes', () => {
    const { s, lines } = rough();
    const [l0, l1, l2, l3] = lines as [number, number, number, number];
    addCon(s, { kind: 'horizontal', e: l0 });
    addCon(s, { kind: 'horizontal', e: l2 });
    addCon(s, { kind: 'vertical', e: l1 });
    addCon(s, { kind: 'vertical', e: l3 });
    let r = solve(s);
    expect(r.ok).toBe(true);
    // Position and both sizes still open.
    expect(r.free).toBe(4);
    addCon(s, { kind: 'length', e: l0, value: 120 });
    addCon(s, { kind: 'length', e: l1, value: 60 });
    r = solve(s);
    expect(r.ok).toBe(true);
    expect(r.free).toBe(2);
    const line = s.ents.find((e) => e.id === l2)!;
    expect(length(s, line)).toBeCloseTo(120, 6);
    // It stayed near where it was drawn.
    expect(Math.abs(point(s, s.pts[0]!.id).x)).toBeLessThan(15);
  });

  it('makes a line touch a circle and two circles equal', () => {
    const s = emptySketch();
    const c1 = addEnt(s, { kind: 'circle', c: addPoint(s, 0, 0), r: 10 });
    const c2 = addEnt(s, { kind: 'circle', c: addPoint(s, 50, 0), r: 14 });
    const l = addEnt(s, { kind: 'line', a: addPoint(s, -10, 13), b: addPoint(s, 50, 16) });
    addCon(s, { kind: 'equal', e: c1, f: c2 });
    addCon(s, { kind: 'tangent', e: l, f: c1 });
    addCon(s, { kind: 'tangent', e: l, f: c2 });
    expect(solve(s).ok).toBe(true);
    const r1 = radius(s, s.ents.find((e) => e.id === c1)!);
    const r2 = radius(s, s.ents.find((e) => e.id === c2)!);
    expect(r1).toBeCloseTo(r2, 6);
  });

  it('reports conditions that contradict each other', () => {
    const s = emptySketch();
    const l = addEnt(s, { kind: 'line', a: addPoint(s, 0, 0), b: addPoint(s, 30, 5) });
    addCon(s, { kind: 'horizontal', e: l });
    addCon(s, { kind: 'vertical', e: l });
    addCon(s, { kind: 'length', e: l, value: 30 });
    expect(solve(s).ok).toBe(false);
  });

  it('keeps arc ends on one radius and writes bulges', () => {
    const s = emptySketch();
    const c = addPoint(s, 0, 0);
    const a = addPoint(s, 10, 0);
    const b = addPoint(s, 0, 12);
    const arc = addEnt(s, { kind: 'arc', c, a, b });
    addCon(s, { kind: 'radius', e: arc, value: 20 });
    expect(solve(s).ok).toBe(true);
    const e = s.ents[0]!;
    expect(radius(s, e)).toBeCloseTo(20, 6);
    const seg = toSegments(s)[0]!;
    // Counter-clockwise, less than half a turn: bulge between 0 and 1, matching the sweep.
    const sw = sweep(s, e as Extract<typeof e, { kind: 'arc' }>);
    expect(sw).toBeGreaterThan(0);
    expect(sw).toBeLessThan(Math.PI);
    expect(seg.b).toBeCloseTo(Math.tan(sw / 4), 9);
  });

  it('closes a shape when an end is dropped on another point', () => {
    const s = emptySketch();
    const p = [addPoint(s, 0, 0), addPoint(s, 50, 0), addPoint(s, 50, 30), addPoint(s, 0.5, 0.2)];
    for (let i = 0; i < 3; i++) addEnt(s, { kind: 'line', a: p[i]!, b: p[i + 1]! });
    addEnt(s, { kind: 'line', a: p[3]!, b: p[0]! });
    mergePoints(s, p[3]!, p[0]!);
    // The short closing line is gone, the chain ends on the start point.
    expect(s.ents).toHaveLength(3);
    expect(s.pts.map((q) => q.id)).not.toContain(p[3]);
    expect(s.ents.at(-1)).toMatchObject({ kind: 'line', b: p[0] });
  });

  it('drops what refers to missing points when loading', () => {
    const s = emptySketch();
    const l = addEnt(s, { kind: 'line', a: addPoint(s, 0, 0), b: 999 });
    addCon(s, { kind: 'horizontal', e: l });
    repair(s);
    expect(s.ents).toHaveLength(0);
    expect(s.cons).toHaveLength(0);
  });

  it('turns a line to an angle against the horizontal, keeping which way it rises', () => {
    const s = emptySketch();
    const l = addEnt(s, { kind: 'line', a: addPoint(s, 50, 0), b: addPoint(s, 0, 20) });
    const line = entity(s, l) as Extract<ReturnType<typeof entity>, { kind: 'line' }>;
    expect(slope(s, line).side).toBe(-1);
    addCon(s, { kind: 'angle', e: l, value: 30, side: -1 });
    addCon(s, { kind: 'length', e: l, value: 40 });
    expect(solve(s).ok).toBe(true);
    expect(slope(s, line).value).toBeCloseTo(30, 6);
    expect(slope(s, line).side).toBe(-1);
  });

  it('sets the angle at a corner of two lines', () => {
    const s = emptySketch();
    const p = [addPoint(s, 40, 2), addPoint(s, 0, 0), addPoint(s, 30, 25)];
    const e = addEnt(s, { kind: 'line', a: p[1]!, b: p[0]! });
    const f = addEnt(s, { kind: 'line', a: p[2]!, b: p[1]! });
    const E = entity(s, e) as Extract<ReturnType<typeof entity>, { kind: 'line' }>;
    const F = entity(s, f) as Extract<ReturnType<typeof entity>, { kind: 'line' }>;
    addCon(s, { kind: 'horizontal', e });
    addCon(s, { kind: 'between', e, f, value: 120, side: between(s, E, F).side });
    expect(solve(s).ok).toBe(true);
    // Measured at the shared corner, not between the lines as drawn.
    expect(between(s, E, F).value).toBeCloseTo(120, 6);
  });

  it('sets the opening of an arc', () => {
    const s = emptySketch();
    const c = addPoint(s, 0, 0);
    const a = addEnt(s, { kind: 'arc', c, a: addPoint(s, 20, 0), b: addPoint(s, 0, 20) });
    addCon(s, { kind: 'angle', e: a, value: 135, side: 1 });
    expect(solve(s).ok).toBe(true);
    expect(sweep(s, entity(s, a) as Extract<ReturnType<typeof entity>, { kind: 'arc' }>)).toBeCloseTo((135 * Math.PI) / 180, 6);
  });
});
