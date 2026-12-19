import { describe, expect, it } from 'vitest';
import type { ImportedPart } from '../cam/types';
import { looseEnds } from './hints';
import { edgeOf, enclosing, holePattern, holePlacement, helperCorner, looksLikeDiscs, partType, readHolePattern, reference, refOf } from './holes';
import { addEnt, addPoint, emptySketch, entity, removeEnt, repair } from './model';
import { cutSegments, loops } from './pattern';
import { buildDemo } from './samples';

/** A circle part as the CAM core returns it: moved to its box corner, `x`/`y` where it was. */
function disc(cx: number, cy: number, r: number): ImportedPart {
  const verts = [
    { x: 0, y: r, b: 1 },
    { x: 2 * r, y: r, b: 1 },
  ];
  return { shape: { outer: { verts }, holes: [] }, x: cx - r, y: cy - r };
}

describe('Nur Löcher', () => {
  it('reads the part type from the sketch', () => {
    const s = emptySketch();
    expect(partType(s)).toBe('part');
    buildDemo('holes', s);
    expect(partType(s)).toBe('holes');
  });

  it('asks about discs only for two or more separate shapes in "Teil mit Umriss"', () => {
    const s = emptySketch();
    const two = [disc(0, 0, 6), disc(50, 0, 6)];
    expect(looksLikeDiscs(s, two)).toBe(true);
    expect(looksLikeDiscs(s, [disc(0, 0, 6)])).toBe(false);
    const plate: ImportedPart = { shape: { outer: disc(0, 0, 50).shape.outer, holes: [disc(0, 0, 6).shape.outer] }, x: 0, y: 0 };
    expect(looksLikeDiscs(s, [plate, disc(200, 0, 6)])).toBe(false);
    expect(looksLikeDiscs({ ...s, holes: true }, two)).toBe(false);
    expect(looksLikeDiscs({ ...s, discs: true }, two)).toBe(false);
  });

  it('never cuts helper lines: no segment, no loose end, no shape', () => {
    const s = emptySketch();
    buildDemo('holes', s);
    const helpers = s.ents.filter((e) => e.kind === 'line');
    expect(helpers).toHaveLength(2);
    // 4 holes, each as two half arcs.
    expect(cutSegments(s)).toHaveLength(8);
    expect(looseEnds(s)).toEqual({ pts: [], ents: [] });
    expect(loops(s).every((l) => l.closed)).toBe(true);
  });

  it('finds an outline drawn around the holes: cut as a hole it would cut the part out', () => {
    const s = emptySketch();
    buildDemo('holes', s);
    expect(enclosing(s)).toEqual([]);
    // A rectangle around the holes, of four cut lines.
    const c = [addPoint(s, -10, -10), addPoint(s, 230, -10), addPoint(s, 230, 60), addPoint(s, -10, 60)];
    const ids = c.map((a, i) => addEnt(s, { kind: 'line', a, b: c[(i + 1) % 4]! }));
    expect(enclosing(s)).toEqual([{ ents: ids, lines: true }]);
    // As helper lines it is no shape any more.
    for (const id of ids) {
      const e = entity(s, id);
      if (e?.kind === 'line') e.help = true;
    }
    expect(enclosing(s)).toEqual([]);
  });

  it('takes the corner of the helper lines as the reference, labels their edges', () => {
    const s = emptySketch();
    buildDemo('holes', s);
    const ref = reference(s);
    expect(ref).toMatchObject({ x: 0, y: 0, how: 'corner' });
    expect(helperCorner(s)).toBe(ref!.pt);
    const [front, left] = s.ents.filter((e) => e.kind === 'line');
    expect(edgeOf(s, front!, ref)).toBe('front');
    expect(edgeOf(s, left!, ref)).toBe('left');
  });

  it('has no reference with one helper line, until a point is chosen', () => {
    const s = emptySketch();
    buildDemo('noref', s);
    expect(reference(s)).toBeNull();
    const c = s.ents.find((e) => e.kind === 'circle')!;
    s.ref = refOf(s, c);
    expect(reference(s)).toMatchObject({ x: 25, y: 20, how: 'centre' });
    // A line gives its end at the front left.
    const line = s.ents.find((e) => e.kind === 'line')!;
    expect(refOf(s, line)).toBe(line.kind === 'line' ? line.a : -1);
  });

  it('forgets a chosen reference whose point is gone', () => {
    const s = emptySketch();
    const c = addEnt(s, { kind: 'circle', c: addPoint(s, 10, 10), r: 5 });
    s.ref = refOf(s, entity(s, c)!);
    removeEnt(s, c);
    expect(s.ref).toBeUndefined();
    expect(repair({ ...emptySketch(), ref: 99 }).ref).toBeUndefined();
    expect(repair({ ...emptySketch(), holes: 'yes' as unknown as true }).holes).toBeUndefined();
  });

  it('makes the pattern around the reference: the program zero is the reference point', () => {
    const s = emptySketch();
    buildDemo('holes', s);
    const parts = [0, 1, 2, 3].map((i) => disc(25 + 50 * i, 20, 6));
    const p = holePattern('Lochbild', s, parts)!;
    expect(p.shape.holes).toHaveLength(4);
    // The first hole's leftmost point lies 25 − 6 from the reference.
    expect(Math.min(...p.shape.holes[0]!.verts.map((v) => v.x))).toBeCloseTo(19);
    expect(p.help).toEqual([
      [0, 0, 210, 0],
      [0, 45, 0, 0],
    ]);
    const pl = holePlacement(p);
    // The box starts at the reference: the planner keeps every hole where it is.
    expect([pl.x, pl.y]).toEqual([0, 0]);
    expect(readHolePattern(JSON.parse(JSON.stringify(p)))).toEqual(p);
    expect(readHolePattern({ ...p, shape: { ...p.shape, holes: [] } })).toBeNull();
  });

  it('keeps the box corner where it lies to a reference inside the drawing', () => {
    const s = emptySketch();
    const c = addEnt(s, { kind: 'circle', c: addPoint(s, 100, 100), r: 6 });
    s.ref = refOf(s, entity(s, c)!);
    const p = holePattern('x', s, [disc(100, 100, 6), disc(40, 100, 6)])!;
    const pl = holePlacement(p);
    expect([pl.x, pl.y]).toEqual([-66, -6]);
  });

  it('has no pattern without a reference', () => {
    const s = emptySketch();
    buildDemo('noref', s);
    expect(holePattern('x', s, [disc(25, 20, 6)])).toBeNull();
  });
});
