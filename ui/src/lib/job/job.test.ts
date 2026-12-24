// The job store against a fake backend: where a job came from, and what happened with it before
// the start (list "Vor dem Start").
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JobEnd, MachineBackend, MachineStatus, SessionEvent, SessionJobEvent } from '../backend/types';
import { connectBlock, detachedEnd, disconnectFlow, disconnectWarning } from '../connection';
import { m } from '../i18n/i18n.svelte';
import { PLATE_WITH_HOLE } from './fixtures';
import { restTimes } from './preflight';

const fake = vi.hoisted(() => ({
  handler: null as ((ev: SessionEvent) => void) | null,
  jobHandler: null as ((ev: SessionJobEvent) => void) | null,
  started: [] as string[][],
  /** The next jobStart fails (the controller did not take the job). */
  failStart: false,
  /** How each job was to go out. */
  viaSd: [] as boolean[],
  /** Whether each job went out with ohmic sensing. */
  ohmic: [] as boolean[],
  /** The controller has a usable SD card. */
  sd: false,
  /** What the next disconnect answers: a reset went out. */
  reset: true,
  /** How each disconnect was asked for. */
  stops: [] as boolean[],
  /** What the next connect reports as running (a session taken over after a reload). */
  busy: null as 'stream' | 'sd' | null,
}));

