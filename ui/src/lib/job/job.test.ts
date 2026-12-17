// The job store against a fake backend: where a job came from, and what happened with it before
// the start (list "Vor dem Start").
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JobEnd, MachineBackend, MachineStatus, SessionEvent, SessionJobEvent } from '../backend/types';
import { connectBlock, DETACHED_BLOCK, detachedEnd } from '../connection';
import { PLATE_WITH_HOLE } from './fixtures';

const fake = vi.hoisted(() => ({
  handler: null as ((ev: SessionEvent) => void) | null,
  jobHandler: null as ((ev: SessionJobEvent) => void) | null,
  started: [] as string[][],
  /** The next jobStart fails (the controller did not take the job). */
  failStart: false,
}));

vi.mock('../backend', () => {
  let session = 0;
  const backend: MachineBackend = {
    async connect() {
      session += 1;
      return { session, url: 'ws://127.0.0.1:9000/', name: null };
    },
    async disconnect() {},
    async send() {},
    async realtime() {},
    async onEvent(handler) {
      fake.handler = handler;
      return () => {};
    },
    async jobStart(lines) {
      if (fake.failStart) throw new Error('SD-Karte nicht beschreibbar');
      fake.started.push(lines);
    },
    async sdReady() {
      return false;
    },
    async scan() {
      return [];
    },
    async onJobEvent(handler) {
      fake.jobHandler = handler;
      return () => {};
    },
  };
  return { backend, isTauri: false };
});

async function fresh() {
  vi.resetModules();
  const { machine } = await import('../machine.svelte');
  const { job } = await import('./job.svelte');
  return { machine, job };
}

function report(session: number, kind: 'idle' | 'run' = 'idle') {
  const value: MachineStatus = {
    state: { kind },
    mpos: { x: 100, y: 100, z: -10 },
    wpos: { x: 0, y: 0, z: 5 },
    wco: { x: 100, y: 100, z: -15 },
    feed: 0,
    spindle: 0,
    pins: { limitX: false, limitY: false, limitZ: false, probe: false, door: false, hold: false, reset: false, cycleStart: false },
    overrides: null,
    sd: null,
  };
  fake.handler?.({ session, event: { type: 'message', value: { type: 'status', value } } });
}

beforeEach(() => {
  fake.handler = null;
  fake.jobHandler = null;
  fake.started = [];
  fake.failStart = false;
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 17, 10, 30));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('origin', () => {
  it('is a file unless the sheet is named, and cleared with the job', async () => {
    const { job } = await fresh();
    job.load('a.nc', PLATE_WITH_HOLE);
    expect(job.origin).toEqual({ kind: 'file' });
    job.load('Kerf Baustahl 3 mm.nc', `${PLATE_WITH_HOLE}\n`, { kind: 'sheet', key: 'k1' });
    expect(job.origin).toEqual({ kind: 'sheet', key: 'k1' });
    job.clear();
    expect(job.origin).toBeNull();
  });
});

describe('stamps', () => {
  it('marks the preview seen and keeps it for the same program', async () => {
    const { job } = await fresh();
    job.markPreviewSeen();
    expect(job.stamps.previewSeen).toBe(false); // no job yet
    job.load('a.nc', PLATE_WITH_HOLE, { kind: 'sheet', key: 'k1' });
    const loadedAt = job.stamps.loadedAt;
    expect(loadedAt).toBe(Date.now());
    job.markPreviewSeen();
    vi.setSystemTime(new Date(2026, 11, 17, 10, 40));
    job.load('a.nc', PLATE_WITH_HOLE, { kind: 'sheet', key: 'k1' });
    expect(job.stamps).toMatchObject({ loadedAt, previewSeen: true });
    job.load('a.nc', PLATE_WITH_HOLE.replace('X50 Y50', 'X50 Y60'), { kind: 'sheet', key: 'k2' });
    expect(job.stamps).toMatchObject({ loadedAt, previewSeen: false, framedAt: null });
  });

  it('keeps them over a resume and back to the whole job', async () => {
    const { job } = await fresh();
    job.load('a.nc', PLATE_WITH_HOLE, { kind: 'sheet', key: 'k1' });
    job.markPreviewSeen();
    expect(job.resumeFrom(1)).toBeNull();
    expect(job.stamps.previewSeen).toBe(true);
    job.restoreFull();
    expect(job.resumedAt).toBe(0);
    expect(job.stamps.previewSeen).toBe(true);
    expect(job.origin).toEqual({ kind: 'sheet', key: 'k1' });
  });

  it('records a finished outline run, and a started job, never while running replaces it', async () => {
    const { machine, job } = await fresh();
    await machine.connect({ kind: 'simulator' });
    report(machine.session);
    job.load('a.nc', PLATE_WITH_HOLE);
    await job.frame();
    expect(fake.started).toHaveLength(1);
    expect(job.load('b.nc', PLATE_WITH_HOLE)).toBe(false);
    expect(job.name).toBe('a.nc');
    vi.setSystemTime(new Date(2026, 11, 17, 10, 45));
    fake.jobHandler?.({ session: machine.session, event: { type: 'end', value: { kind: 'done' } } });
    expect(job.stamps.framedAt).toBe(Date.now());
    expect(job.stamps.started).toBe(false);

    await job.start();
    expect(job.stamps.started).toBe(true);
    fake.jobHandler?.({ session: machine.session, event: { type: 'end', value: { kind: 'done' } } });
    // A job run to its end does not count as an outline run.
    expect(job.stamps.framedAt).toBe(new Date(2026, 11, 17, 10, 45).getTime());
    // The next job is for a new plate.
    expect(job.load('a.nc', PLATE_WITH_HOLE)).toBe(true);
    expect(job.stamps).toMatchObject({ previewSeen: false, framedAt: null, started: false });
  });

  it('an outline run that ends early is not recorded', async () => {
    const { machine, job } = await fresh();
    await machine.connect({ kind: 'simulator' });
    report(machine.session);
    job.load('a.nc', PLATE_WITH_HOLE);
    await job.frame();
    fake.jobHandler?.({ session: machine.session, event: { type: 'end', value: { kind: 'cancelled' } } });
    expect(job.stamps.framedAt).toBeNull();
  });
});

