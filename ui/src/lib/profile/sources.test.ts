import { beforeAll, describe, expect, it } from 'vitest';
import { cam, loadCamSync } from '../cam/wasm';
import { DEFAULT_OPTIONS } from '../cam/plate.svelte';
import type { CutParams } from '../cam/types';
import { tooFast } from '../machine-limits';
import { estimateRows } from './estimate';
import { MATERIALS, ProfileError } from './read';
import { SOURCES, readSource, sourceOf, sourceTitle } from './sources';

beforeAll(async () => {
  // The UI's tsconfig has no Node types, so the module name stays a value.
  const fs = 'node:fs';
  const { readFileSync } = (await import(/* @vite-ignore */ fs)) as { readFileSync: (u: URL) => Uint8Array<ArrayBuffer> };
  loadCamSync(readFileSync(new URL('../wasm/pkg/kerf_wasm_bg.wasm', import.meta.url)));
});

const row = (id: string, cartridge: string, material: string, thickness: number) => sourceOf(id)!.rows.find((r) => r.torch === 'Maschinenbrenner' && r.cartridge === cartridge && r.material === material && r.thickness === thickness);

/** A square big enough for the lead-in, cut with `cut`. */
function program(cut: CutParams): string {
  const shape = cam.shape({ kind: 'rect', w: 200, h: 200, r: 0 });
  return cam.plan({ name: 'Test', parts: [{ shape, x: 5, y: 5, rot: 0, name: 'a' }], cut, options: { ...DEFAULT_OPTIONS } }).gcode;
}

describe('plasma source presets', () => {
  it('are offered by maker and size, each file one source', () => {
    expect(SOURCES.map(sourceTitle)).toEqual(['Hypertherm Powermax45 SYNC', 'Hypertherm Powermax65 SYNC', 'Hypertherm Powermax85 SYNC', 'Hypertherm Powermax105 SYNC']);
  });

  it('have the values of the charts', () => {
    // 810500MU rev. 4, p. 41, 44, 47, 50, 52 and 60.
    expect(row('powermax105-sync', '105 A', 'Baustahl', 40)).toMatchObject({ current: 105, feed: 200, volts: 172, kerf: 5.1, edgeStart: true, pierceHeight: 3.2 });
    expect(row('powermax105-sync', '85 A', 'Baustahl', 20)).toMatchObject({ feed: 580, volts: 147, pierceHeight: 6.4, pierceDelay: 1.5 });
    expect(row('powermax85-sync', '65 A', 'Baustahl', 6)).toMatchObject({ feed: 2570, volts: 133, kerf: 1.5, pierceDelay: 0.2 });
    expect(row('powermax65-sync', '45 A', 'Baustahl', 6)).toMatchObject({ feed: 1240, volts: 141, kerf: 1.9 });
    expect(row('powermax65-sync', '45 A', 'Aluminium', 1)).toMatchObject({ feed: 8260, volts: 131 });
    expect(row('powermax65-sync', 'FineCut langsam', 'Edelstahl', 2)).toMatchObject({ current: 40, feed: 2830, cutHeight: 0.5 });
    expect(row('powermax65-sync', '65 A', 'Baustahl', 2)).toBeUndefined();
  });

  it('give a program with every row', () => {
    for (const s of SOURCES) {
      const own = s.rows.filter((r) => r.torch === 'Maschinenbrenner');
      expect(s.consumables.every((c) => own.some((r) => r.cartridge === c.key)), s.id).toBe(true);
      for (const r of own) expect(program(r), `${s.id} ${r.cartridge} ${r.material} ${r.thickness}`).toContain('M30');
    }
  });

  it('warn of a cut the machine in use is too slow for, not of one it nearly reaches', () => {
    // The Corgi: 8000 mm/min in X and Y, the fastest cuts of its chart 8900.
    expect(sourceOf('powermax45-sync')!.rows.some((r) => tooFast(r.feed))).toBe(false);
    expect([tooFast(9200), tooFast(9201)]).toEqual([false, true]);
  });

  it('name the file and the field that does not fit', () => {
    const table = { consumable: 'A', material: 'Baustahl', current: 40, cutHeight: 1.5, pierceHeight: 3, pierceDelay: 0.5, volts: 120, columns: ['thickness', 'feed', 'kerf'], rows: [[3, 2000, 1.5]] };
    const good = { maker: 'M', label: 'L', name: 'N', chart: 'C', consumable: 'nozzle', consumables: [{ key: 'A' }], tables: [table] };
    const field = (change: object, more: object = {}) => {
      try {
        readSource('x', { x: { ...good, ...change }, ...more });
        return null;
      } catch (e) {
        return (e as ProfileError).field;
      }
    };
    expect(field({})).toBeNull();
    expect(readSource('x', { x: good }).rows).toEqual([expect.objectContaining({ torch: 'Maschinenbrenner', cartridge: 'A', thickness: 3, feed: 2000, checked: true })]);
    expect(field({ maker: undefined })).toBe('x.json.maker');
    expect(field({ tables: [{ ...table, rows: [[3, 2000, 1.5], [4, 0, 1.5]] }] })).toBe('x.json.tables[1].rows[2].feed');
    expect(field({ tables: [{ ...table, rows: [[3, 2000]] }] })).toBe('x.json.tables[1].rows[1]');
    expect(field({ tables: [table, table] })).toContain('Baustahl 3 mm');
    expect(field({ extends: 'x' })).toBe('x.json');
    expect(field({ extends: 'y' })).toBe('y.json');
  });
});

describe('estimated cut values', () => {
  it('stay below the charts, so they rather cut too slow', () => {
    for (const s of SOURCES) {
      for (const r of s.rows) {
        if (r.torch !== 'Maschinenbrenner' || r.cartridge.startsWith('FineCut') || r.edgeStart) continue;
        const e = estimateRows('Standard', r.current, true).find((x) => x.material === r.material && x.thickness === r.thickness);
        if (e) expect(e.feed, `${r.current} A ${r.material} ${r.thickness}`).toBeLessThanOrEqual(r.feed * 1.01);
        if (e) expect(e.feed).toBeGreaterThan(r.feed * 0.4);
      }
    }
  });

  it('cover every material, are never checked and give a program', () => {
    for (const amps of [20, 45, 60, 100, 200]) {
      const rows = estimateRows('Standard', amps, false);
      for (const mat of MATERIALS) expect(rows.filter((r) => r.material === mat).length, `${amps} A`).toBeGreaterThan(3);
      for (const r of rows) {
        expect(r.checked).toBe(false);
        expect(program(r)).toContain('M30');
      }
    }
    const at = (arcOk: boolean) => estimateRows('Standard', 45, arcOk).find((r) => r.material === 'Baustahl' && r.thickness === 3)!;
    expect(at(true)).toMatchObject({ feed: 2500, kerf: 1.5, volts: 119, pierceDelay: 0.4 });
    expect(at(false).pierceDelay).toBe(0.9);
  });
});
