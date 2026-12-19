// The cut data page (S2): what the operator changed against the table, and the suggestion per cut edge.
import { describe, expect, it } from 'vitest';
import { cutRow, GROUPS, suggest, SYMPTOMS } from './cut-help';
import type { CutParams } from './types';

const table: CutParams = {
  torch: 'Maschinenbrenner',
  cartridge: 'Standard',
  material: 'Baustahl',
  thickness: 3,
  current: 45,
  feed: 3800,
  pierceHeight: 3.8,
  pierceDelay: 0.4,
  cutHeight: 1.5,
  kerf: 1.4,
  volts: 127,
  checked: false,
};
const overburn = { now: 1.5, base: 1.5 };

describe('the values on the page', () => {
  it('in the order of a cut, every value once', () => {
    expect([...GROUPS.pierce, ...GROUPS.end, ...GROUPS.cut]).toEqual(['pierceHeight', 'pierceDelay', 'overburn', 'cutHeight', 'feed', 'current', 'volts', 'kerf']);
  });

  it('marks what differs from the table or the default, with the guide value', () => {
    const own = { ...table, feed: 4200 };
    expect(cutRow('feed', own, table, overburn)).toEqual({ id: 'feed', value: 4200, base: 3800, changed: true, unit: 'mm/min', editable: true });
    expect(cutRow('volts', own, table, overburn).changed).toBe(false);
    expect(cutRow('overburn', own, table, { now: 2, base: 1.5 })).toMatchObject({ value: 2, base: 1.5, changed: true, unit: 'mm' });
  });

  it('the current is set on the Powermax, not here', () => {
    expect(cutRow('current', table, table, overburn)).toMatchObject({ value: 45, unit: 'A', editable: false });
  });
});

describe('the suggestion per cut edge', () => {
  it('dross below: too slow, the feed up by 10 % in steps of 50', () => {
    expect(suggest('drossBelow', table)).toEqual({ field: 'feed', from: 3800, to: 4200, pct: 10 });
  });

  it('dross on top and not through: too fast, the feed down by 10 %', () => {
    expect(suggest('drossAbove', table)).toEqual({ field: 'feed', from: 3800, to: 3400, pct: -10 });
    expect(suggest('notThrough', table)).toEqual({ field: 'feed', from: 3800, to: 3400, pct: -10 });
  });

  it('a bevelled edge: the torch too high, the cut voltage 3 V lower', () => {
    expect(suggest('bevel', table)).toEqual({ field: 'volts', from: 127, to: 124, pct: null });
  });

  it('a slow feed in steps of 10, at least one step', () => {
    expect(suggest('drossBelow', { ...table, feed: 500 })).toMatchObject({ to: 550 });
    expect(suggest('drossBelow', { ...table, feed: 60 })).toMatchObject({ to: 70 });
  });

  it('nothing at the edge of the range', () => {
    expect(suggest('drossAbove', { ...table, feed: 50 })).toBeNull();
    expect(suggest('bevel', { ...table, volts: 60 })).toBeNull();
  });

  it('every symptom has one', () => {
    for (const s of SYMPTOMS) expect(suggest(s, table)).not.toBeNull();
  });
});
