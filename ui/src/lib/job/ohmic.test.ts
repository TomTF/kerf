/**
 * Ohmic sensing from the job store down to the simulated machine. Off, a job goes out exactly as
 * before there was ohmic sensing; on, the file is the same and only the height after a probe
 * follows the contact.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadCamSync } from '../cam/wasm';
import { createSimBackend } from '../backend/sim';
import type { MachineBackend } from '../backend/types';
import { MachineSim } from '../wasm/pkg/kerf_wasm.js';
import { PLATE_WITH_HOLE as OLD_PLATE } from './fixtures';

/** As Kerf writes it today: after a probe back to the contact; the simulated Z ends below the sheet. */
const PLATE = OLD_PLATE.replace(/^G38\.2 .*$/gm, 'G38.2 Z-10 F1000\nG53 G0 Z#5063');

const sim = createSimBackend();
/** What a job went out with, and every line the machine got. */
let started: { lines: string[]; ohmic: boolean }[] = [];
let sent: string[] = [];

vi.mock('../backend', () => ({ backend: null, isTauri: false }));

beforeAll(async () => {
  const fs = 'node:fs';
  const { readFileSync } = (await import(/* @vite-ignore */ fs)) as { readFileSync: (u: URL) => Uint8Array<ArrayBuffer> };
  loadCamSync(readFileSync(new URL('../wasm/pkg/kerf_wasm_bg.wasm', import.meta.url)));
  const send = MachineSim.prototype.send;
  vi.spyOn(MachineSim.prototype, 'send').mockImplementation(function (this: MachineSim, line: string) {
    sent.push(line);
    return send.call(this, line);
  });
});
beforeEach(() => {
  vi.useFakeTimers();
  started = [];
  sent = [];
});
afterEach(() => void vi.useRealTimers());

async function fresh() {
  vi.resetModules();
  const backend: MachineBackend = {
    ...sim.machine,
    async jobStart(lines, viaSd, ohmic) {
      started.push({ lines, ohmic });
      return sim.machine.jobStart(lines, viaSd, ohmic);
    },
  };
  vi.doMock('../backend', () => ({ backend, thcBackend: sim.thc, isTauri: false }));
  const { machine } = await import('../machine.svelte');
  const { job } = await import('./job.svelte');
  const { ohmic } = await import('../ohmic.svelte');
  const { profiles } = await import('../profile/profile.svelte');
  await machine.connect({ kind: 'simulator' });
  await machine.send('$X');
  // 20 mm above the simulated sheet, Z0 roughly on it.
  await machine.send('G53 G0 X50 Y50 Z-60');
  await vi.advanceTimersByTimeAsync(5000);
  await machine.send('G10 L2 P1 X50 Y50 Z-78.5');
  await vi.advanceTimersByTimeAsync(2500);
  job.load('teil.nc', PLATE);
  return { machine, job, ohmic, profiles };
}
type Fresh = Awaited<ReturnType<typeof fresh>>;

async function wire({ ohmic, profiles }: Fresh, fails: boolean) {
  profiles.update((p) => (p.equipment.ohmic = true));
  ohmic.simFails = fails;
  ohmic.follow();
  await vi.advanceTimersByTimeAsync(500);
}
async function run({ job }: Fresh) {
  sent = [];
  await job.start();
  expect(job.errors).toEqual([]);
  expect(started).toHaveLength(1);
  for (let i = 0; i < 600 && job.busy; i++) await vi.advanceTimersByTimeAsync(1000);
}
const heights = () => sent.filter((l) => l.startsWith('G10 L20'));

