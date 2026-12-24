import { afterEach, describe, expect, it } from 'vitest';
import { locale } from './i18n/i18n.svelte';
import { holdJog, jogBlock, probeTest, probeZero, probeZeroBlock, stepJog, zeroHere, type JogFacts } from './jog';

describe('jog', () => {
  it('builds step jogs with axis feed', () => {
    expect(stepJog('x', -1, 10)).toBe('$J=G91 G21 X-10 F2000');
    expect(stepJog('z', 1, 0.1)).toBe('$J=G91 G21 Z0.1 F500');
  });

  it('holds towards the soft limit, never beyond', () => {
    expect(holdJog('x', 1, { x: 1400, y: 0, z: 0 })).toBe('$J=G91 G21 X99.5 F3000');
    expect(holdJog('z', -1, { x: 0, y: 0, z: -40 })).toBe('$J=G91 G21 Z-59.5 F800');
    expect(holdJog('y', -1, { x: 0, y: 0.2, z: 0 })).toBeNull();
    expect(holdJog('y', 1, null)).toBe('$J=G91 G21 Y1000 F3000');
  });

  it('probes at most 30 mm and never below the soft limit', () => {
    expect(probeTest({ x: 0, y: 0, z: -10 })).toEqual(['G91 G21', 'G38.2 Z-30 F300', 'G0 Z5', 'G90']);
    expect(probeTest({ x: 0, y: 0, z: -85 })?.[1]).toBe('G38.2 Z-14.5 F300');
    expect(probeTest({ x: 0, y: 0, z: -99.6 })).toBeNull();
    expect(probeTest(null)?.[1]).toBe('G38.2 Z-30 F300');
  });

  it('after a probe without a contact the test lifts first and stays near that place', () => {
    const at = (z: number, floor: number | null, closed = false) => probeTest({ x: 0, y: 0, z }, { closed, floor })!.slice(1, 3);
    // Still down where the job stopped: 5 mm up, then at most 5 mm below that place.
    expect(at(-80, -85)).toEqual(['G0 Z5', 'G38.2 Z-10 F300']);
    // Lifted by hand to look at the ring: down to the same depth.
    expect(at(-60, -85)).toEqual(['G38.2 Z-25 F300', 'G53 G0 Z#5063']);
    // Below that place already: never further down.
    expect(at(-90, -85)).toEqual(['G0 Z5', 'G38.2 Z-5 F300']);
    // No such place, or far above it: 30 mm as ever.
    expect(at(-40, null)[0]).toBe('G38.2 Z-30 F300');
    expect(at(-40, -85)[0]).toBe('G38.2 Z-30 F300');
  });

  it('"Z antasten" searches down to the soft limit and puts Z0 the switch travel above the trigger point', () => {
    // The same lines the kerf-sim test z_probe_puts_the_work_zero_on_the_sheet sends.
    expect(probeZero({ x: 300, y: 200, z: -1 }, 1.5)).toEqual(['G91 G21', 'G38.2 Z-98.5 F300', 'G53 G0 Z#5063', 'G10 L20 P1 Z-1.5', 'G90 G54', 'G0 Z5']);
    expect(probeZero({ x: 0, y: 0, z: -60 }, 2)?.slice(1, 4)).toEqual(['G38.2 Z-39.5 F300', 'G53 G0 Z#5063', 'G10 L20 P1 Z-2']);
    expect(probeZero({ x: 0, y: 0, z: -60 }, 0)?.[3]).toBe('G10 L20 P1 Z0');
    expect(probeZero({ x: 0, y: 0, z: -99.6 }, 1.5)).toBeNull();
    // Without a machine position the depth is unknown.
    expect(probeZero(null, 1.5)).toBeNull();
  });

  it('names why "Z antasten" is locked', () => {
    const ok = { jog: null, homed: true, noRoom: false, zeroLock: null };
    expect(probeZeroBlock(ok)).toBeNull();
    expect(probeZeroBlock({ ...ok, jog: 'Nicht verbunden', homed: false })).toBe('Nicht verbunden');
    expect(probeZeroBlock({ ...ok, homed: false })).toBe('Erst Referenzfahrt');
    expect(probeZeroBlock({ ...ok, zeroLock: 'Ecke gesperrt, bis der Job beendet ist' })).toBe('Ecke gesperrt, bis der Job beendet ist');
    expect(probeZeroBlock({ ...ok, noRoom: true })).toBe('Z steht ganz unten');
  });

  it('sets work zero on the chosen axes', () => {
    expect(zeroHere(['x', 'y'])).toBe('G10 L20 P1 X0 Y0');
  });
});

describe('jogBlock', () => {
  afterEach(() => {
    locale.lang = 'de';
  });

  it('says why in English, too', () => {
    locale.lang = 'en';
    const ready: JogFacts = { connected: true, stale: false, run: 'idle', state: 'idle' };
    expect(jogBlock({ ...ready, connected: false })).toBe('Not connected');
    expect(jogBlock({ ...ready, state: 'alarm' })).toBe('Unlock or run homing first');
    expect(probeZeroBlock({ jog: null, homed: false, noRoom: false, zeroLock: null })).toBe('Run homing first');
  });

  const ready: JogFacts = { connected: true, stale: false, run: 'idle', state: 'idle' };

  it('lets an idle or jogging machine move', () => {
    expect(jogBlock(ready)).toBeNull();
    expect(jogBlock({ ...ready, state: 'jog' })).toBeNull();
    // A finished or failed job leaves the machine free.
    expect(jogBlock({ ...ready, run: 'done' })).toBeNull();
    expect(jogBlock({ ...ready, run: 'failed' })).toBeNull();
  });

  it('locks while a job runs, also an SD job that went on without Kerf', () => {
    expect(jogBlock({ ...ready, run: 'running' })).toBe('Ein Job läuft');
    expect(jogBlock({ ...ready, run: 'detached', state: 'run' })).toBe('Ein Job läuft');
  });

  it('says why otherwise, the most basic reason first', () => {
    expect(jogBlock({ ...ready, connected: false, run: 'running' })).toBe('Nicht verbunden');
    expect(jogBlock({ ...ready, state: 'alarm', stale: true })).toBe('Erst entsperren oder Referenzfahrt');
    expect(jogBlock({ ...ready, stale: true })).toBe('Keine Daten von der Steuerung');
    expect(jogBlock({ ...ready, state: 'hold' })).toBe('Maschine ist nicht bereit');
    expect(jogBlock({ ...ready, state: undefined })).toBe('Maschine ist nicht bereit');
  });
});
