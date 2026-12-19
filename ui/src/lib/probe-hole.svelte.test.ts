// The flow of the test hole for the laser offset: gates, the answer to the far question, taking
// the offset with its undo. The cut itself needs a set sheet and is tried at the machine.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MachineBackend, ThcBackend } from './backend/types';

vi.mock('./backend', () => {
  const backend: MachineBackend = {
    async setLanguage() {},
    async connect() {
      return { session: 1, url: 'ws://127.0.0.1:9000/', name: null };
    },
    async disconnect() {
      return false;
    },
    async send() {},
    async realtime() {},
    async onEvent() {
      return () => {};
    },
    async jobStart() {},
    async sdReady() {
      return false;
    },
    async scan() {
      return [];
    },
    async onJobEvent() {
      return () => {};
    },
  };
  const thcBackend: ThcBackend = {
    connect: () => new Promise(() => {}),
    async disconnect() {},
    settings: () => new Promise(() => {}),
    set: () => new Promise(() => {}),
    async onEvent() {
      return () => {};
    },
  };
  return { backend, thcBackend, isTauri: false };
});

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

async function fresh() {
  vi.resetModules();
  const { machine } = await import('./machine.svelte');
  const { notice } = await import('./notice.svelte');
  const { plate } = await import('./cam/plate.svelte');
  const { sheetForm } = await import('./sheet-form.svelte');
  const { probeHole } = await import('./probe-hole.svelte');
  const { measureHole } = await import('./probe-hole');
  await machine.connect({ kind: 'simulator' });
  sheetForm.setLaser(42, -18.5);
  /** The result of a hole whose middle the crosshair found `dx`, `dy` mm from where the old offset puts it. */
  const result = (dx: number, dy: number, asked = true) => {
    const target: [number, number] = [600, 600];
    const torch: [number, number] = [558 + dx, 618.5 + dy];
    probeHole.flow = { step: 'result', target, dia: 10, at: 1, measured: measureHole(target, torch, sheetForm.laser), asked };
  };
  return { machine, notice, plate, sheetForm, probeHole, result };
}

describe('Probeloch gates', () => {
  it('is locked in the simulator, with the reason', async () => {
    const f = await fresh();
    expect(f.probeHole.block).toBe('Das Probeloch gibt es nur an der echten Maschine.');
    f.probeHole.open();
    expect(f.probeHole.flow).toBeNull();
  });

  it('wants a set sheet next, even when the flow may run in the simulator', async () => {
    const f = await fresh();
    f.probeHole.simOk = true;
    expect(f.probeHole.block).not.toBe('Das Probeloch gibt es nur an der echten Maschine.');
    f.probeHole.open();
    expect(f.probeHole.flow).toBeNull();
  });

  it('is locked for a rotated sheet, with the reason', async () => {
    const f = await fresh();
    f.probeHole.simOk = true;
    const { job } = await import('./job/job.svelte');
    job.rotation = 1.5;
    expect(f.probeHole.block).toBe('Bei gedrehtem Blech oder einem Job aus einer Datei lässt sich die Stelle nicht dem Blech zuordnen.');
    f.probeHole.open();
    expect(f.probeHole.flow).toBeNull();
  });

  it('counts the offset as checked only after a test hole', async () => {
    const f = await fresh();
    expect(f.probeHole.checked).toBe(false);
    expect(f.probeHole.clear).toBe(100 + 5 + f.plate.options.leadIn);
  });
});

describe('Probeloch result', () => {
  it('takes the new offset with sheet thickness and day, and "Rückgängig" brings the old one back', async () => {
    const f = await fresh();
    f.result(0.8, 0.3);
    f.probeHole.apply();
    expect(f.probeHole.flow).toBeNull();
    expect(f.sheetForm.laser).toEqual({ x: 41.2, y: -18.8 });
    expect(f.sheetForm.laserMeta.thickness).toBe(f.plate.thickness);
    expect(f.sheetForm.laserMeta.checkedAt).not.toBeNull();
    expect(f.probeHole.checked).toBe(true);
    expect(f.probeHole.clear).toBe(15 + 5 + f.plate.options.leadIn);
    expect(f.notice.current?.text).toBe('Laserversatz geändert');
    f.notice.act();
    expect(f.sheetForm.laser).toEqual({ x: 42, y: -18.5 });
    expect(f.probeHole.checked).toBe(false);
  });

  it('keeps the offset when it is right, and notes it as checked', async () => {
    const f = await fresh();
    f.result(0.05, -0.1);
    f.probeHole.apply();
    expect(f.sheetForm.laser).toEqual({ x: 42, y: -18.5 });
    expect(f.probeHole.checked).toBe(true);
    expect(f.notice.current?.text).toBe('Laserversatz stimmt');
  });

  it('asks first when the crosshair is over 5 mm away: no taking before the answer', async () => {
    const f = await fresh();
    f.result(14, 0, false);
    f.probeHole.apply();
    expect(f.probeHole.flow?.step).toBe('result');
    expect(f.sheetForm.laser).toEqual({ x: 42, y: -18.5 });
    f.probeHole.answerFar(false);
    expect(f.probeHole.flow?.step).toBe('mid');
    f.result(14, 0, false);
    f.probeHole.answerFar(true);
    f.probeHole.apply();
    expect(f.sheetForm.laser.x).toBe(28);
  });

  it('"Verwerfen" and "Neu messen" leave the offset alone', async () => {
    const f = await fresh();
    f.result(0.8, 0.3);
    f.probeHole.discard();
    expect(f.probeHole.flow).toBeNull();
    f.result(0.8, 0.3);
    f.probeHole.again();
    expect(f.probeHole.flow).toEqual({ step: 'spot' });
    expect(f.sheetForm.laser).toEqual({ x: 42, y: -18.5 });
  });

  it('asks a taken free shape to be checked at point 1 again with the new offset', async () => {
    const f = await fresh();
    f.sheetForm.preview([[100, 100], [400, 100], [400, 300], [100, 300]], true, true);
    expect(f.sheetForm.taken?.recheck).toBeFalsy();
    f.result(0.8, 0.3);
    f.probeHole.apply();
    expect(f.sheetForm.taken?.recheck).toBe(true);
  });
});
