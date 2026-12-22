import { sourceOf } from '../profile/sources';
import { beforeAll, describe, expect, it } from 'vitest';
import { applyOverride, checkedText, cutKey, fieldRange, consumables, kindOf, markChecked, partNo, readOverrides, setValue } from './cut-overrides';
import { sheetFingerprint, type SheetState } from './fingerprint';
import type { CamOptions, CutParams } from './types';
import { cam, loadCamSync } from './wasm';
import { maxXyRate } from '../machine-limits';
import { locale } from '../i18n/i18n.svelte';

const base: CutParams = {
  torch: 'Maschinenbrenner',
  cartridge: 'Standard',
  material: 'Baustahl',
  thickness: 3,
  current: 45,
  feed: 3800,
  volts: 127,
  kerf: 1.4,
  pierceHeight: 3.8,
  cutHeight: 1.5,
  pierceDelay: 0.4,
  checked: false,
};

const day = new Date(2026, 11, 12, 9, 30);

beforeAll(async () => {
  // Tests run in Node; the UI's tsconfig has no Node types, so the module name stays a value.
  const fs = 'node:fs';
  const { readFileSync } = (await import(/* @vite-ignore */ fs)) as { readFileSync: (u: URL) => Uint8Array<ArrayBuffer> };
  loadCamSync(readFileSync(new URL('../wasm/pkg/kerf_wasm_bg.wasm', import.meta.url)));
});

const OPTIONS: CamOptions = { leadIn: 4, leadOut: 2, holeFactor: 2.5, holeFeedPct: 60, overburn: 1.5, probeOffset: 1.5, safeZ: 15, probeStart: 6, plungeFeed: 500, probeFeed: 1000, rapidClearance: 10, torchRadius: 18, slatSpacing: 60 };

describe('cut overrides', () => {
  it('keys by torch, material and thickness', () => {
    expect(cutKey(base)).toBe('Maschinenbrenner|Baustahl|3');
    expect(cutKey({ ...base, thickness: 1.5 })).not.toBe(cutKey(base));
    expect(cutKey({ ...base, torch: 'Handbrenner' })).not.toBe(cutKey(base));
  });

  it('knows two cartridges: both FineCut charts need the FineCut cartridge 428926', () => {
    expect(consumables().map((c) => partNo(c.key))).toEqual(['428925', '428926']);
    expect(kindOf('Standard')).toBe('Standard');
    expect(kindOf('FineCut')).toBe('FineCut');
    expect(kindOf('FineCut langsam')).toBe('FineCut');
  });

  it('keys the standard cartridge as before and the FineCut ones apart', () => {
    expect(cutKey({ ...base, cartridge: 'Standard' })).toBe('Maschinenbrenner|Baustahl|3');
    expect(cutKey({ torch: 'Maschinenbrenner', material: 'Baustahl', thickness: 3 })).toBe('Maschinenbrenner|Baustahl|3');
    expect(cutKey({ ...base, cartridge: 'FineCut' })).toBe('Maschinenbrenner|Baustahl|3|FineCut');
    expect(cutKey({ ...base, cartridge: 'FineCut langsam' })).not.toBe(cutKey({ ...base, cartridge: 'FineCut' }));
  });

  it('reads overrides stored before the cartridge existed as the standard cartridge', () => {
    const old = readOverrides({ 'Maschinenbrenner|Baustahl|3': { values: { feed: 3000 } } });
    expect(applyOverride(base, old[cutKey(base)]).feed).toBe(3000);
    expect(old[cutKey({ ...base, cartridge: 'FineCut' })]).toBeUndefined();
  });

  it('leaves the table entry alone without an override', () => {
    expect(applyOverride(base, undefined)).toBe(base);
  });

  it('puts the own values over the table values', () => {
    const o = setValue(base, undefined, 'feed', 3500);
    expect(o).toEqual({ values: { feed: 3500 } });
    const c = applyOverride(base, setValue(base, o, 'kerf', 1.6));
    expect(c).toEqual({ ...base, feed: 3500, kerf: 1.6 });
  });

  it('drops a value set back to the table value, and an empty override', () => {
    const o = setValue(base, undefined, 'feed', 3500);
    expect(setValue(base, o, 'feed', 3800)).toBeUndefined();
  });

  it('marks as checked, and any later change takes the mark away', () => {
    const o = markChecked(setValue(base, undefined, 'volts', 125), day);
    expect(applyOverride(base, o).checked).toBe(true);
    expect(checkedText(o.checkedAt!)).toBe('Geprüft am 12.12.2026');
    try {
      locale.lang = 'en';
      // Year first in English: no doubt which number is the month.
      expect(checkedText(o.checkedAt!)).toBe('Checked on 2026-12-12');
      expect(checkedText('kaputt')).toBe('Checked');
    } finally {
      locale.lang = 'de';
    }
    // The same value again is no change.
    expect(setValue(base, o, 'volts', 125)?.checkedAt).toBe(o.checkedAt);
    const changed = setValue(base, o, 'volts', 126);
    expect(changed?.checkedAt).toBeUndefined();
    expect(applyOverride(base, changed).checked).toBe(false);
  });

  it('can mark the table values themselves as checked', () => {
    const o = markChecked(undefined, day);
    expect(applyOverride(base, o)).toEqual({ ...base, checked: true });
    // Setting a value back to the table's leaves the mark: those values were checked.
    expect(setValue(base, o, 'feed', 3800)).toEqual(o);
  });

  it('counts own values as checked only when they were marked themselves', () => {
    const tableChecked = { ...base, checked: true };
    const own = setValue(tableChecked, undefined, 'feed', 3500);
    expect(applyOverride(tableChecked, own).checked).toBe(false);
    expect(applyOverride(tableChecked, markChecked(own, day)).checked).toBe(true);
    // Without own values the table's mark holds.
    expect(applyOverride(tableChecked, { values: {} }).checked).toBe(true);
  });

  it('never lets the feed go above what the machine can drive', () => {
    expect(fieldRange('feed', base).max).toBe(maxXyRate());
    // A stored feed above it stays (another machine profile may drive it); the core caps it.
    expect(readOverrides({ a: { values: { feed: maxXyRate() + 1 } } })).toEqual({ a: { values: { feed: maxXyRate() + 1 } } });
    expect(readOverrides({ a: { values: { feed: 1e9 } } })).toEqual({});
    expect(readOverrides({ a: { values: { feed: maxXyRate() } } })).toEqual({ a: { values: { feed: maxXyRate() } } });
    // Only thin sheet in the chart is faster; planJob caps those feeds at the machine rate.
    expect(sourceOf('powermax45-sync')!.rows.filter((c) => c.feed > maxXyRate()).every((c) => c.thickness <= 1.5)).toBe(true);
  });

  it('keeps the pierce height at or above the cut height', () => {
    expect(fieldRange('pierceHeight', base)).toEqual({ min: 1.5, max: 10 });
    expect(fieldRange('cutHeight', base)).toEqual({ min: 0.3, max: 3.8 });
    expect(fieldRange('feed', base)).toEqual({ min: 50, max: maxXyRate() });
    // A stored pair that crossed over falls back to the table's pair.
    const c = applyOverride(base, { values: { pierceHeight: 1.2 } });
    expect([c.pierceHeight, c.cutHeight]).toEqual([3.8, 1.5]);
  });

  it('reads stored overrides, keeping only what is valid', () => {
    const read = readOverrides({
      a: { values: { feed: 3000, volts: 'x', kerf: -1, current: 60 }, checkedAt: day.toISOString() },
      b: { values: { pierceHeight: 1, cutHeight: 2 } },
      c: { values: {}, checkedAt: 'gestern' },
      d: null,
      e: { values: { pierceDelay: 0 } },
    });
    expect(read).toEqual({ a: { values: { feed: 3000 }, checkedAt: day.toISOString() }, e: { values: { pierceDelay: 0 } } });
    expect(readOverrides(null)).toEqual({});
    expect(readOverrides([1, 2])).toEqual({});
  });
});

