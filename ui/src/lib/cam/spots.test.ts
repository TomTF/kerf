import { describe, expect, it } from 'vitest';
import { byKind, clustered, numbered, sections } from './spots';
import type { Spot } from './types';

const spot = (id: number, over: Partial<Spot> = {}): Spot => ({ id, kind: 'gap', fix: 'auto', state: 'open', closes: 'hole', size: 0.5, x: 0, y: 0, add: [], cut: [], ...over });
const ids = (s: Spot[]) => s.map((x) => x.id);

describe('the spots of a drawing', () => {
  it('stand where the operator can do something about them', () => {
    const s = sections([spot(0), spot(1, { state: 'done' }), spot(2, { state: 'left' }), spot(3, { fix: 'single' }), spot(4, { fix: 'none', kind: 'line' })]);
    expect([ids(s.auto), ids(s.single), ids(s.done), ids(s.out), s.many]).toEqual([[0], [3], [1], [2, 4], false]);
  });

  it('are listed by kind when there are many; repaired ones do not count', () => {
    const all = Array.from({ length: 9 }, (_, i) => spot(i, { kind: i % 3 ? 'gap' : 'over' }));
    expect(sections(all).many).toBe(true);
    expect(byKind(all).map(ids)).toEqual([[0, 3, 6], [1, 2, 4, 5, 7, 8]]);
    expect(sections(all.map((s) => ({ ...s, state: 'done' as const }))).many).toBe(false);
  });

  it('carry numbers that cover neither each other nor another spot, and stay in the picture', () => {
    const at = [{ id: 0, x: 100, y: 100 }, { id: 1, x: 130, y: 72 }, { id: 2, x: 395, y: 5 }];
    const tags = numbered(at, 400, 300).map((m) => m.tag!);
    for (const [i, t] of tags.entries()) {
      expect(t.x > 20 && t.x < 380 && t.y > 20 && t.y < 280).toBe(true);
      for (const o of tags.slice(i + 1)) expect(Math.hypot(o.x - t.x, o.y - t.y)).toBeGreaterThan(40);
      for (const p of at) if (p.id !== i) expect(Math.hypot(p.x - t.x, p.y - t.y)).toBeGreaterThan(30);
    }
  });

  it('become one mark with a count where they lie close together', () => {
    const marks = clustered([{ id: 4, x: 0, y: 0 }, { id: 5, x: 20, y: 0 }, { id: 6, x: 200, y: 0 }]);
    expect(marks.map((m) => m.ids)).toEqual([[4, 5], [6]]);
  });
});
