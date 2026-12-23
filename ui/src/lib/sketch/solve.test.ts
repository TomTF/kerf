import { describe, expect, it } from 'vitest';
import { addCon, addEnt, addPoint, between, emptySketch, gap, entity, length, slope, mergePoints, point, radius, repair, sweep, toSegments, type Sketch } from './model';
import { quickest } from '../quickest';
import { freedom, pieces, solve } from './solve';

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

  it('sees a line that runs smoothly into an arc at their shared point as settled', () => {
    // The rounded end of a lug: the point between line and arc must not count as free to slide.
    const s = emptySketch();
    const [a, b] = [addPoint(s, 0, 0), addPoint(s, 50, 0)];
    const c = addPoint(s, 50, 10);
    const end = addPoint(s, 60, 10);
    const l = addEnt(s, { kind: 'line', a, b });
    const arc = addEnt(s, { kind: 'arc', c, a: b, b: end });
    addCon(s, { kind: 'horizontal', e: l });
    addCon(s, { kind: 'length', e: l, value: 50 });
    addCon(s, { kind: 'radius', e: arc, value: 10 });
    const open = solve(s).free;
    addCon(s, { kind: 'tangent', e: l, f: arc });
    const r = solve(s);
    expect(r.ok).toBe(true);
    expect(r.free).toBe(open - 1);
    expect(point(s, c).x).toBeCloseTo(50, 6);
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

describe('freedom', () => {
  /** The rough rectangle squared by horizontal and vertical conditions. */
  function square() {
    const { s, lines } = rough();
    const [l0, l1, l2, l3] = lines as [number, number, number, number];
    addCon(s, { kind: 'horizontal', e: l0 });
    addCon(s, { kind: 'horizontal', e: l2 });
    addCon(s, { kind: 'vertical', e: l1 });
    addCon(s, { kind: 'vertical', e: l3 });
    return { s, l0, l1, l2, l3 };
  }

  it('finds every line of a rectangle without sizes free', () => {
    const { s, l0, l1, l2, l3 } = square();
    solve(s);
    expect(freedom(s)).toEqual({ open: 2, free: [l0, l1, l2, l3] });
  });

  it('finds nothing free once width and height are set', () => {
    const { s, l0, l1 } = square();
    addCon(s, { kind: 'length', e: l0, value: 120 });
    addCon(s, { kind: 'length', e: l1, value: 60 });
    solve(s);
    expect(freedom(s)).toEqual({ open: 0, free: [] });
  });

  it('with only the width set, finds the lines the open height moves', () => {
    const { s, l0, l1, l2, l3 } = square();
    addCon(s, { kind: 'length', e: l0, value: 120 });
    solve(s);
    // The first line holds the sketch in place: its length is set, so it is defined.
    expect(freedom(s)).toEqual({ open: 1, free: [l1, l2, l3] });
  });

  it('finds a circle beside a defined rectangle free until it is placed and sized', () => {
    const { s, l0, l1, l3 } = square();
    addCon(s, { kind: 'length', e: l0, value: 120 });
    addCon(s, { kind: 'length', e: l1, value: 60 });
    const hole = addEnt(s, { kind: 'circle', c: addPoint(s, 30, 30), r: 8 });
    solve(s);
    // Radius and both coordinates of the centre.
    expect(freedom(s)).toEqual({ open: 3, free: [hole] });
    addCon(s, { kind: 'radius', e: hole, value: 10 });
    addCon(s, { kind: 'tangent', e: l0, f: hole });
    addCon(s, { kind: 'tangent', e: l3, f: hole });
    solve(s);
    expect(freedom(s)).toEqual({ open: 0, free: [] });
  });

  it('counts the turn of the whole sketch only while nothing fixes it', () => {
    const s = emptySketch();
    const line = addEnt(s, { kind: 'line', a: addPoint(s, 0, 0), b: addPoint(s, 50, 20) });
    // Free to turn: a length is all it needs.
    addCon(s, { kind: 'length', e: line, value: 60 });
    solve(s);
    expect(freedom(s)).toEqual({ open: 0, free: [] });
    // An angle fixes the turn, so the length is what is open.
    s.cons = [];
    addCon(s, { kind: 'angle', e: line, value: 30, side: 1 });
    solve(s);
    expect(freedom(s)).toEqual({ open: 1, free: [line] });
  });

  it('counts a lone circle by its radius only', () => {
    const s = emptySketch();
    const c = addEnt(s, { kind: 'circle', c: addPoint(s, 10, 10), r: 5 });
    expect(freedom(s)).toEqual({ open: 1, free: [c] });
    addCon(s, { kind: 'radius', e: c, value: 6 });
    solve(s);
    expect(freedom(s)).toEqual({ open: 0, free: [] });
  });
});

describe('freedom of helper lines', () => {
  it('never asks for the length of a helper line, but for a hole that is not placed', () => {
    const s = emptySketch();
    const o = addPoint(s, 0, 0);
    const x = addPoint(s, 200, 0);
    const y = addPoint(s, 0, 100);
    const front = addEnt(s, { kind: 'line', a: o, b: x, help: true });
    const left = addEnt(s, { kind: 'line', a: o, b: y, help: true });
    addCon(s, { kind: 'horizontal', e: front });
    addCon(s, { kind: 'vertical', e: left });
    expect(freedom(s)).toEqual({ open: 0, free: [] });
    // A hole with no sizes is still open; the helper lines stay held.
    const c = addPoint(s, 50, 50);
    const hole = addEnt(s, { kind: 'circle', c, r: 5 });
    const f = freedom(s);
    expect(f.free).toEqual([hole]);
    expect(f.free).not.toContain(front);
  });
});

describe('distance', () => {
  /** A 120 × 60 rectangle, fully sized, from (0, 0). */
  function plate() {
    const s = emptySketch();
    const p = [addPoint(s, 0, 0), addPoint(s, 120, 0), addPoint(s, 120, 60), addPoint(s, 0, 60)];
    const [bottom, right, top, left] = p.map((a, i) => addEnt(s, { kind: 'line', a, b: p[(i + 1) % 4]! })) as [number, number, number, number];
    addCon(s, { kind: 'horizontal', e: bottom });
    addCon(s, { kind: 'horizontal', e: top });
    addCon(s, { kind: 'vertical', e: right });
    addCon(s, { kind: 'vertical', e: left });
    addCon(s, { kind: 'length', e: bottom, value: 120 });
    addCon(s, { kind: 'length', e: left, value: 60 });
    return { s, bottom, right, top, left };
  }
  const ent = (s: Sketch, id: number) => entity(s, id)!;

  it('places a hole by its distances from two sides: the plate is then fully defined', () => {
    const { s, bottom, left } = plate();
    const hole = addEnt(s, { kind: 'circle', c: addPoint(s, 33, 21), r: 7 });
    addCon(s, { kind: 'radius', e: hole, value: 8 });
    expect(gap(s, ent(s, bottom), ent(s, hole))).toMatchObject({ kind: 'centre-line', value: 21, side: 1 });
    addCon(s, { kind: 'distance', e: bottom, f: hole, value: 25, side: 1 });
    // The left side runs downwards: the inside is on its left too.
    addCon(s, { kind: 'distance', e: hole, f: left, value: 40, side: gap(s, ent(s, hole), ent(s, left))!.side });
    expect(solve(s).ok).toBe(true);
    const c = point(s, (ent(s, hole) as { c: number }).c);
    const corner = point(s, (ent(s, bottom) as { a: number }).a);
    expect(c.x - corner.x).toBeCloseTo(40, 6);
    expect(c.y - corner.y).toBeCloseTo(25, 6);
    expect(freedom(s)).toEqual({ open: 0, free: [] });
  });

  it('keeps the centres of two rounds apart', () => {
    const s = emptySketch();
    const a = addEnt(s, { kind: 'circle', c: addPoint(s, 0, 0), r: 5 });
    const b = addEnt(s, { kind: 'circle', c: addPoint(s, 30, 10), r: 5 });
    expect(gap(s, ent(s, a), ent(s, b))!.kind).toBe('centres');
    addCon(s, { kind: 'distance', e: a, f: b, value: 50, side: 1 });
    expect(solve(s).ok).toBe(true);
    expect(gap(s, ent(s, a), ent(s, b))!.value).toBeCloseTo(50, 6);
  });

  it('sets the distance between parallel lines, and offers none for lines that are not', () => {
    const { s, bottom, top, left } = plate();
    s.cons = s.cons.filter((c) => !(c.kind === 'length' && c.e === left));
    expect(gap(s, ent(s, bottom), ent(s, left))).toBeNull();
    const g = gap(s, ent(s, bottom), ent(s, top))!;
    expect(g).toMatchObject({ kind: 'lines', value: 60 });
    addCon(s, { kind: 'distance', e: bottom, f: top, value: 45, side: g.side });
    expect(solve(s).ok).toBe(true);
    expect(gap(s, ent(s, bottom), ent(s, top))!.value).toBeCloseTo(45, 6);
    expect(freedom(s)).toEqual({ open: 0, free: [] });
  });

  it('keeps the side: the centre does not jump across the line', () => {
    const { s, bottom } = plate();
    const hole = addEnt(s, { kind: 'circle', c: addPoint(s, 60, 2), r: 1 });
    addCon(s, { kind: 'distance', e: bottom, f: hole, value: 10, side: 1 });
    expect(solve(s).ok).toBe(true);
    const y0 = point(s, (ent(s, bottom) as { a: number }).a).y;
    expect(point(s, (ent(s, hole) as { c: number }).c).y - y0).toBeCloseTo(10, 6);
  });
});

describe('separate pieces', () => {
  it('holds each piece on its own: a sized rectangle and a sized circle beside it are fully defined', () => {
    const s = emptySketch();
    const p = [addPoint(s, 0, 0), addPoint(s, 50, 0), addPoint(s, 50, 30), addPoint(s, 0, 30)];
    const l = p.map((a, i) => addEnt(s, { kind: 'line', a, b: p[(i + 1) % 4]! }));
    addCon(s, { kind: 'horizontal', e: l[0]! });
    addCon(s, { kind: 'horizontal', e: l[2]! });
    addCon(s, { kind: 'vertical', e: l[1]! });
    addCon(s, { kind: 'vertical', e: l[3]! });
    addCon(s, { kind: 'length', e: l[0]!, value: 50 });
    addCon(s, { kind: 'length', e: l[1]!, value: 30 });
    const c = addEnt(s, { kind: 'circle', c: addPoint(s, 90, 15), r: 10 });
    addCon(s, { kind: 'radius', e: c, value: 10 });
    expect(pieces(s)).toHaveLength(2);
    expect(freedom(s)).toEqual({ open: 0, free: [] });
    // A line beside them turns on its own: its length is all it needs.
    const k = addEnt(s, { kind: 'line', a: addPoint(s, 0, 60), b: addPoint(s, 40, 80) });
    expect(freedom(s)).toEqual({ open: 1, free: [k] });
    addCon(s, { kind: 'length', e: k, value: 40 });
    solve(s);
    expect(freedom(s)).toEqual({ open: 0, free: [] });
  });

  it('ties a hole to the outline around it', () => {
    const s = emptySketch();
    const p = [addPoint(s, 0, 0), addPoint(s, 50, 0), addPoint(s, 50, 30), addPoint(s, 0, 30)];
    p.forEach((a, i) => addEnt(s, { kind: 'line', a, b: p[(i + 1) % 4]! }));
    addEnt(s, { kind: 'circle', c: addPoint(s, 20, 15), r: 5 });
    expect(pieces(s)).toHaveLength(1);
  });

  /** An L of 100 × 80, legs 30 wide, the notch at the top right. */
  function ell(s: Sketch) {
    const xy = [
      [0, 0],
      [100, 0],
      [100, 30],
      [30, 30],
      [30, 80],
      [0, 80],
    ];
    const p = xy.map(([x, y]) => addPoint(s, x!, y!));
    return p.map((a, i) => addEnt(s, { kind: 'line', a, b: p[(i + 1) % p.length]! }));
  }

  it('does not take a piece in the notch of an L for a hole', () => {
    const s = emptySketch();
    ell(s);
    addEnt(s, { kind: 'circle', c: addPoint(s, 65, 55), r: 10 });
    expect(pieces(s)).toHaveLength(2);
    // In a leg it is a hole.
    addEnt(s, { kind: 'circle', c: addPoint(s, 15, 60), r: 8 });
    expect(pieces(s)).toHaveLength(2);
  });

  it('follows arcs: a piece beyond a rounded corner is outside, one within the round is inside', () => {
    const s = emptySketch();
    // A 60 × 60 plate whose top right corner is a quarter circle of radius 60 around (0, 0).
    const o = addPoint(s, 0, 0);
    const a = addPoint(s, 60, 0);
    const b = addPoint(s, 0, 60);
    addEnt(s, { kind: 'line', a: o, b: a });
    addEnt(s, { kind: 'arc', c: o, a, b });
    addEnt(s, { kind: 'line', a: b, b: o });
    // In the box, beyond the arc.
    addEnt(s, { kind: 'circle', c: addPoint(s, 52, 52), r: 4 });
    expect(pieces(s)).toHaveLength(2);
    addEnt(s, { kind: 'circle', c: addPoint(s, 30, 30), r: 4 });
    expect(pieces(s)).toHaveLength(2);
  });

  it('while the outline is open, inside its box is enough', () => {
    const s = emptySketch();
    const lines = ell(s);
    s.ents = s.ents.filter((e) => e.id !== lines.at(-1));
    addEnt(s, { kind: 'circle', c: addPoint(s, 65, 55), r: 10 });
    expect(pieces(s)).toHaveLength(1);
  });
});

describe('freedom, numbers', () => {
  it('stays right far from the origin with a short line', () => {
    const s = emptySketch();
    const x = 3000;
    const p = [addPoint(s, x, x), addPoint(s, x + 400, x), addPoint(s, x + 400, x + 2), addPoint(s, x, x + 2)];
    const l = p.map((a, i) => addEnt(s, { kind: 'line', a, b: p[(i + 1) % 4]! }));
    addCon(s, { kind: 'horizontal', e: l[0]! });
    addCon(s, { kind: 'horizontal', e: l[2]! });
    addCon(s, { kind: 'vertical', e: l[1]! });
    addCon(s, { kind: 'vertical', e: l[3]! });
    expect(freedom(s)).toEqual({ open: 2, free: l });
    addCon(s, { kind: 'length', e: l[0]!, value: 400 });
    expect(freedom(s)).toEqual({ open: 1, free: [l[1], l[2], l[3]] });
    addCon(s, { kind: 'length', e: l[1]!, value: 2 });
    expect(freedom(s)).toEqual({ open: 0, free: [] });
  });

  it('stays right for a turned part far from the origin', () => {
    const s = emptySketch();
    const [c, d] = [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)];
    const at = (u: number, v: number) => addPoint(s, 3000 + u * c - v * d, 2900 + u * d + v * c);
    const p = [at(0, 0), at(400, 0), at(400, 2), at(0, 2)];
    const l = p.map((a, i) => addEnt(s, { kind: 'line', a, b: p[(i + 1) % 4]! }));
    addCon(s, { kind: 'length', e: l[0]!, value: 400 });
    addCon(s, { kind: 'length', e: l[1]!, value: 2 });
    addCon(s, { kind: 'perpendicular', e: l[0]!, f: l[1]! });
    addCon(s, { kind: 'perpendicular', e: l[1]!, f: l[2]! });
    addCon(s, { kind: 'perpendicular', e: l[2]!, f: l[3]! });
    // Free to turn as a whole: nothing open.
    expect(freedom(s)).toEqual({ open: 0, free: [] });
    // Held by its angle instead, still nothing open; without the short side's length, that is open.
    addCon(s, { kind: 'angle', e: l[0]!, value: 30, side: 1 });
    expect(solve(s).ok).toBe(true);
    expect(freedom(s)).toEqual({ open: 0, free: [] });
    s.cons = s.cons.filter((k) => !(k.kind === 'length' && k.e === l[1]));
    expect(freedom(s)).toEqual({ open: 1, free: [l[1], l[2], l[3]] });
  });

  it('is quick for 200 entities', () => {
    const s = emptySketch();
    for (let k = 0; k < 50; k++) {
      const x = (k % 10) * 120;
      const y = Math.floor(k / 10) * 80;
      const p = [addPoint(s, x, y), addPoint(s, x + 100, y), addPoint(s, x + 100, y + 60), addPoint(s, x, y + 60)];
      const l = p.map((a, i) => addEnt(s, { kind: 'line', a, b: p[(i + 1) % 4]! }));
      addCon(s, { kind: 'horizontal', e: l[0]! });
      addCon(s, { kind: 'horizontal', e: l[2]! });
      addCon(s, { kind: 'vertical', e: l[1]! });
      addCon(s, { kind: 'vertical', e: l[3]! });
      addCon(s, { kind: 'length', e: l[0]!, value: 100 });
      addCon(s, { kind: 'length', e: l[1]!, value: 60 });
    }
    expect(s.ents).toHaveLength(200);
    expect(freedom(s)).toEqual({ open: 0, free: [] });
    expect(quickest(50, () => freedom(s))).toBeLessThan(50);
  });
});