vi.mock('../backend', () => {
  let session = 0;
  const backend: MachineBackend = {
    async setLanguage() {},
    async connect() {
      session += 1;
      return { session, url: 'ws://127.0.0.1:9000/', name: null, busy: fake.busy };
    },
    async disconnect(stop) {
      fake.stops.push(stop);
      return stop && fake.reset;
    },
    async send() {},
    async realtime() {},
    async onEvent(handler) {
      fake.handler = handler;
      return () => {};
    },
    async jobStart(lines, viaSd, ohmic) {
      if (fake.failStart) throw new Error('SD-Karte nicht beschreibbar');
      fake.started.push(lines);
      fake.viaSd.push(viaSd);
      fake.ohmic.push(ohmic);
    },
    async sdReady() {
      return fake.sd;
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
  const { notice } = await import('../notice.svelte');
  return { machine, job, notice };
}

function report(session: number, kind: 'idle' | 'run' | 'alarm' | 'jog' = 'idle', wco: MachineStatus['wco'] = { x: 100, y: 100, z: -15 }, sd: MachineStatus['sd'] = null, mpos = { x: 100, y: 100, z: -10 }) {
  const value: MachineStatus = {
    state: { kind },
    mpos,
    wpos: { x: 0, y: 0, z: 5 },
    wco,
    feed: 0,
    spindle: 0,
    pins: { limitX: false, limitY: false, limitZ: false, probe: false, toolsetter: false, door: false, hold: false, reset: false, cycleStart: false },
    overrides: null,
    sd,
  };
  fake.handler?.({ session, event: { type: 'message', value: { type: 'status', value } } });
}

/** Lets pending promises (the SD card question after the first report) settle. */
async function settle() {
  for (let i = 0; i < 5; i++) await Promise.resolve();
}

beforeEach(() => {
  fake.handler = null;
  fake.jobHandler = null;
  fake.started = [];
  fake.failStart = false;
  fake.viaSd = [];
  fake.ohmic = [];
  fake.sd = false;
  fake.reset = true;
  fake.stops = [];
  fake.busy = null;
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
    const { machine, job, notice } = await fresh();
    await machine.connect({ kind: 'simulator' });
    report(machine.session);
    job.load('a.nc', PLATE_WITH_HOLE);
    await job.frame();
    expect(fake.started).toHaveLength(1);
    expect(job.task).toBe('Umriss läuft');
    expect(job.load('b.nc', PLATE_WITH_HOLE)).toBe(false);
    expect(job.name).toBe('a.nc');
    vi.setSystemTime(new Date(2026, 11, 17, 10, 45));
    fake.jobHandler?.({ session: machine.session, event: { type: 'end', value: { kind: 'done' } } });
    expect(job.stamps.framedAt).toBe(Date.now());
    // Said in a notice: no result stays behind that reads as a job that ran.
    expect(job.result).toBeNull();
    expect(job.task).toBeNull();
    expect(notice.current?.text).toBe('Umriss abgefahren.');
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

  it('runs the outline with the laser crosshair: the torch goes that far aside', async () => {
    const plain = await fresh();
    await plain.machine.connect({ kind: 'simulator' });
    report(plain.machine.session);
    plain.job.load('a.nc', PLATE_WITH_HOLE);
    await plain.job.frame();
    const torchLines = fake.started.at(-1)!;

    const { machine, job } = await fresh();
    await machine.connect({ kind: 'simulator' });
    report(machine.session);
    job.load('a.nc', PLATE_WITH_HOLE);
    await job.frame({ x: 30, y: -20 });
    const shift = (l: string) => l.replace(/([XY])(-?[\d.]+)/g, (_, a: string, v: string) => `${a}${Number((Number(v) - (a === 'X' ? 30 : -20)).toFixed(3))}`);
    expect(fake.started.at(-1)).toEqual(torchLines.map((l) => (l.startsWith('G0 X') || l.startsWith('G0 Y') ? shift(l) : l)));
  });

  it('refuses the laser outline when the torch would leave the travel', async () => {
    const { machine, job, notice } = await fresh();
    await machine.connect({ kind: 'simulator' });
    report(machine.session);
    job.load('a.nc', PLATE_WITH_HOLE);
    const before = fake.started.length;
    await job.frame({ x: 250, y: 0 });
    expect(fake.started).toHaveLength(before);
    expect(notice.current?.tone).toBe('warn');
  });

  it('runs the outline while the Z zero is not set yet, below the top of the travel', async () => {
    const { machine, job } = await fresh();
    await machine.connect({ kind: 'simulator' });
    report(machine.session, 'idle', { x: 100, y: 100, z: 0 });
    job.load('a.nc', PLATE_WITH_HOLE);
    // Z0 at the top is "not set yet", no error: "Oberfläche antasten" sets it before the start.
    expect(job.errors).toEqual([]);
    await job.frame();
    expect(fake.started.at(-1)?.slice(0, 2)).toEqual(['G90 G21 G54', 'G0 Z-1']);
  });

  it('a probe test shows while it runs and ends in a notice, with the reason when stopped or alarmed', async () => {
    const { machine, job, notice } = await fresh();
    await machine.connect({ kind: 'simulator' });
    report(machine.session);
    const lines = ['G91 G21', 'G38.2 Z-30 F300', 'G0 Z5', 'G90'];
    const done = job.testProbe(lines);
    await vi.waitFor(() => expect(fake.started).toHaveLength(1));
    expect(job.task).toBe('Antasten wird getestet …');
    fake.jobHandler?.({ session: machine.session, event: { type: 'end', value: { kind: 'done' } } });
    await done;
    expect(notice.current).toMatchObject({ tone: 'info', text: 'Antasten getestet: Der Schwimmer hat ausgelöst.' });
    expect(job.result).toBeNull();
    expect(job.task).toBeNull();

    const stopped = job.testProbe(lines);
    await vi.waitFor(() => expect(fake.started).toHaveLength(2));
    fake.jobHandler?.({ session: machine.session, event: { type: 'end', value: { kind: 'cancelled' } } });
    await stopped;
    expect(notice.current).toMatchObject({ tone: 'warn', text: 'Antasten testen abgebrochen (Gestoppt).' });

    const alarmed = job.testProbe(lines);
    await vi.waitFor(() => expect(fake.started).toHaveLength(3));
    fake.jobHandler?.({ session: machine.session, event: { type: 'end', value: { kind: 'alarm', code: 5 } } });
    await alarmed;
    expect(notice.current).toMatchObject({ tone: 'warn', text: 'Antasten testen abgebrochen (Antasten: kein Blech gefunden).' });
    expect(job.result).toBeNull();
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
  it('a new angle undoes the outline run, never the preview (it belongs to the job)', async () => {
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
    expect(job.stamps).toMatchObject({ previewSeen: true, framedAt: null });
  });
});

describe('start', () => {
  it('is refused for a program with characters beyond ASCII outside its comments', async () => {
    const { machine, job } = await fresh();
    await machine.connect({ kind: 'simulator' });
    report(machine.session);
    job.load('a.nc', PLATE_WITH_HOLE.replace('G0 X25 Y20', 'G0 X25 Y20 ſ0'));
    expect(job.errors).toContainEqual(expect.objectContaining({ text: 'Zeichen wie Umlaute außerhalb eines Kommentars; die Steuerung liest sie als Sofortbefehl', line: 6 }));
    await job.start();
    expect(fake.started).toEqual([]);
    // In a comment it is fine: comments are not sent.
    job.load('b.nc', PLATE_WITH_HOLE.replace('(Loch)', '(Loch für Größe)'));
    expect(job.errors).toEqual([]);
    await job.start();
    expect(fake.started).toHaveLength(1);
  });

  it('stamps the end of a run that cut and keeps the preview seen (a new sheet); a refused start cut nothing', async () => {
    const { machine, job } = await fresh();
    await machine.connect({ kind: 'simulator' });
    report(machine.session);
    job.load('a.nc', PLATE_WITH_HOLE);
    job.markPreviewSeen();
    fake.failStart = true;
    await job.start();
    expect(job.stamps).toMatchObject({ doneAt: null, previewSeen: true });
    fake.failStart = false;
    await job.start();
    vi.setSystemTime(new Date(2026, 11, 17, 10, 50));
    fake.jobHandler?.({ session: machine.session, event: { type: 'end', value: { kind: 'cancelled' } } });
    expect(job.stamps).toMatchObject({ doneAt: Date.now(), previewSeen: true });
    // A resume still works after the stop.
    expect(job.resumeFrom(1)).toBeNull();
    expect(job.resumedAt).toBe(2);
  });

  it('is refused unless connected, idle and the report fresh', async () => {
    const { machine, job } = await fresh();
    job.load('a.nc', PLATE_WITH_HOLE);
    await job.start(); // not connected
    await machine.connect({ kind: 'simulator' });
    report(machine.session, 'alarm');
    await job.start();
    report(machine.session, 'run');
    await job.start();
    report(machine.session);
    await vi.advanceTimersByTimeAsync(2000); // no report since: stale
    await job.start();
    expect(fake.started).toEqual([]);
    expect(job.run).toBe('idle');
    report(machine.session);
    await job.start();
    expect(fake.started).toHaveLength(1);
  });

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
    expect(connectBlock({ kind: 'simulator' }, context)).toBe(m().connection.block.detached);
    expect(connectBlock(controller, context)).toBeNull();
    // An idle simulator says nothing about the job on the controller.
    expect(detachedEnd(job.ranOn, { kind: 'simulator' }, machine.status)).toBeNull();
    expect(detachedEnd(job.ranOn, controller, machine.status)).toEqual({ alarm: false });
  });
  /** A detached SD job on the controller, still connected and reporting it; then "Trennen" with a choice. */
  async function disconnectDetached(choice: 'goes on' | 'stop') {
    const { machine, job } = await fresh();
    await machine.connect({ kind: 'controller', url: 'ws://192.168.0.190/' });
    report(machine.session);
    job.load('a.nc', PLATE_WITH_HOLE);
    await job.start();
    fake.jobHandler?.({ session: machine.session, event: { type: 'end', value: { kind: 'detached', reason: 'keine Antwort seit 2 s' } } });
    report(machine.session, 'run', undefined, { percent: 40, file: 'kerf-job.nc' });
    // What DisconnectButton does: ask, then run the operator's choice.
    const w = disconnectWarning({ run: job.run, link: machine.link, adopted: job.adopted, status: machine.status, waited: false })!;
    expect(w.waiting).toBeNull();
    const c = w.choices.find((x) => x.stop === (choice === 'stop'))!;
    const warned: string[] = [];
    await disconnectFlow(c, { disconnect: (stop) => machine.disconnect(stop), stopped: () => job.stoppedOnDisconnect(), warn: (t) => warned.push(t) });
    job.connectionLost(false); // App's effect on the closed link
    return { job, warned };
  }

  it('ends when the operator stops it on disconnect and the reset went out', async () => {
    const { job, warned } = await disconnectDetached('stop');
    expect(fake.stops).toEqual([true]);
    expect(job.run).toBe('failed');
    expect(job.result).toBe('Beim Trennen angehalten. Die Maschine braucht eine Referenzfahrt.');
    expect(job.busy).toBe(false);
    expect(warned).toEqual([]);
  });

  it('stays running and warns when the stop sent no reset', async () => {
    fake.reset = false;
    const { job, warned } = await disconnectDetached('stop');
    expect(job.run).toBe('detached');
    expect(job.busy).toBe(true);
    expect(warned).toEqual([m().connection.ask.mayRunOn]);
  });

  it('goes on when the operator leaves it running', async () => {
    const { job, warned } = await disconnectDetached('goes on');
    expect(fake.stops).toEqual([false]);
    expect(job.run).toBe('detached');
    expect(warned).toEqual([]);
  });
});

describe('a job taken over after a reload', () => {
  const CONTROLLER = { kind: 'controller', url: 'ws://192.168.0.190/' } as const;
  const facts = (job: { run: string; adopted: 'stream' | 'sd' | null }, machine: { link: 'connected' | 'connecting' | 'disconnected'; status: MachineStatus | null }) => ({
    run: job.run,
    adopted: job.adopted,
    link: machine.link,
    status: machine.status,
    waited: false,
  });

  it('shows a file job as running, asks before disconnecting and ends with the report', async () => {
    const { machine, job } = await fresh();
    job.load('a.nc', PLATE_WITH_HOLE);
    const stamps = job.stamps;
    fake.busy = 'sd';
    await machine.connect(CONTROLLER);
    expect(job.run).toBe('detached');
    expect(job.adopted).toBe('sd');
    expect(job.busy).toBe(true);
    expect(job.result).toBe('Ein Job läuft (von vorher)');
    expect(job.runDisplay).toBe(false);
    expect(job.progress).toBeNull();
    expect(job.load('b.nc', PLATE_WITH_HOLE)).toBe(false);
    // No report yet: the choices wait for one.
    expect(disconnectWarning(facts(job, machine))?.waiting).toBe(m().connection.ask.waitForStatus);
    report(machine.session, 'run', undefined, { percent: 42, file: 'kerf-job.nc' });
    expect(disconnectWarning(facts(job, machine))?.choices.map((c) => c.label)).toEqual(['Trennen, Job läuft weiter', 'Job anhalten und trennen']);
    const t = Date.now();
    for (const dt of [0, 600, 1200, 1800]) {
      report(machine.session, 'idle');
      job.detachedReport(machine.target, machine.status, t + dt);
    }
    expect(job.run).toBe('done');
    expect(job.adopted).toBeNull();
    expect(job.result).toBe('Der Job von vorher ist zu Ende. Kerf hat ihn nicht verfolgt, Werkstück prüfen.');
    // The loaded job did not run: its stamps stay.
    expect(job.stamps).toEqual(stamps);
    expect(job.outcome).toBeNull();
  });

  it('a job the backend sends can only be stopped, and ends with its job event', async () => {
    const { machine, job } = await fresh();
    fake.busy = 'stream';
    await machine.connect(CONTROLLER);
    report(machine.session, 'run');
    const w = disconnectWarning(facts(job, machine));
    expect(w?.text).toContain('Ein Job läuft (von vorher)');
    expect(w?.choices).toEqual([{ label: 'Trennen und Job abbrechen', stop: true }]);
    fake.jobHandler?.({ session: machine.session, event: { type: 'end', value: { kind: 'done' } } });
    expect(job.run).toBe('done');
    expect(job.result).toBe('Der Job von vorher ist zu Ende. Kerf hat ihn nicht verfolgt, Werkstück prüfen.');
  });

  it('stopped on disconnect ends it', async () => {
    const { machine, job } = await fresh();
    fake.busy = 'sd';
    await machine.connect(CONTROLLER);
    report(machine.session, 'run', undefined, { percent: 42, file: 'kerf-job.nc' });
    const c = disconnectWarning(facts(job, machine))!.choices.find((x) => x.stop)!;
    await disconnectFlow(c, { disconnect: (stop) => machine.disconnect(stop), stopped: () => job.stoppedOnDisconnect(), warn: () => {} });
    expect(job.run).toBe('failed');
    expect(job.adopted).toBeNull();
    expect(job.result).toBe('Beim Trennen angehalten. Die Maschine braucht eine Referenzfahrt.');
  });

  it('a job the backend sends is not ended by Idle reports (pierce dwell, arc wait)', async () => {
    const { machine, job } = await fresh();
    fake.busy = 'stream';
    await machine.connect(CONTROLLER);
    const t = Date.now();
    for (let i = 0; i < 20; i++) {
      report(machine.session, i % 4 === 0 ? 'run' : 'idle');
      job.detachedReport(machine.target, machine.status, t + i * 200);
    }
    // One Idle report alone would have ended it before (App called detachedEnd per report).
    expect(detachedEnd(job.ranOn, machine.target, machine.status)).toEqual({ alarm: false });
    expect(job.run).toBe('detached');
    expect(job.adopted).toBe('stream');
  });

  it('a file job ends only after several Idle reports in a row without SD, not on one', async () => {
    const { machine, job } = await fresh();
    fake.busy = 'sd';
    await machine.connect(CONTROLLER);
    const t = Date.now();
    const feed = (kind: 'idle' | 'run', sd: boolean, dt: number) => {
      report(machine.session, kind, undefined, sd ? { percent: 50, file: 'kerf-job.nc' } : null);
      job.detachedReport(machine.target, machine.status, t + dt);
    };
    feed('run', true, 0);
    feed('idle', true, 200); // a dwell reported with the SD field: never an end
    feed('idle', false, 400); // a single Idle without SD (a gap in the report)
    feed('idle', false, 600);
    feed('run', true, 800);
    expect(job.run).toBe('detached');
    feed('idle', false, 1000);
    feed('idle', false, 1600);
    expect(job.run).toBe('detached');
    feed('idle', false, 2600);
    expect(job.run).toBe('done');
  });

  it('a file job ends at once in an alarm', async () => {
    const { machine, job } = await fresh();
    fake.busy = 'sd';
    await machine.connect(CONTROLLER);
    report(machine.session, 'alarm');
    job.detachedReport(machine.target, machine.status);
    expect(job.run).toBe('failed');
    expect(job.result).toBe('Der Job von vorher wurde abgebrochen (Alarm). Werkstück prüfen.');
  });

  it('a new session adopts nothing', async () => {
    const { machine, job } = await fresh();
    await machine.connect(CONTROLLER);
    expect(job.run).toBe('idle');
    expect(job.adopted).toBeNull();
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

  it('a rest job remembers when it was made and after which run, until its own run ends', async () => {
    const { machine, job } = await fresh();
    await machine.connect({ kind: 'simulator' });
    report(machine.session);
    job.load('a.nc', PLATE_WITH_HOLE);
    await job.start();
    ackInto(machine.session, 1);
    end(machine.session, { kind: 'cancelled' });
    const stopped = job.stamps.doneAt;
    expect(stopped).toBe(Date.now());
    vi.setSystemTime(new Date(2026, 11, 17, 10, 35));
    expect(job.resumeFrom(1)).toBeNull();
    expect(job.restMade).toEqual({ at: Date.now(), after: stopped });
    expect(restTimes(job.stamps.doneAt, job.restMade)).toEqual({ doneAt: null, restAfter: stopped });
    // The rest job runs to Fertig: now it was cut, and a new zero is a new sheet.
    vi.setSystemTime(new Date(2026, 11, 17, 10, 40));
    report(machine.session);
    await job.start();
    expect(job.run).toBe('running');
    end(machine.session, { kind: 'done' });
    expect(restTimes(job.stamps.doneAt, job.restMade)).toEqual({ doneAt: Date.now(), restAfter: null });
    job.restoreFull();
    expect(job.restMade).toBeNull();
  });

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
    expect(job.outcome).toMatchObject({ kind: 'stopped', title: 'Gestoppt in Kontur 2 von 2' });
    expect(job.stopPoint).toMatchObject({ contour: 2, cause: 'stop' });
    // The preview shows what was cut up to the stop.
    expect(job.sentT).toBeGreaterThan(0);
    expect(job.endSeen).toBe(false);
    job.markEndSeen();
    expect(job.endSeen).toBe(true);
    // Going on loads the rest job; the start is still the operator's.
    expect(job.resumeFrom(job.stopPoint!.contour - 1)).toBeNull();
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
    expect(job.outcome).toMatchObject({ kind: 'aborted', title: 'Abgebrochen in Kontur 1 von 2' });
    expect(job.stopPoint).toMatchObject({ contour: 1, cause: 'alarm' });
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
    expect(job.outcome).toMatchObject({ title: 'Nicht gestartet', reason: 'Error: SD-Karte nicht beschreibbar' });
    expect(job.stopPoint).toBeNull();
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
    expect(job.outcome).toMatchObject({ kind: 'aborted' });
    expect(job.stopPoint?.contour).toBe(2);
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
    expect(job.stopPoint?.contour).toBe(2);
    const t = job.sentT;

    await machine.send('$H');
    report(machine.session);
    const result = job.result;
    const probed = job.sequence(['G91 G21', 'G38.2 Z-100 F300', 'G0 Z5', 'G90'], () => 'Antasten wird getestet …');
    await vi.waitFor(() => expect(fake.started.at(-1)?.[1]).toBe('G38.2 Z-100 F300'));
    fake.jobHandler?.({ session: machine.session, event: { type: 'end', value: { kind: 'done' } } });
    expect(await probed).toBeNull();
    expect(job.result).toBe(result); // the stopped job's, not "Fertig"
    await job.frame();
    // While the outline runs and after it: still the same way on.
    expect(job.stopPoint?.contour).toBe(2);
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
  it('brings back the angle and the outline run done for it, for the same job only', async () => {
    const { machine, job } = await fresh();
    await machine.connect({ kind: 'simulator' });
    report(machine.session);
    job.load('a.nc', PLATE_WITH_HOLE);
    job.setRotation(1.5);
    job.stamps = { ...job.stamps, framedAt: Date.now() };
    const before = { ...job.stamps };
    job.setRotation(0);
    expect(job.stamps.framedAt).toBeNull();
    job.restoreRotation(1.5, before);
    expect(job.rotation).toBe(1.5);
    expect(job.stamps.framedAt).toBe(before.framedAt);

    job.setRotation(0);
    vi.setSystemTime(new Date(2026, 11, 17, 10, 40));
    job.load('b.nc', PLATE_WITH_HOLE.replace('X50 Y50', 'X50 Y60'));
    job.restoreRotation(1.5, before);
    expect(job.rotation).toBe(1.5);
    expect(job.stamps.framedAt).toBeNull();
  });
});

describe('what start sends', () => {
  /** A job with a header, a line number, comments of both kinds and blank lines. */
  const FILE = '%\n(Kopf)\nN10 G0 X10 (a) Y5 ; rest\nG38.2 Z-5 F500\n\nM3\nG1 X20 F1000\nM5\n%';

  it('the preamble, then each line without comments, blanks and %', async () => {
    const { machine, job } = await fresh();
    const { JOB_PREAMBLE } = await import('./job.svelte');
    await machine.connect({ kind: 'simulator' });
    report(machine.session);
    job.load('a.nc', FILE);
    expect(job.errors).toEqual([]);
    await job.start();
    expect(fake.started).toEqual([[JOB_PREAMBLE, 'N10 G0 X10 Y5', 'G38.2 Z-5 F500', 'M3', 'G1 X20 F1000', 'M5']]);
    expect(JOB_PREAMBLE).toBe('G90 G21 G17 G94 G54');
    expect(fake.viaSd).toEqual([false]);
  });

  it('the program turned to the sheet, not the file as opened', async () => {
    const { machine, job } = await fresh();
    const { JOB_PREAMBLE } = await import('./job.svelte');
    const { sendableLines } = await import('./program');
    await machine.connect({ kind: 'simulator' });
    report(machine.session);
    job.load('a.nc', FILE);
    job.setRotation(90);
    await job.start();
    const sent = fake.started[0]!;
    expect(sent).toEqual([JOB_PREAMBLE, ...sendableLines(job.effectiveText)]);
    expect(sent[1]).not.toBe('N10 G0 X10 Y5');
    expect(sent).toHaveLength(6);
  });

  it('a rest job after its own way there; its lines still count from the file', async () => {
    const { machine, job } = await fresh();
    const { sendableLines } = await import('./program');
    await machine.connect({ kind: 'simulator' });
    report(machine.session);
    job.load('a.nc', PLATE_WITH_HOLE);
    expect(job.resumeFrom(1)).toBeNull();
    await job.start();
    const sent = fake.started[0]!;
    const rest = sendableLines(job.effectiveText);
    expect(sent.slice(-rest.length)).toEqual(rest);
    // After the modes: torch off, up to the top, then over to where the rest begins.
    expect(sent.slice(1, 3)).toEqual(['M5', 'G53 G0 Z-1']);
    expect(sent[sent.length - rest.length - 1]).toBe('G0 X-2 Y0');
    fake.jobHandler?.({ session: machine.session, event: { type: 'progress', value: { acked: sent.length - rest.length, total: sent.length } } });
    expect(job.currentLine).toBe(0);
  });

  it('the pictures of a rest job show the way that is sent, from where the torch stands', async () => {
    const { machine, job } = await fresh();
    job.load('a.nc', PLATE_WITH_HOLE);
    expect(job.shown).toEqual(job.program);
    expect(job.resumeFrom(1)).toBeNull();
    // Not connected: nobody knows where the torch stands, so no way is drawn, least of all from the zero.
    expect(job.showsWay).toBe(false);
    expect(job.shown!.moves[0]!.from.slice(0, 2)).toEqual([-2, 0]);
    const torchAt = (x: number, y: number, kind: 'idle' | 'jog' | 'run' = 'idle') => report(machine.session, kind, undefined, null, { x, y, z: -40 });
    const first = () => job.shown!.moves.find((mv) => mv.from[0] !== mv.to[0] || mv.from[1] !== mv.to[1])!;
    await machine.connect({ kind: 'simulator' });
    torchAt(300, 200);
    const [ox, oy, oz] = job.wco!;
    expect(job.shown!.moves[0]).toMatchObject({ line: 0, from: [300 - ox, 200 - oy, -40 - oz] });
    expect(first()).toMatchObject({ line: 0, kind: 'rapid', to: [-2, 0, -1 - oz] });
    expect(job.showsWay).toBe(true);
    // Only the way is added: the lines and the length of the job stay.
    const sideways = (p: typeof job.program) => p!.moves.filter((mv) => mv.line && mv.kind !== 'rapid').length;
    expect(sideways(job.shown)).toBe(sideways(job.program));
    expect(job.shown!.bounds!.maxX).toBeLessThan(200);

    // While it moves the way stays; at rest again it follows. Once the job runs it is the one sent.
    torchAt(350, 200, 'jog');
    expect(first().from[0]).toBe(300 - ox);
    torchAt(350, 200);
    expect(first().from[0]).toBe(350 - ox);
    await job.start();
    torchAt(10, 20, 'run');
    expect(job.run).toBe('running');
    expect(first().from[0]).toBe(350 - ox);
    expect(job.sentT).toBe(0);
  });

  it('goes by SD card when the controller has a usable one', async () => {
    const { machine, job } = await fresh();
    fake.sd = true;
    await machine.connect({ kind: 'controller', url: 'ws://192.168.0.190/' });
    report(machine.session);
    await settle();
    expect(machine.sd).toBe('ready');
    job.load('a.nc', PLATE_WITH_HOLE);
    await job.start();
    expect(fake.viaSd).toEqual([true]);
    expect(job.via).toBe('sd');
  });
});

describe('start refuses', () => {
  async function ready() {
    const { machine, job } = await fresh();
    await machine.connect({ kind: 'simulator' });
    report(machine.session);
    return { machine, job };
  }

  it('a job with an error', async () => {
    const { job } = await ready();
    // X −150 in work coordinates is X −50 on the machine: outside the travel.
    job.load('a.nc', PLATE_WITH_HOLE.replace('G0 X-2 Y0', 'G0 X-150 Y0'));
    expect(job.errors.length).toBeGreaterThan(0);
    await job.start();
    expect(fake.started).toEqual([]);
    expect(job.run).toBe('idle');
    expect(job.stamps.started).toBe(false);
  });

  it('while a new zero is still on its way', async () => {
    const { machine, job } = await ready();
    job.load('a.nc', PLATE_WITH_HOLE);
    await machine.setOffset('G10 L20 P1 X0 Y0');
    expect(machine.offsetPending).toBe(true);
    await job.start();
    await job.frame();
    expect(fake.started).toEqual([]);
    expect(job.run).toBe('idle');
  });

  it('while the work offset is not known', async () => {
    const { machine, job } = await fresh();
    await machine.connect({ kind: 'simulator' });
    report(machine.session, 'idle', null);
    job.load('a.nc', PLATE_WITH_HOLE);
    expect(job.wco).toBeNull();
    await job.start();
    await job.frame();
    expect(fake.started).toEqual([]);
    expect(job.run).toBe('idle');
  });
});

describe('frame', () => {
  /** Safe height 3 mm only, so the outline's own height decides. */
  const LOW = 'G90 G21\nG0 Z3\nG0 X10 Y10\nG38.2 Z-50 F1000\nG10 L20 P1 Z-1.5\nG0 Z3\nM3\nG1 Z1.5 F500\nG1 X40 F1000\nG1 Y30\nM5\nG0 Z3';

  it('goes round the bounds at 15 mm, lower where the top of travel is closer', async () => {
    const { machine, job } = await fresh();
    await machine.connect({ kind: 'simulator' });
    report(machine.session, 'idle', { x: 100, y: 100, z: -40 });
    job.load('a.nc', LOW);
    expect(job.program!.bounds).toEqual({ minX: 0, minY: 0, maxX: 40, maxY: 30 });
    await job.frame();
    expect(fake.started[0]).toEqual(['G90 G21 G54', 'G0 Z15', 'G0 X0 Y0', 'G0 X40', 'G0 Y30', 'G0 X0', 'G0 Y0']);
    fake.jobHandler?.({ session: machine.session, event: { type: 'end', value: { kind: 'done' } } });

    // Work zero 5 mm below the top: 1 mm below the top of travel is Z 4.
    report(machine.session, 'idle', { x: 100, y: 100, z: -5 });
    expect(job.checks!.summary[0]!.ok).toBe(true);
    await job.frame();
    expect(fake.started[1]![1]).toBe('G0 Z4');
    expect(fake.started[1]!.slice(2)).toEqual(fake.started[0]!.slice(2));
  });

  it('is refused when the job leaves the travel', async () => {
    const { machine, job } = await fresh();
    await machine.connect({ kind: 'simulator' });
    // The reference job is 52 mm wide: from X 1490 it runs off the table.
    report(machine.session, 'idle', { x: 1490, y: 100, z: -15 });
    job.load('a.nc', PLATE_WITH_HOLE);
    expect(job.checks!.summary[0]!.ok).toBe(false);
    await job.frame();
    expect(fake.started).toEqual([]);
    expect(job.run).toBe('idle');
  });
});

describe('connection lost during a run', () => {
  it('ends a streamed job', async () => {
    const { machine, job } = await fresh();
    await machine.connect({ kind: 'simulator' });
    report(machine.session);
    job.load('a.nc', PLATE_WITH_HOLE);
    await job.start();
    job.connectionLost(true);
    expect(job.run).toBe('failed');
    expect(job.result).toBe('Abgebrochen: Verbindung getrennt');
    expect(job.outcome).toMatchObject({ kind: 'aborted', reason: 'Verbindung getrennt' });
  });

  it('keeps the end as a fact, so its text follows a language switch', async () => {
    const { machine, job } = await fresh();
    const { locale } = await import('../i18n/i18n.svelte');
    await machine.connect({ kind: 'simulator' });
    report(machine.session);
    job.load('a.nc', PLATE_WITH_HOLE);
    await job.start();
    job.connectionLost(true);
    expect(job.note).toEqual({ kind: 'disconnected' });
    locale.lang = 'en';
    try {
      expect(job.result).toBe('Aborted: Connection lost');
      expect(job.outcome).toMatchObject({ kind: 'aborted', title: 'Aborted at contour 1 of 2', reason: 'Connection lost' });
    } finally {
      locale.lang = 'de';
    }
  });

  it('an SD job goes on when the link dropped, not when Kerf disconnected', async () => {
    const { machine, job } = await fresh();
    fake.sd = true;
    await machine.connect({ kind: 'controller', url: 'ws://192.168.0.190/' });
    report(machine.session);
    await settle();
    job.load('a.nc', PLATE_WITH_HOLE);
    await job.start();
    job.connectionLost(true);
    expect(job.run).toBe('detached');
    expect(job.busy).toBe(true);
    job.connectionLost(true); // only a running job is affected
    expect(job.run).toBe('detached');

    // Disconnecting on purpose resets the controller: the job is over.
    job.detachedEnded(false);
    await job.start();
    expect(job.run).toBe('running');
    job.connectionLost(false);
    expect(job.run).toBe('failed');
  });

  it('a detached SD job keeps the machine controls locked after the reconnect', async () => {
    const { machine, job } = await fresh();
    const { jogBlock } = await import('../jog');
    fake.sd = true;
    const controller = { kind: 'controller', url: 'ws://192.168.0.190/' } as const;
    await machine.connect(controller);
    report(machine.session);
    await settle();
    job.load('a.nc', PLATE_WITH_HOLE);
    await job.start();
    job.connectionLost(true);
    await machine.connect(controller);
    report(machine.session, 'run', undefined, { percent: 40, file: 'kerf-job.nc' });
    expect(machine.link).toBe('connected');
    expect(job.run).toBe('detached');
    expect(job.busy).toBe(true);
    const facts = { connected: true, stale: false, run: job.run, state: machine.status?.state.kind };
    expect(jogBlock(facts)).toBe('Ein Job läuft');
    // Even a controller that looks idle in between does not unlock a job Kerf did not see end.
    expect(jogBlock({ ...facts, state: 'idle' })).toBe('Ein Job läuft');
  });
});

describe('a rejected line', () => {
  const end = (session: number, value: JobEnd) => fake.jobHandler?.({ session, event: { type: 'end', value } });
  /** Index of the sent line that starts with `start`. */
  const sentIndex = (start: string) => fake.started.at(-1)!.findIndex((l) => l.startsWith(start));

  it('is named by its line in the opened file, the preamble as such', async () => {
    const { machine, job } = await fresh();
    await machine.connect({ kind: 'simulator' });
    report(machine.session);
    job.load('a.nc', PLATE_WITH_HOLE);
    await job.start();
    end(machine.session, { kind: 'rejected', index: sentIndex('G1 X50 Y0'), code: 20 });
    expect(job.result).toBe('Abgebrochen: Zeile 27 abgelehnt (error:20 – G-Code wird nicht unterstützt)');
    await job.start();
    end(machine.session, { kind: 'rejected', index: 0, code: 20 });
    expect(job.result).toBe('Abgebrochen: Vorbereitung vor dem Job abgelehnt (error:20 – G-Code wird nicht unterstützt)');
  });

  it('in a rest job, still by its line in the opened file', async () => {
    const { machine, job } = await fresh();
    await machine.connect({ kind: 'simulator' });
    report(machine.session);
    job.load('a.nc', PLATE_WITH_HOLE);
    expect(job.resumeFrom(1)).toBeNull();
    await job.start();
    const i = sentIndex('G1 X50 Y0');
    expect(i).toBeGreaterThan(0);
    end(machine.session, { kind: 'rejected', index: i, code: 20 });
    expect(job.result).toBe('Abgebrochen: Zeile 27 abgelehnt (error:20 – G-Code wird nicht unterstützt)');
  });

  it('of an SD job, as that line or a later one', async () => {
    const { machine, job } = await fresh();
    fake.sd = true;
    await machine.connect({ kind: 'controller', url: 'ws://192.168.0.190/' });
    report(machine.session);
    await settle();
    job.load('a.nc', PLATE_WITH_HOLE);
    await job.start();
    end(machine.session, { kind: 'rejected', index: sentIndex('G1 X50 Y0'), code: 22 });
    expect(job.result).toBe('Abgebrochen: Zeile 27 oder eine spätere abgelehnt (error:22 – Vorschub fehlt (F-Wert angeben))');
  });

  it('of an outline run, by its command', async () => {
    const { machine, job } = await fresh();
    await machine.connect({ kind: 'simulator' });
    report(machine.session);
    job.load('a.nc', PLATE_WITH_HOLE);
    await job.frame();
    end(machine.session, { kind: 'rejected', index: 2, code: 15 });
    const { notice } = await import('../notice.svelte');
    expect(notice.current).toMatchObject({ tone: 'warn', text: 'Umriss abfahren abgebrochen (Befehl 3 abgelehnt (error:15 – Ziel liegt außerhalb des Verfahrwegs)).' });
    expect(job.result).toBeNull();
  });
});

describe('the end of a detached SD job', () => {
  async function detached() {
    const { machine, job } = await fresh();
    await machine.connect({ kind: 'controller', url: 'ws://192.168.0.190/' });
    report(machine.session);
    job.load('a.nc', PLATE_WITH_HOLE);
    await job.start();
    fake.jobHandler?.({ session: machine.session, event: { type: 'end', value: { kind: 'detached', reason: 'keine Antwort seit 2 s' } } });
    expect(job.run).toBe('detached');
    return job;
  }

  it('a file not read to its end is no finished job', async () => {
    const job = await detached();
    job.sdPercent = 60;
    job.detachedEnded(false);
    expect(job.run).toBe('failed');
    expect(job.result).toBe('Job während der Unterbrechung beendet oder abgebrochen (zuletzt 60 % gelesen). Werkstück prüfen.');
    expect(job.outcome).toMatchObject({ kind: 'aborted' });
  });

  it('an alarm says the job was cut short', async () => {
    const job = await detached();
    job.sdPercent = 100;
    job.detachedEnded(true);
    expect(job.run).toBe('failed');
    expect(job.result).toBe('Steuerung steht im Alarm; der Job wurde während der Unterbrechung abgebrochen.');
  });

  it('counts as done from 99.5 % read', async () => {
    const short = await detached();
    short.sdPercent = 99.4;
    short.detachedEnded(false);
    expect(short.run).toBe('failed');
    const full = await detached();
    full.sdPercent = 99.5;
    full.detachedEnded(false);
    expect(full.run).toBe('done');
    expect(full.outcome).toMatchObject({ kind: 'done', title: 'Fertig' });
  });

  it('only a detached job can end that way', async () => {
    const { job } = await fresh();
    job.detachedEnded(false);
    expect(job.run).toBe('idle');
  });
});

describe('job events', () => {
  it('from an earlier connection are ignored', async () => {
    const { machine, job } = await fresh();
    await machine.connect({ kind: 'simulator' });
    report(machine.session);
    job.load('a.nc', PLATE_WITH_HOLE);
    await job.start();
    fake.jobHandler?.({ session: machine.session - 1, event: { type: 'progress', value: { acked: 9, total: 30 } } });
    fake.jobHandler?.({ session: machine.session - 1, event: { type: 'end', value: { kind: 'done' } } });
    expect(job.acked).toBe(0);
    expect(job.run).toBe('running');
  });
});
