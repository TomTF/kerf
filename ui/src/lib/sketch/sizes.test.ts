import { afterEach, describe, expect, it } from 'vitest';
import { addCon, addEnt, addPoint, emptySketch, repair, type Sketch } from './model';
import { places, unchecked } from './sizes';
import { sketch } from './sketch.svelte';
import { walk } from './walk.svelte';

/** Two round holes held equal, a third one repeated in a row; every size from a photo. */
function holes(): { s: Sketch; a: number; b: number; c: number } {
  const s = emptySketch();
  const at = (x: number, r: number) => addEnt(s, { kind: 'circle', c: addPoint(s, x, 0), r });
  const [a, b, c] = [at(0, 7), at(40, 7), at(80, 4)];
  addCon(s, { kind: 'radius', e: a, value: 7, from: 'photo' });
  addCon(s, { kind: 'equal', e: a, f: b });
  addCon(s, { kind: 'distance', e: a, f: b, value: 40, side: 1, from: 'photo' });
  s.pats.push({ id: s.next++, of: [c], skip: [], kind: 'row', dir: 'x', sign: 1, n: 3, spread: 'step', step: 20, edge: 0, from: ['step'] });
  return { s, a, b, c };
}
afterEach(() => {
  walk.leave();
  sketch.load(emptySketch());
});

describe('sizes from a photo', () => {
  it('are asked for one after the other, each with its elements; confirmed, typed or skipped', () => {
    const { s, a, b, c } = holes();
    sketch.load(s);
    walk.start();
    walk.show();
    expect([walk.number, walk.total, walk.at?.name, walk.at?.value]).toEqual([1, 3, 'diameter', 14]);
    expect(sketch.sel).toEqual([a]);
    walk.confirm();
    expect([walk.number, walk.at?.name, walk.at?.ids]).toEqual([2, 'centres', [a, b]]);
    expect(walk.enter(41)).toBe(true);
    expect(sketch.s.cons.find((x) => x.kind === 'distance')).toMatchObject({ value: 41 });
    walk.show();
    expect([walk.at?.field, sketch.sel]).toEqual(['step', [c]]);
    walk.skip();
    expect(walk.at).toBe(null);
    // Skipped is not checked.
    expect(unchecked(sketch.s).map((z) => z.field)).toEqual(['step']);
  });

  it('one that is typed is the operator\'s own, also through an element held equal', () => {
    const { s, b, a } = holes();
    sketch.load(s);
    expect(places(sketch.s, b)).toBe(2);
    expect(sketch.setSize(b, 'radius', 8)).toBe(true);
    expect(sketch.s.cons.filter((x) => x.kind === 'radius')).toEqual([expect.objectContaining({ e: a, value: 8 })]);
    expect(unchecked(sketch.s).map((z) => z.field)).toEqual(['distance', 'step']);
    sketch.setPattern(sketch.s.pats[0]!.id, { n: 4 });
    expect(unchecked(sketch.s)).toHaveLength(2);
    sketch.setPattern(sketch.s.pats[0]!.id, { step: 25 });
    expect(unchecked(sketch.s).map((z) => z.field)).toEqual(['distance']);
    sketch.undo();
    expect(unchecked(sketch.s)).toHaveLength(2);
  });

  it('keeps the mark when stored, and drops one that makes no sense', () => {
    const { s } = holes();
    const back = repair(JSON.parse(JSON.stringify(s)) as Sketch);
    expect(unchecked(back)).toHaveLength(3);
    (back.cons[0] as { from: string }).from = 'guess';
    (back.cons[1] as { from: string }).from = 'photo';
    (back.pats[0] as { from: unknown }).from = ['step', 'x'];
    expect(unchecked(repair(back)).map((z) => z.field)).toEqual(['distance', 'step']);
  });
});
