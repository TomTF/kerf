import { describe, expect, it } from 'vitest';
import { HOME_ID, OWN_ID, ProfileError, TEMPLATES, cleanKey, freeId, readProfile, templateOf, type MachineProfile } from './profile';
import { readFluidnc, readTree, takeFluidnc } from './fluidnc-config';
import type { ProfileDraft } from './profile.svelte';

const copy = (id = HOME_ID) => structuredClone(templateOf(id)!) as ProfileDraft;
const field = (p: unknown) => {
  try {
    readProfile(p);
    return null;
  } catch (e) {
    return (e as ProfileError).field;
  }
};
const row = { torch: 'Maschinenbrenner', cartridge: 'Standard', material: 'Baustahl', thickness: 3, current: 40, feed: 2000, pierceHeight: 3.8, pierceDelay: 0.5, cutHeight: 1.5, kerf: 1.5, volts: 120, checked: false };

describe('machine profile', () => {
  it('reads every template back unchanged, also over a file', () => {
    for (const t of TEMPLATES) {
      expect(readProfile(t)).toEqual(t);
      expect(readProfile(JSON.parse(JSON.stringify(t)))).toEqual(t);
    }
  });

  it('has the values the first machine was built with', () => {
    const p = templateOf(HOME_ID)!;
    expect(p.machine.travel).toEqual({ x: [0, 1500], y: [0, 1000], z: [-100, 0] });
    expect(p.machine.maxRate).toEqual({ x: 8000, y: 10000, z: 2500 });
    expect(p.plasma.consumables.map((c) => c.part)).toEqual(['428925', '428926']);
    expect(p.plasma.marking).toEqual({ consumable: 'FineCut', amps: 9, height: 3.5, dwell: 0.3 });
  });

  it('takes everything about a known plasma source from its preset', () => {
    const p = copy();
    p.plasma = { ...p.plasma, name: 'x', consumables: [{ key: 'y' }], marking: null };
    expect(readProfile(p)).toEqual(templateOf(HOME_ID));
    const { name: _, consumables: __, ...short } = copy(OWN_ID).plasma;
    expect(readProfile({ ...copy(OWN_ID), plasma: { ...short, source: 'powermax85-sync' } }).plasma.consumables.map((c) => c.key)).toEqual(['85 A', '65 A', '45 A', 'FineCut']);
  });

  it('still reads a file from alpha.2, where the controller had a short name', () => {
    const old = copy() as unknown as { controller: object };
    old.controller = { ...old.controller, label: 'Corgi' };
    expect(readProfile(old)).toEqual(copy());
  });

  it('names the field that does not fit', () => {
    expect(field(null)).toBe('');
    expect(field({ format: 2 })).toBe('');
    const travel = copy();
    travel.machine.travel.x = [100, 50];
    expect(field(travel)).toBe('machine.travel.x');
    const rate = copy();
    rate.machine.maxRate.y = 0;
    expect(field(rate)).toBe('machine.maxRate.y');
    const url = copy();
    url.controller.url = 'http://example.com/';
    expect(field(url)).toBe('controller.url');
    const mark = copy(OWN_ID);
    mark.plasma.marking = { consumable: 'nope', amps: 20, height: 3, dwell: 0.3 };
    expect(field(mark)).toBe('plasma.marking.consumable');
    const source = copy();
    source.plasma.source = 'nope';
    expect(field(source)).toBe('plasma.source');
  });

  it('keeps own rows, refuses doubles, unknown nozzles and a pierce below the cut height', () => {
    const p = copy(OWN_ID);
    p.plasma.rows = [row];
    expect(readProfile(p).plasma.rows).toEqual([row]);
    p.plasma.rows = [row, { ...row, feed: 1000 }];
    expect(field(p)).toBe('plasma.rows[2]');
    p.plasma.rows = [{ ...row, cartridge: '1,3 mm' }];
    expect(field(p)).toBe('plasma.rows[1].cartridge');
    p.plasma.rows = [{ ...row, pierceHeight: 1 }];
    expect(field(p)).toBe('plasma.rows[1].pierceHeight');
  });

  it('keeps names out of the way of the G-code head and finds free ids', () => {
    expect(cleanKey('1,1 mm (fein); x')).toBe('1,1 mm fein x');
    expect(freeId('Größe Süd', [])).toBe('groesse-sued');
    expect(freeId('A', ['a', 'a-2'])).toBe('a-3');
    expect(freeId('€', [])).toBe('machine');
  });
});

describe('FluidNC config.yaml', () => {
  const load = async () => {
    const fs = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fs)) as { readFileSync: (u: URL, e: string) => string };
    return readFileSync(new URL('../../../../docs/fluidnc/config.yaml', import.meta.url), 'utf8');
  };

  it('gives the template of the machine it belongs to', async () => {
    const home = templateOf(HOME_ID)!;
    const v = readFluidnc(await load())!;
    expect(v.name).toBe('CNC-Plasma 1500x1000');
    expect(v.arcOk).toBe(true);
    const p = copy(OWN_ID);
    takeFluidnc(p, v);
    const { jog: _, ...values } = home.machine;
    expect(p.machine).toMatchObject(values as object);
    expect(readProfile(p as MachineProfile).equipment.arcOk).toBe(true);
  });

  it('takes the travel from the homing switch', () => {
    const axis = (homing: string) => `axes:\n  x:\n    max_travel_mm: 300\n${homing}  y:\n    max_travel_mm: 200\n  z:\n    max_travel_mm: 80\n`;
    expect(readFluidnc(axis('    homing:\n      positive_direction: false\n      mpos_mm: 5\n'))!.travel.x).toEqual([5, 305]);
    expect(readFluidnc(axis('    homing:\n      positive_direction: true\n      mpos_mm: 5\n'))!.travel.x).toEqual([-295, 5]);
    expect(readFluidnc(axis(''))!.travel.x).toEqual([-300, 0]);
  });

  it('sees a plasma source without arc OK, and no machine in other files', () => {
    const axes = 'axes:\n  x:\n    a: 1\n  y:\n    a: 1\n  z:\n    a: 1\n';
    expect(readFluidnc(axes)!.arcOk).toBeUndefined();
    expect(readFluidnc(`${axes}PlasmaSpindle:\n  arc_ok_pin: NO_PIN\n`)!.arcOk).toBe(false);
    expect(readFluidnc('{"format": 1}')).toBeNull();
    expect(readTree("a:\n  b: 'x' # c\n  # d: 1\ne: 2")).toEqual({ a: { b: 'x' }, e: '2' });
  });
});
