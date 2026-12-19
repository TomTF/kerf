import { describe, expect, it } from 'vitest';
import { emptySketch, repair } from './model';
import { check, expand, total } from './pattern';
import { buildDemo, DEMOS } from './samples';
import { freedom, solve } from './solve';

function built(name: (typeof DEMOS)[number]) {
  const s = emptySketch();
  const view = buildDemo(name, s);
  expect(solve(s, { count: false }).ok).toBe(true);
  // Loading repairs the sketch: a sample must come through it whole.
  expect(repair(structuredClone(s))).toEqual(s);
  return { s, view };
}

describe('preview samples', () => {
  it('are fully sized except the gusset and the hole row without its left edge, which wait for one size', () => {
    for (const name of DEMOS) {
      const { s } = built(name);
      expect(freedom(s).open, name).toBe(name === 'gusset' || name === 'gap' || name === 'noref' ? 1 : 0);
    }
  });

  it('show their pattern states: row fits, bolt circle skips one, grid runs over the edge', () => {
    const row = built('row').s;
    expect(check(row)).toEqual([]);
    const flange = built('flange').s;
    expect(total(flange.pats[0]!)).toBe(8);
    expect(expand(flange, false).copies).toHaveLength(6);
    expect(check(flange)).toEqual([]);
    const grid = built('grid').s;
    expect(check(grid)[0]?.out).toHaveLength(3);
  });

  it('choose what the panel opens with', () => {
    expect(built('copy').view.copy).toEqual({ pat: expect.any(Number), index: 3 });
    expect(built('grid').view.panel).toBe(built('grid').s.pats[0]!.id);
    expect(built('check').view).toEqual({ sel: [] });
  });
});
