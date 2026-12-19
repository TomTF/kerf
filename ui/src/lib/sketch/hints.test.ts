import { describe, expect, it } from 'vitest';
import { addEnt, emptySketch, entity } from './model';
import { distanceSide, elementKind, hasSize, looseEnds, openOrder } from './hints';
import { buildDemo } from './samples';
import { freedom } from './solve';

describe('sketch hints', () => {
  it('names a held line by its direction and knows which elements still lack a size', () => {
    const s = emptySketch();
    const v = buildDemo('gusset', s);
    const up = entity(s, v.sel[0]!)!;
    const slant = s.ents[2]!;
    expect(elementKind(s, up)).toBe('vertical');
    expect(elementKind(s, s.ents[0]!)).toBe('horizontal');
    expect(elementKind(s, slant)).toBe('line');
    expect(hasSize(s, up)).toBe(false);
    expect(hasSize(s, s.ents[0]!)).toBe(true);
  });

  it('points at the upright before the slanted line that follows from it', () => {
    const s = emptySketch();
    const v = buildDemo('gusset', s);
    const { free } = freedom(s);
    expect(free).toContain(s.ents[2]!.id);
    expect(openOrder(s, free)[0]).toBe(v.sel[0]);
  });

  it('never asks for the length of a helper line: it only carries the distances', () => {
    const s = emptySketch();
    buildDemo('gusset', s);
    const line = s.ents[0]!;
    const help = addEnt(s, { kind: 'line', a: (line as { a: number }).a, b: (line as { b: number }).b, help: true });
    const order = openOrder(s, [help, ...s.ents.map((e) => e.id)]);
    expect(order).not.toContain(help);
    expect(order).toContain(line.id);
  });

  it('finds the two loose ends of an open outline, and none once it is closed', () => {
    const s = emptySketch();
    buildDemo('gap', s);
    const ends = looseEnds(s);
    expect(ends.pts).toHaveLength(2);
    expect(ends.ents).toHaveLength(2);
    const [a, b] = ends.pts;
    addEnt(s, { kind: 'line', a: a!, b: b! });
    expect(looseEnds(s)).toEqual({ pts: [], ents: [] });
  });

  it('names the side a distance is measured from: von links, von unten', () => {
    const s = emptySketch();
    buildDemo('strip', s);
    const sides = s.cons.filter((c) => c.kind === 'distance').map((c) => distanceSide(s, c as Extract<typeof c, { kind: 'distance' }>));
    expect(sides).toEqual(['left', 'bottom']);
    const g = emptySketch();
    buildDemo('grid', g);
    expect(g.cons.filter((c) => c.kind === 'distance').map((c) => distanceSide(g, c as Extract<typeof c, { kind: 'distance' }>))).toEqual(['left', 'bottom']);
  });
});
