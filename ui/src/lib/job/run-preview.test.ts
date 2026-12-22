// The documented preview of a run (App.svelte: `?connect&job=sheet&demo&ready=all&run=…`) against
// the real preview backends (backend/mock.ts, backend/mock-thc.ts): `ready=all` ticks off all four
// steps of Einrichten, the THC included, and the run then starts and ends as `end` says.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import type { CutParams, Placement, Shape, Template } from '../cam/types';
import { PLATE_WITH_HOLE } from './fixtures';

const stored = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => stored.get(k) ?? null,
  setItem: (k: string, v: string) => void stored.set(k, v),
  removeItem: (k: string) => void stored.delete(k),
});

/** The CAM core: a rectangle part, and a job with Kerf's head line for the THC (127 V, as kerf-cam writes it). */
/** The chart of the plasma source. */
vi.mock('../profile/sources', async (original) => {
  const entry = (thickness: number): CutParams => ({
    torch: 'Maschinenbrenner',
    cartridge: 'Standard',
    material: 'Baustahl',
    thickness,
    current: 45,
    feed: 2540,
    pierceHeight: 3.8,
    pierceDelay: 0.5,
    cutHeight: 1.5,
    kerf: 1.5,
    volts: 127,
    checked: false,
  });
  const real = await original<typeof import('../profile/sources')>();
  return { ...real, sourceOf: (id: string | null) => ({ ...real.sourceOf(id)!, rows: [entry(3)] }) };
});

vi.mock('../cam/wasm', () => {
  class CamError extends Error {}
  const shape = (t: Template): Shape => {
    if (t.kind !== 'rect') throw new CamError('Maße ungültig');
    const verts = [
      { x: 0, y: 0, b: 0 },
      { x: t.w, y: 0, b: 0 },
      { x: t.w, y: t.h, b: 0 },
      { x: 0, y: t.h, b: 0 },
    ];
    return { outer: { verts }, holes: [] };
  };
  const cam = {
    shape,
    placed: (p: Placement): Shape => ({ outer: { verts: p.shape.outer.verts.map((v) => ({ ...v, x: v.x + p.x, y: v.y + p.y })) }, holes: [] }),
    plan: (job: { cut: CutParams }) => ({
      gcode: `%\n(THC-Soll: ${job.cut.volts} V)\n(Material: ${job.cut.material} ${job.cut.thickness} mm)\n${PLATE_WITH_HOLE.slice(2)}`,
      warnings: [],
      toolpaths: [],
    }),
    nest: () => ({ placements: [], left: [] }),
  };
  return { cam, CamError, loadCam: async () => {} };
});

const settle = async (ms: number) => {
  await vi.advanceTimersByTimeAsync(ms);
  flushSync();
};

/** The app opened with `search`, as App.svelte prepares it: connected, the sheet taken as the job. */
async function open(search: string) {
  vi.stubGlobal('location', { search });
  vi.resetModules();
  const { machine } = await import('../machine.svelte');
  const { thc } = await import('../thc.svelte');
  const { setup } = await import('../setup-state.svelte');
  const { phase } = await import('../phase-state.svelte');
  const { plate } = await import('../cam/plate.svelte');
  const { job } = await import('./job.svelte');
  const { takeSheet } = await import('./take-sheet');
  const { readyStep } = await import('./ready-preview.svelte');
  const { runSteps } = await import('./run-preview.svelte');
  const params = new URLSearchParams(search);
  await machine.connect({ kind: 'simulator' });
  await plate.load();
  plate.setCut('Maschinenbrenner', 'Baustahl', 3);
  plate.add({ kind: 'rect', w: 50, h: 50, r: 0 }, 'A', 1);
  expect(takeSheet()).toBe(true);
  // What the effects of App.svelte and thc.svelte.ts do on every change (effects do not run in these tests).
  const steps = [() => thc.follow(machine.targetKind), readyStep(params, false), ...(runSteps(params) ?? [])].filter((s) => s !== null);
  /** `ms` of the app's life, the effects run after every 50 ms. */
  const live = async (ms: number) => {
    for (let t = 0; t < ms; t += 50) {
      await settle(50);
      steps.forEach((s) => s());
    }
  };
  return { machine, thc, setup, phase, job, live };
}

beforeEach(() => {
  stored.clear();
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 19, 12, 17));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => stored.get(k) ?? null,
    setItem: (k: string, v: string) => void stored.set(k, v),
    removeItem: (k: string) => void stored.delete(k),
  });
});

describe('the preview THC', () => {
  it('is off while the machine stands, so its set point may be changed before the start', async () => {
    const f = await open('?connect&job=sheet&demo&ready=corner');
    await f.live(1000);
    expect(f.thc.status).toMatchObject({ code: 0, enable: false, arcOk: false });
    expect(f.thc.editable).toBe(true);
  });

  it('with a held run it is off before the start and cuts while the job runs', async () => {
    const f = await open('?connect&job=sheet&demo&ready=all&run=1');
    await f.live(150);
    // Before the run: off, not a cut that nothing runs.
    expect(f.thc.status?.arcOk).toBe(false);
    await f.live(2000);
    expect(f.phase.current).toBe('running');
    expect(f.thc.status).toMatchObject({ code: 3, enable: true, arcOk: true, target: 127 });
  });
});

describe('?ready=all', () => {
  it('ticks off all four steps, the cut voltage too', async () => {
    const f = await open('?connect&job=sheet&demo&ready=all');
    await f.live(2000);
    expect(f.setup.current.steps.map((s) => [s.id, s.done])).toEqual([
      ['home', true],
      ['job', true],
      ['sheet', true],
      ['thc', true],
    ]);
    expect(f.setup.current.ready).toBe(true);
    expect(f.thc.status?.target).toBe(127);
  });

  it.each([
    ['run', 'running'],
    ['hold', 'paused'],
    ['stop', 'interrupted'],
    ['done', 'finished'],
  ] as const)('with run=1&end=%s reaches %s', async (end, want) => {
    const f = await open(`?connect&job=sheet&demo&ready=all&run=1&end=${end}`);
    await f.live(3000);
    expect(f.phase.current).toBe(want);
  });
});
