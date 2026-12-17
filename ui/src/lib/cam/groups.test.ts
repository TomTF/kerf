import { describe, expect, it } from 'vitest';
import { groupParts, lastPlaced, nextInGroup } from './groups';
import type { Template } from './types';

const gusset: Template = { kind: 'gusset', a: 150, b: 150, c: 15 };
const ring: Template = { kind: 'ring', d: 120, dIn: 60 };

describe('groupParts', () => {
  it('makes one row per name and template, in the order of the first piece', () => {
    const g = groupParts([
      { id: 1, name: 'Knotenblech', template: gusset },
      { id: 2, name: 'Ring', template: ring },
      { id: 3, name: 'Knotenblech', template: { ...gusset } },
      { id: 4, name: 'Knotenblech', template: gusset },
    ]);
    expect(g.map((x) => [x.name, x.ids])).toEqual([
      ['Knotenblech', [1, 3, 4]],
      ['Ring', [2]],
    ]);
  });

  it('keeps pieces apart that differ in name or in one number', () => {
    const g = groupParts([
      { id: 1, name: 'Knotenblech', template: gusset },
      { id: 2, name: 'Knotenblech klein', template: gusset },
      { id: 3, name: 'Knotenblech', template: { ...gusset, c: 16 } },
      { id: 4, name: 'Knotenblech', template: { kind: 'gusset', c: 15, b: 150, a: 150 } },
    ]);
    expect(g.map((x) => x.ids)).toEqual([[1, 4], [2], [3]]);
  });

  it('groups drawn shapes by their outline', () => {
    const square = (s: number): Template => ({
      kind: 'custom',
      shape: { outer: { verts: [{ x: 0, y: 0, b: 0 }, { x: s, y: 0, b: 0 }, { x: s, y: s, b: 0 }] }, holes: [] },
    });
    const g = groupParts([
      { id: 1, name: 'Form', template: square(10) },
      { id: 2, name: 'Form', template: square(10) },
      { id: 3, name: 'Form', template: square(11) },
    ]);
    expect(g.map((x) => x.ids)).toEqual([[1, 2], [3]]);
  });

  it('numbers kinds that share a name but not the geometry, and only those', () => {
    const tri = (b: number): Template => ({
      kind: 'custom',
      shape: { outer: { verts: [{ x: 0, y: 0, b: 0 }, { x: 40, y: 0, b }, { x: 0, y: 30, b: 0 }] }, holes: [] },
    });
    const g = groupParts([
      { id: 1, name: 'Halter', template: tri(0) },
      { id: 2, name: 'Ring', template: ring },
      { id: 3, name: 'Halter', template: tri(0.2) },
      { id: 4, name: 'Halter', template: tri(0) },
    ]);
    expect(g.map((x) => [x.name, x.ids, x.variant])).toEqual([
      ['Halter', [1, 4], 1],
      ['Ring', [2], undefined],
      ['Halter', [3], 2],
    ]);
  });

  it('orders the pieces by when they were placed, also after an undo put one back', () => {
    const g = groupParts([
      { id: 5, name: 'Ring', template: ring },
      { id: 2, name: 'Ring', template: ring },
    ]);
    expect(g[0]!.ids).toEqual([2, 5]);
    expect(lastPlaced(g[0]!)).toBe(5);
  });
});

describe('nextInGroup', () => {
  const g = groupParts([1, 4, 7].map((id) => ({ id, name: 'Ring', template: ring })))[0]!;

  it('starts with the first piece and walks on with every tap', () => {
    expect(nextInGroup(g, null)).toBe(1);
    expect(nextInGroup(g, 99)).toBe(1);
    expect(nextInGroup(g, 1)).toBe(4);
    expect(nextInGroup(g, 4)).toBe(7);
    expect(nextInGroup(g, 7)).toBe(1);
  });
});