describe('own cut values in the job', () => {
  const state = (cut: CutParams): SheetState => ({
    parts: [{ name: 'Ring', template: { kind: 'ring', d: 120, dIn: 60 }, x: 10, y: 10, rot: 0 }],
    torch: cut.torch,
    material: cut.material,
    thickness: cut.thickness,
    options: { ...OPTIONS },
    cut,
  });

  it('change the sheet fingerprint, so a loaded job turns stale', () => {
    const before = sheetFingerprint(state(base));
    const fed = applyOverride(base, setValue(base, undefined, 'feed', 3500));
    const checked = applyOverride(base, markChecked(undefined, day));
    expect(sheetFingerprint(state(fed))).not.toBe(before);
    expect(sheetFingerprint(state(checked))).not.toBe(before);
    expect(sheetFingerprint(state(applyOverride(base, undefined)))).toBe(before);
  });

  describe('G-code', () => {
    const plan = (cut: CutParams) =>
      cam.plan({
        name: 'Test',
        parts: [{ shape: cam.shape({ kind: 'ring', d: 120, dIn: 60 }), x: 20, y: 20, rot: 0, name: 'Ring' }],
        cut,
        options: OPTIONS,
      }).gcode;

    it('cuts with the own values, like with table values', () => {
      const table = sourceOf('powermax45-sync')!.rows.find((c) => cutKey(c) === cutKey(base))!;
      let o = setValue(table, undefined, 'feed', 3456);
      o = setValue(table, o, 'pierceDelay', 0.7);
      o = setValue(table, o, 'pierceHeight', 4.2);
      o = setValue(table, o, 'cutHeight', 1.2);
      const g = plan(applyOverride(table, o));
      expect(g).toContain('F3456');
      expect(g).toContain('G4 P0.7');
      expect(g).toContain(' Z4.2 (Zuendhoehe)');
      expect(g).toContain('Schnitthoehe 1,2 mm');
      expect(g).toContain(', Richtwerte)');
      expect(plan(table)).not.toContain('F3456');
    });

    it('drops the guide-value note once checked', () => {
      const table = sourceOf('powermax45-sync')!.rows.find((c) => cutKey(c) === cutKey(base))!;
      const g = plan(applyOverride(table, markChecked(undefined, day)));
      expect(g).not.toContain('Richtwerte');
    });
  });
});
