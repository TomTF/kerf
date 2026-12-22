import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HOME_ID, OWN_ID, templateOf } from './profile';

class Memory {
  data = new Map<string, string>();
  getItem = (k: string) => this.data.get(k) ?? null;
  setItem = (k: string, v: string) => void this.data.set(k, v);
  removeItem = (k: string) => void this.data.delete(k);
}
let store: Memory;

/** Kerf as it starts with what is stored. */
async function start() {
  vi.resetModules();
  return (await import('./profile.svelte')).profiles;
}
async function all() {
  vi.resetModules();
  const { profiles } = await import('./profile.svelte');
  return {
    profiles,
    sw: await import('./switch'),
    limits: await import('../machine-limits'),
    plate: (await import('../cam/plate.svelte')).plate,
    machine: (await import('../machine.svelte')).machine,
    sheetForm: (await import('../sheet-form.svelte')).sheetForm,
    drillMarks: (await import('../drill-marks.svelte')).drillMarks,
    overrides: await import('../cam/cut-overrides'),
  };
}
const row = { torch: 'Maschinenbrenner', cartridge: 'Standard', material: 'Baustahl', thickness: 3, current: 40, feed: 2000, pierceHeight: 3.8, pierceDelay: 0.5, cutHeight: 1.5, kerf: 1.5, volts: 120, checked: false };

beforeEach(() => {
  store = new Memory();
  vi.stubGlobal('localStorage', store);
});

describe('profiles on this device', () => {
  it('asks on a fresh install, and only until a machine was chosen', async () => {
    let p = await start();
    expect(p.chosen).toBe(false);
    // Kerf writes its own data meanwhile: that is no old data.
    store.setItem('kerf.plate', '{}');
    p = await start();
    expect(p.chosen).toBe(false);
    p.select(HOME_ID);
    expect((await start()).chosen).toBe(true);
  });

  it('keeps the machine of whoever used Kerf before, with the values they had set', async () => {
    store.setItem('kerf.plate', JSON.stringify({ options: { probeOffset: 2.1, slatSpacing: 60, leadIn: 5 } }));
    const p = await start();
    expect([p.chosen, p.active.id, p.changed]).toEqual([true, HOME_ID, true]);
    expect(p.active.equipment).toEqual({ ...templateOf(HOME_ID)!.equipment, probeOffset: 2.1 });
    // The keys of before stay in use.
    expect(p.key('kerf.cuts')).toBe('kerf.cuts');
  });

  it('is the untouched template for old data without own values', async () => {
    store.setItem('kerf.controllerUrl', 'ws://10.0.0.2/');
    const p = await start();
    expect([p.chosen, p.changed]).toEqual([true, false]);
    expect(p.active).toEqual(templateOf(HOME_ID));
  });

  it('asks again when the machine in use cannot be read', async () => {
    store.setItem('kerf.profile', JSON.stringify({ active: 'x', chosen: true, profiles: [{ id: 'x', format: 1 }] }));
    const p = await start();
    expect([p.damaged, p.chosen]).toEqual([true, false]);
  });

  it('deletes what was kept for a machine with it', async () => {
    const p = await start();
    const own = p.create('Zwei');
    store.setItem(`kerf.cuts.${own.id}`, '{}');
    store.setItem('kerf.cuts', '{}');
    p.remove(own.id);
    expect(store.getItem(`kerf.cuts.${own.id}`)).toBeNull();
    expect(store.getItem('kerf.cuts')).toBe('{}');
  });
});