describe('stamps and rotation', () => {
  it('a new angle undoes preview and outline run; the same angle keeps them', async () => {
    const { machine, job } = await fresh();
    await machine.connect({ kind: 'simulator' });
    report(machine.session);
    job.load('a.nc', PLATE_WITH_HOLE);
    job.markPreviewSeen();
    await job.frame();
    fake.jobHandler?.({ session: machine.session, event: { type: 'end', value: { kind: 'done' } } });
    expect(job.stamps).toMatchObject({ previewSeen: true, framedAt: Date.now() });
    job.setRotation(0);
    expect(job.stamps).toMatchObject({ previewSeen: true, framedAt: Date.now() });
    job.setRotation(1.5);
    expect(job.stamps).toMatchObject({ previewSeen: false, framedAt: null });
    job.markPreviewSeen();
    job.setRotation(0); // "Drehung löschen"
    expect(job.stamps.previewSeen).toBe(false);
  });
});

describe('start', () => {
  it('counts as started only once the controller took the job', async () => {
    const { machine, job } = await fresh();
    await machine.connect({ kind: 'simulator' });
    report(machine.session);
    job.load('a.nc', PLATE_WITH_HOLE);
    fake.failStart = true;
    await job.start();
    expect(job.run).toBe('failed');
    expect(job.stamps.started).toBe(false);
    fake.failStart = false;
    await job.start();
    expect(job.stamps.started).toBe(true);
  });
});

describe('detached SD job', () => {
  it('blocks loading another job while it may still cut', async () => {
    const { machine, job } = await fresh();
    await machine.connect({ kind: 'controller', url: 'ws://192.168.0.190/' });
    report(machine.session);
    job.load('a.nc', PLATE_WITH_HOLE);
    await job.start();
    fake.jobHandler?.({ session: machine.session, event: { type: 'end', value: { kind: 'detached', reason: 'keine Antwort seit 2 s' } } });
    expect(job.run).toBe('detached');
    expect(job.load('b.nc', PLATE_WITH_HOLE)).toBe(false);
    expect(job.name).toBe('a.nc');
    job.setRotation(2);
    expect(job.rotation).toBe(0);
  });

  it('remembers its controller, so the simulator neither ends it nor may be connected', async () => {
    const { machine, job } = await fresh();
    const controller = { kind: 'controller', url: 'ws://192.168.0.190/' } as const;
    await machine.connect(controller);
    report(machine.session);
    job.load('a.nc', PLATE_WITH_HOLE);
    await job.start();
    expect(job.ranOn).toEqual(controller);
    fake.jobHandler?.({ session: machine.session, event: { type: 'end', value: { kind: 'detached', reason: 'keine Antwort seit 2 s' } } });
    expect(job.run).toBe('detached');
    const context = { link: 'disconnected', reconnect: null, target: null, jobBusy: job.busy, detachedOn: job.ranOn, state: undefined } as const;
    expect(connectBlock({ kind: 'simulator' }, context)).toBe(DETACHED_BLOCK);
    expect(connectBlock(controller, context)).toBeNull();
    // An idle simulator says nothing about the job on the controller.
    expect(detachedEnd(job.ranOn, { kind: 'simulator' }, machine.status)).toBeNull();
    expect(detachedEnd(job.ranOn, controller, machine.status)).toEqual({ alarm: false });
  });
});