describe('ohmic sensing in a job', () => {
  it('off: nothing but the lines of the file goes out', async () => {
    const f = await fresh();
    f.ohmic.follow();
    await run(f);
    const { JOB_PREAMBLE } = await import('./job.svelte');
    const { sendableLines } = await import('./program');
    expect(started[0]).toEqual({ lines: [JOB_PREAMBLE, ...sendableLines(PLATE)], ohmic: false });
    expect(sent).toEqual(started[0]!.lines);
    expect([f.job.run, f.job.contacts.all]).toEqual(['done', 0]);
  });

  it('on: the same file, the height of the shield', async () => {
    const f = await fresh();
    await wire(f, false);
    await run(f);
    const { JOB_PREAMBLE } = await import('./job.svelte');
    const { sendableLines } = await import('./program');
    expect(started[0]).toEqual({ lines: [JOB_PREAMBLE, ...sendableLines(PLATE)], ohmic: true });
    expect(sent).toEqual(started[0]!.lines.map((l) => (l === 'G10 L20 P1 Z-1.5' ? 'G10 L20 P1 Z0' : l)));
    expect(new Set(heights())).toEqual(new Set(['G10 L20 P1 Z0']));
    expect([f.job.run, f.job.contacts]).toEqual(['done', { all: 2, float: 0, contour: 0 }]);
  });

  it('without contact at the shield the float switch gives the height, and the job says so', async () => {
    const { missedText } = await import('./run');
    const f = await fresh();
    await wire(f, true);
    await run(f);
    expect(heights().some((l) => l === 'G10 L20 P1 Z0')).toBe(false);
    expect([f.job.run, f.job.contacts]).toEqual(['done', { all: 2, float: 2, contour: 2 }]);
    expect(missedText(f.job.contacts)).toBe('Ohmic ohne Kontakt bei 2 von 2 Einstichen, Höhe vom Schwimmer.');
    expect(missedText({ all: 9, float: 1, contour: 4 })).toBe('Ohmic ohne Kontakt bei Kontur 4, Höhe vom Schwimmer.');
  });

  it('no contact at all stops before the torch, and it goes on at that contour', async () => {
    const f = await fresh();
    // Switched on, but nothing is wired: the reports never name a contact.
    f.profiles.update((p) => (p.equipment.ohmic = true));
    await run(f);
    expect(f.job.run).toBe('failed');
    expect(heights()).toEqual([]);
    expect(sent.some((l) => /^M0*3\b/.test(l))).toBe(false);
    expect(f.job.note).toEqual({ kind: 'noContact' });
    expect(f.job.stopPoint?.contour).toBe(1);
    expect(f.machine.status?.state.kind).toBe('idle');
    // The torch still stands low: the test goes up first and not much below. Found, that is over.
    const { setup } = await import('../setup-state.svelte');
    expect(f.job.probeFloor).toBeCloseTo(f.machine.status!.mpos!.z - 5);
    await wire(f, false);
    sent = [];
    setup.testProbe();
    for (let i = 0; i < 60 && (f.job.busy || !i); i++) await vi.advanceTimersByTimeAsync(500);
    expect(sent.slice(1, 3)).toEqual(['G0 Z5', 'G38.2 Z-10 F300']);
    expect([f.job.tested, f.job.probeFloor]).toEqual(['ohmic', null]);
  });

  it('a file that probes in its own way is refused while it is on', async () => {
    const f = await fresh();
    f.job.load('fremd.nc', OLD_PLATE);
    const before = f.job.errors.length;
    f.profiles.update((p) => (p.equipment.ohmic = true));
    expect(f.job.errors.length).toBe(before + 1);
    expect(f.job.errors[0]?.text).toMatch(/^Die Datei tastet anders an als Kerf/);
  });

  it('"Antasten testen" says which contact it was', async () => {
    const f = await fresh();
    const { notice } = await import('../notice.svelte');
    const { probeTest } = await import('../jog');
    const test = async () => {
      const pins = f.machine.status!.pins;
      void f.job.testProbe(probeTest(f.machine.status!.mpos, { closed: pins.probe || pins.toolsetter })!);
      for (let i = 0; i < 60 && (f.job.busy || !i); i++) await vi.advanceTimersByTimeAsync(500);
      return notice.current?.text;
    };
    await wire(f, false);
    expect(await test()).toBe('Antasten getestet: Ohmic hat geschaltet.');
    await wire(f, true);
    expect(await test()).toMatch(/^Antasten getestet: Nur der Schwimmer/);
  });
});