describe('another machine', () => {
  it('takes the table, the addresses and the laser offset along, and gives them back', async () => {
    store.setItem('kerf.controllerUrl', 'ws://10.0.0.2/');
    store.setItem('kerf.laser', JSON.stringify({ x: 42, y: -18.5 }));
    const { profiles, sw, limits, plate, machine, sheetForm } = await all();
    expect([plate.sheet.w, plate.sheet.h]).toEqual([1500, 1000]);
    expect(sheetForm.laser).toEqual({ x: 42, y: -18.5 });
    const own = profiles.create('Zwei');
    expect(sw.switchTo(own.id)).toBe(true);
    expect([plate.sheet.w, plate.sheet.h]).toEqual([1000, 1000]);
    expect(limits.maxXyRate()).toBe(5000);
    expect(machine.savedUrl).toBe('');
    expect(sheetForm.laser).toEqual({ x: 0, y: 0 });
    sw.switchTo(HOME_ID);
    expect(machine.savedUrl).toBe('ws://10.0.0.2/');
    expect(sheetForm.laser).toEqual({ x: 42, y: -18.5 });
    expect([plate.sheet.w, plate.sheet.h]).toEqual([1500, 1000]);
  });

  it('is refused while the machine is connected', async () => {
    const { profiles, sw, machine } = await all();
    const own = profiles.create('Zwei');
    machine.link = 'connected';
    expect(sw.profileBlock()).not.toBeNull();
    expect(sw.switchTo(own.id)).toBe(false);
    expect(sw.editProfile((p) => (p.name = 'x'))).toBe(false);
    expect(profiles.active.id).toBe(HOME_ID);
  });

  it('has no plasma marking and no drill point row without laser and marking', async () => {
    const { profiles, sw, drillMarks, limits } = await all();
    expect(drillMarks.marks).not.toBeNull();
    sw.switchTo(profiles.create('Zwei').id);
    expect(drillMarks.marks).toBeNull();
    expect(limits.hasLaser()).toBe(false);
    expect(limits.camMachine()).toMatchObject({ thc: false, rateXy: 5000 });
  });

  it('renames a nozzle with its rows, and keeps rows over a change of the plasma source', async () => {
    const { profiles, sw, plate, overrides } = await all();
    sw.switchTo(profiles.create('Zwei').id);
    plate.saveRow({ ...row });
    // It takes the place of the estimated one.
    expect(plate.table.filter((c) => c.material === 'Baustahl' && c.thickness === 3)).toEqual([row]);
    expect(plate.taken({ ...row, feed: 1 }, null)).toBe(true);
    sw.renameConsumable('Standard', '1,1 mm');
    expect(plate.table[0]!.cartridge).toBe('1,1 mm');
    expect(overrides.standardKey()).toBe('1,1 mm');
    expect(sw.sourceBlock('powermax45-sync')).not.toBeNull();
    expect(sw.useSource('powermax45-sync')).toBe(false);
    sw.renameConsumable('1,1 mm', 'Standard');
    expect(sw.useSource('powermax45-sync')).toBe(true);
    expect(overrides.cartridgeKeys()).toEqual(['Standard', 'FineCut', 'FineCut langsam']);
    expect(profiles.active.plasma.rows).toHaveLength(1);
    expect(profiles.active.plasma.name).toBe('Powermax');
  });

  it('adds the time to ignite to a chart while the machine does not hear about the arc', async () => {
    const { profiles, sw, plate } = await all();
    plate.ready = true;
    const delay = () => plate.table.find((c) => c.torch === 'Maschinenbrenner' && c.cartridge === '65 A' && c.material === 'Baustahl' && c.thickness === 6)!.pierceDelay;
    sw.useSource('powermax65-sync');
    expect(delay()).toBe(0.2);
    profiles.update((p) => {
      p.equipment.arcOk = false;
    });
    expect(delay()).toBe(0.7);
  });

  it('fills in the cut values of a chosen source, and keeps changes to them apart per source', async () => {
    const { profiles, sw, plate, overrides } = await all();
    plate.ready = true;
    plate.setCut('Maschinenbrenner', 'Baustahl', 3);
    plate.setCutValue('feed', 3000);
    expect(store.getItem('kerf.cuts')).toContain('3000');
    expect(sw.useSource('powermax65-sync')).toBe(true);
    expect([plate.cartridge, plate.cut!.feed, plate.cutOverride]).toEqual(['65 A', 5330, undefined]);
    // The cartridge follows the thickness.
    plate.setCut('Maschinenbrenner', 'Baustahl', 1);
    expect([plate.cartridge, plate.cut!.current]).toEqual(['45 A', 45]);
    expect(sw.useSource(null)).toBe(true);
    expect([plate.estimated, plate.cut!.checked, overrides.cartridgeKeys()]).toEqual([true, false, ['Standard']]);
    plate.setCut('Maschinenbrenner', 'Baustahl', 3);
    plate.setCutValue('feed', 1234);
    const slow = plate.tableCut!.feed;
    // Another nozzle current: other values, the change is gone.
    expect(sw.setNozzleAmps('Standard', 60)).toBe(true);
    expect([plate.cut!.current, plate.cutOverride]).toEqual([60, undefined]);
    expect(plate.cut!.feed).toBeGreaterThan(slow);
    sw.useSource('powermax45-sync');
    plate.setCut('Maschinenbrenner', 'Baustahl', 3);
    expect(plate.cut!.feed).toBe(3000);
    expect(profiles.changed).toBe(false);
  });

  it('exports with the addresses in use and reads itself back', async () => {
    store.setItem('kerf.controllerUrl', 'ws://10.0.0.2/');
    store.setItem('kerf.thcUrl', 'ws://10.0.0.3:81/');
    const { sw } = await all();
    const { parseProfile } = await import('./file');
    const p = parseProfile(sw.exportText());
    expect([p.controller.url, p.equipment.thcUrl]).toEqual(['ws://10.0.0.2/', 'ws://10.0.0.3:81/']);
    expect(p.machine).toEqual(templateOf(HOME_ID)!.machine);
    expect(OWN_ID).toBe('own');
  });
});