describe('job run', () => {
  /** Acks the started job up to `n` lines past the pierce of contour `c` (0-based). */
  function ackInto(session: number, c: number, n = 2) {
    const lines = fake.started.at(-1)!;
    const pierce = lines.flatMap((l, i) => (l.startsWith('M3') ? [i] : []))[c]!;
    fake.jobHandler?.({ session, event: { type: 'progress', value: { acked: pierce + n, total: lines.length } } });
  }
  const end = (session: number, value: JobEnd) => fake.jobHandler?.({ session, event: { type: 'end', value } });

  it('counts contour, share and time while it runs, also with the feed override', async () => {
    const { machine, job } = await fresh();
    await machine.connect({ kind: 'simulator' });
    report(machine.session);
    job.load('a.nc', PLATE_WITH_HOLE);
    await job.start();
    expect(job.runDisplay).toBe(true);
    expect(job.progress).toMatchObject({ contour: 1, total: 2, percent: 0 });
    ackInto(machine.session, 1);
    const at100 = job.progress!;
    expect(at100.contour).toBe(2);
    expect(at100.percent).toBeGreaterThan(0);
    machine.feedOverride = 50;
    expect(job.progress!.remaining).toBeGreaterThan(at100.remaining);
  });

  it('a stop keeps where it ended and offers that contour, until the status bar was tapped', async () => {
    const { machine, job } = await fresh();
    await machine.connect({ kind: 'simulator' });
    report(machine.session);
    job.load('a.nc', PLATE_WITH_HOLE);
    await job.start();
    ackInto(machine.session, 1);
    end(machine.session, { kind: 'cancelled' });
    expect(job.run).toBe('failed');
    expect(job.runDisplay).toBe(false);
    expect(job.outcome).toMatchObject({ kind: 'stopped', title: 'Gestoppt in Kontur 2 von 2', resume: { index: 1, number: 2 } });
    // The preview shows what was cut up to the stop.
    expect(job.sentT).toBeGreaterThan(0);
    expect(job.endSeen).toBe(false);
    job.markEndSeen();
    expect(job.endSeen).toBe(true);
    // Going on loads the rest job; the start is still the operator's.
    expect(job.resumeFrom(job.outcome!.resume!.index)).toBeNull();
    expect(job.resumedAt).toBe(2);
    expect(job.run).toBe('idle');
    expect(job.outcome).toBeNull();
    expect(fake.started).toHaveLength(1);
  });

  it('after an alarm in the first contour, goes on from the start of the whole job', async () => {
    const { machine, job } = await fresh();
    await machine.connect({ kind: 'simulator' });
    report(machine.session);
    job.load('a.nc', PLATE_WITH_HOLE);
    await job.start();
    ackInto(machine.session, 0);
    end(machine.session, { kind: 'alarm', code: 1 });
    expect(job.outcome).toMatchObject({ kind: 'aborted', title: 'Abgebrochen in Kontur 1 von 2', alarmSteps: true, resume: { index: 0, number: 1 } });
    expect(job.resumeFrom(0)).toBeNull();
    expect(job.run).toBe('idle');
    expect(job.resumedAt).toBe(0);
    expect(job.outcome).toBeNull();
  });

  it('a job the controller did not take has nothing to resume', async () => {
    const { machine, job } = await fresh();
    await machine.connect({ kind: 'simulator' });
    report(machine.session);
    job.load('a.nc', PLATE_WITH_HOLE);
    fake.failStart = true;
    await job.start();
    expect(job.outcome).toMatchObject({ title: 'Nicht gestartet', reason: 'Error: SD-Karte nicht beschreibbar', resume: null });
  });

  it('an outline run is no job run: no progress, no end to note', async () => {
    const { machine, job } = await fresh();
    await machine.connect({ kind: 'simulator' });
    report(machine.session);
    job.load('a.nc', PLATE_WITH_HOLE);
    await job.frame();
    expect(job.runDisplay).toBe(false);
    expect(job.progress).toBeNull();
    end(machine.session, { kind: 'cancelled' });
    expect(job.outcome).toBeNull();
    expect(job.endSeen).toBe(true);
  });

  it('a done job says so until noted, and the next start clears it', async () => {
    const { machine, job } = await fresh();
    await machine.connect({ kind: 'simulator' });
    report(machine.session);
    job.load('a.nc', PLATE_WITH_HOLE);
    await job.start();
    end(machine.session, { kind: 'done' });
    expect(job.outcome).toMatchObject({ kind: 'done', title: 'Fertig' });
    expect(job.endSeen).toBe(false);
    await job.start();
    expect(job.endSeen).toBe(true);
    expect(job.outcome).toBeNull();
  });

  it('a detached SD job moves on with the percentage the controller reports', async () => {
    const { machine, job } = await fresh();
    await machine.connect({ kind: 'controller', url: 'ws://192.168.0.190/' });
    report(machine.session);
    job.load('a.nc', PLATE_WITH_HOLE);
    await job.start();
    end(machine.session, { kind: 'detached', reason: 'keine Antwort seit 2 s' });
    expect(job.progress?.contour).toBe(1);
    job.sdPercent = 80;
    expect(job.progress?.contour).toBe(2);
    // Never back.
    job.sdPercent = 10;
    expect(job.progress?.contour).toBe(2);
    job.detachedEnded(false);
    expect(job.outcome).toMatchObject({ kind: 'aborted', resume: { index: 1, number: 2 } });
  });
});

describe('the last job run', () => {
  it('keeps its resume point over homing, a probe test and an outline run', async () => {
    const { machine, job } = await fresh();
    await machine.connect({ kind: 'simulator' });
    report(machine.session);
    job.load('a.nc', PLATE_WITH_HOLE);
    await job.start();
    const lines = fake.started.at(-1)!;
    const pierce = lines.flatMap((l, i) => (l.startsWith('M3') ? [i] : []))[1]!;
    fake.jobHandler?.({ session: machine.session, event: { type: 'progress', value: { acked: pierce + 2, total: lines.length } } });
    fake.jobHandler?.({ session: machine.session, event: { type: 'end', value: { kind: 'alarm', code: 1 } } });
    const at = job.outcome;
    expect(at?.resume).toEqual({ index: 1, number: 2 });
    const t = job.sentT;

    await machine.send('$H');
    report(machine.session);
    await job.sequence(['G91 G21', 'G38.2 Z-100 F300', 'G0 Z5', 'G90']);
    fake.jobHandler?.({ session: machine.session, event: { type: 'end', value: { kind: 'done' } } });
    await job.frame();
    // While the outline runs and after it: still the same way on.
    expect(job.outcome?.resume).toEqual({ index: 1, number: 2 });
    fake.jobHandler?.({ session: machine.session, event: { type: 'end', value: { kind: 'done' } } });
    expect(job.outcome).toEqual(at);
    expect(job.sentT).toBe(t);
    expect(job.runDisplay).toBe(false);
  });

  it('a detached SD job counts the hole cut only after the line behind its M5 was read', async () => {
    const { machine, job } = await fresh();
    await machine.connect({ kind: 'controller', url: 'ws://192.168.0.190/' });
    report(machine.session);
    job.load('a.nc', PLATE_WITH_HOLE);
    await job.start();
    fake.jobHandler?.({ session: machine.session, event: { type: 'end', value: { kind: 'detached', reason: 'keine Antwort seit 2 s' } } });
    const lines = fake.started.at(-1)!;
    let at = 0;
    const ends = lines.map((l) => (at += l.length + 1));
    const m5 = lines.indexOf('M5');
    job.sdPercent = Math.ceil((ends[m5]! / at) * 10_000) / 100; // M5 read, waiting for the planner
    expect(job.progress?.contour).toBe(1);
    job.sdPercent = Math.ceil((ends[m5 + 1]! / at) * 10_000) / 100 + 0.01;
    expect(job.progress?.contour).toBe(2);
  });
});

describe('restoreRotation', () => {
  it('brings back the angle and what was done for it, for the same job only', async () => {
    const { machine, job } = await fresh();
    await machine.connect({ kind: 'simulator' });
    report(machine.session);
    job.load('a.nc', PLATE_WITH_HOLE);
    job.setRotation(1.5);
    job.markPreviewSeen();
    const before = { ...job.stamps };
    job.setRotation(0);
    expect(job.stamps.previewSeen).toBe(false);
    job.restoreRotation(1.5, before);
    expect(job.rotation).toBe(1.5);
    expect(job.stamps.previewSeen).toBe(true);

    job.setRotation(0);
    vi.setSystemTime(new Date(2026, 11, 17, 10, 40));
    job.load('b.nc', PLATE_WITH_HOLE.replace('X50 Y50', 'X50 Y60'));
    job.restoreRotation(1.5, before);
    expect(job.rotation).toBe(1.5);
    expect(job.stamps.previewSeen).toBe(false);
  });
});
