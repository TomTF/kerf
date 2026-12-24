// The phase "Unterbrochen" against a fake backend: what ends it, what keeps it, what it locks.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JobEvent, MachineBackend, MachineStatus, Message, SessionEvent, SessionJobEvent } from './backend/types';
import { PLATE_WITH_HOLE } from './job/fixtures';

const fake = vi.hoisted(() => ({
  handler: null as ((ev: SessionEvent) => void) | null,
  jobHandler: null as ((ev: SessionJobEvent) => void) | null,
  sent: [] as string[],
  started: [] as string[][],
  /** What the next connect reports running on the controller (a job from before a reload). */
  busy: null as 'stream' | 'sd' | null,
  refuse: false,
}));

vi.mock('./backend', () => {
  let session = 0;
  const backend: MachineBackend = {
    async setLanguage() {},
    async connect() {
      session += 1;
      return { session, url: 'ws://127.0.0.1:9000/', name: null, busy: fake.busy };
    },
    async disconnect() {
      return false;
    },
    async send(line) {
      fake.sent.push(line);
    },
    async realtime() {},
    async onEvent(handler) {
      fake.handler = handler;
      return () => {};
    },
    async jobStart(lines) {
      if (fake.refuse) throw new Error('Steuerung beschäftigt');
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

const MPOS = { x: 452, y: 233.5, z: -12 };
const WCO = { x: 5.853, y: 25.802, z: -15.8 };

/** Lets the awaited answers of the store come in. */
const answers = () => vi.advanceTimersByTimeAsync(0);

/** A browser storage that outlives a reload (vi.resetModules). */
function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
    data,
  };
}

async function fresh() {
  vi.resetModules();
  const { machine } = await import('./machine.svelte');
  const { job } = await import('./job/job.svelte');
  const { notice } = await import('./notice.svelte');
  const { zeroing } = await import('./zeroing.svelte');
  const { phase } = await import('./phase-state.svelte');
  await machine.connect({ kind: 'simulator' });
  const message = async (value: Message) => {
    fake.handler?.({ session: machine.session, event: { type: 'message', value } });
    await answers();
  };
  const report = async (kind: 'idle' | 'alarm' | 'home' | 'run' = 'idle', over: { wco?: typeof WCO; limitX?: boolean } = {}) => {
    const wco = over.wco ?? WCO;
    const value: MachineStatus = {
      state: { kind },
      mpos: MPOS,
      wpos: { x: MPOS.x - wco.x, y: MPOS.y - wco.y, z: MPOS.z - wco.z },
      wco,
      feed: 0,
      spindle: 0,
      pins: { limitX: !!over.limitX, limitY: false, limitZ: false, probe: false, toolsetter: false, door: false, hold: false, reset: false, cycleStart: false },
      overrides: null,
      sd: null,
    };
    await message({ type: 'status', value });
  };
  /** `$H` as FluidNC does it: Home, then Idle and its `ok`. */
  const home = async () => {
    await machine.send('$H');
    await report('home');
    await report('idle');
    await message({ type: 'ok' });
  };
  /** Starts the loaded job and acks it into its second contour (past the hole's torch-off). */
  const startInto2 = async () => {
    await job.start();
    await answers();
    const lines = fake.started.at(-1)!;
    const acked = lines.findIndex((l) => /^M5/.test(l)) + 2;
    fake.jobHandler?.({ session: machine.session, event: { type: 'progress', value: { acked, total: lines.length } } });
    await answers();
  };
  const end = async (value: Extract<JobEvent, { type: 'end' }>['value']) => {
    fake.jobHandler?.({ session: machine.session, event: { type: 'end', value } });
    await answers();
  };
  await report();
  return { machine, job, notice, zeroing, phase, message, report, home, startInto2, end };
}

beforeEach(() => {
  fake.handler = null;
  fake.jobHandler = null;
  fake.sent = [];
  fake.started = [];
  fake.busy = null;
  fake.refuse = false;
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('what keeps the phase Unterbrochen', () => {
  it('another job does not load over it; "Job beenden" (or its confirmed question) ends it', async () => {
    const { job, phase, startInto2, end } = await fresh();
    job.load('a.nc', PLATE_WITH_HOLE);
    await startInto2();
    await end({ kind: 'cancelled' });
    expect(phase.current).toBe('interrupted');

    expect(job.load('b.nc', 'G0 X1', { kind: 'sheet', key: 'k' })).toBe(false);
    expect(job.name).toBe('a.nc');
    expect(phase.interruption).toMatchObject({ contour: 2, from: 2 });
    job.clear();
    expect(job.name).toBe('a.nc');

    // The yes to "Job beenden und die Tafel laden?" passes `end`.
    expect(job.load('b.nc', 'G0 X1', { kind: 'sheet', key: 'k' }, true)).toBe(true);
    expect(phase.current).toBe('setup');
    expect(job.stopPoint).toBeNull();
  });

  it('a picked file is refused while interrupted, and says so to the caller', async () => {
    const { job, startInto2, end } = await fresh();
    job.load('a.nc', PLATE_WITH_HOLE);
    await startInto2();
    await end({ kind: 'cancelled' });
    expect(await job.loadFile(new File(['G0 X1'], 'b.nc'))).toBe(false);
    expect(job.name).toBe('a.nc');
  });

  it('goes on only on the machine it stopped on; elsewhere the record can be discarded', async () => {
    const { machine, job, phase, report, startInto2, end } = await fresh();
    job.load('a.nc', PLATE_WITH_HOLE);
    await startInto2();
    await end({ kind: 'cancelled' });
    expect(job.stopPoint?.target).toEqual({ kind: 'simulator' });
    await machine.disconnect();
    await machine.connect({ kind: 'controller', url: 'ws://192.168.0.190/' });
    await report();
    expect(phase.interruption).toMatchObject({ elsewhere: { kind: 'simulator' }, lock: 'elsewhere' });
    // "Eintrag verwerfen": the job stays loaded, whole, and the corner is free.
    job.endInterrupted();
    expect(phase.current).toBe('setup');
    expect(job.name).toBe('a.nc');
    expect(phase.zeroLock).toBeNull();
  });

  it('a refused start of the rest job keeps the stop and its cause', async () => {
    const { job, phase, report, message, home, startInto2, end } = await fresh();
    job.load('a.nc', PLATE_WITH_HOLE);
    await startInto2();
    await message({ type: 'alarm', value: 1 });
    await end({ kind: 'alarm', code: 1 });
    await report('alarm', { limitX: true });
    expect(phase.interruption).toMatchObject({ contour: 2, alarm: true, home: true, lock: 'home', reason: 'Endschalter X ausgelöst · Plasma ist aus' });
    await home();
    // "Ab Kontur 2 fortsetzen" loaded the rest job; its start confirmation was cancelled: the card keeps the cause.
    expect(job.resumeFrom(1)).toBeNull();
    expect(phase.interruption).toMatchObject({ contour: 2, alarm: true, reason: 'Endschalter X ausgelöst · Plasma ist aus' });
    fake.refuse = true;
    await job.start();
    await answers();
    expect(job.note?.kind).toBe('refused');
    expect(phase.current).toBe('interrupted');
    // The values come from the stop, not from the refused start: the cause, the contour, the time.
    expect(phase.interruption).toMatchObject({ contour: 2, from: 2, index: null, alarm: true, stopped: false, lock: null });
    expect(phase.interruption?.reason).toBe('Endschalter X ausgelöst · Plasma ist aus');
  });

  it('the rest job cut to its end finishes the job', async () => {
    const { job, phase, startInto2, end } = await fresh();
    job.load('a.nc', PLATE_WITH_HOLE);
    await startInto2();
    await end({ kind: 'cancelled' });
    expect(job.resumeFrom(1)).toBeNull();
    await job.start();
    await answers();
    await end({ kind: 'done' });
    expect(phase.current).toBe('finished');
    expect(job.stopPoint).toBeNull();
  });
});

describe('the lock of "Fortsetzen"', () => {
  it('after an alarm moves from "erst Referenzfahrt" to free with the homing; "Entsperren" alone does not free it', async () => {
    const { machine, job, phase, report, message, home, startInto2, end } = await fresh();
    job.load('a.nc', PLATE_WITH_HOLE);
    await startInto2();
    await message({ type: 'alarm', value: 1 });
    await end({ kind: 'alarm', code: 1 });
    await report('alarm');
    expect(phase.interruption?.lock).toBe('home');

    // `$X` and `$H` are never blocked while interrupted: they are the way out of the alarm.
    expect(await machine.send('$X')).toBe(true);
    await report('idle');
    expect(phase.interruption).toMatchObject({ alarm: true, home: true, lock: 'home' });
    await vi.advanceTimersByTimeAsync(120_000);
    await home();
    expect(fake.sent).toEqual(['$X', '$H']);
    expect(phase.interruption).toMatchObject({ alarm: true, home: false, lock: null });
    expect(phase.interruption?.homedAfter).toBe(machine.homedAt);
  });

  it('a run that started homed wants the homing again after a restart of the controller, without an alarm', async () => {
    const { job, phase, message, home, report, startInto2, end } = await fresh();
    await home();
    job.load('a.nc', PLATE_WITH_HOLE);
    await startInto2();
    await end({ kind: 'cancelled' });
    expect(phase.interruption?.lock).toBeNull();
    await message({ type: 'other', value: 'Grbl 3.9 [FluidNC v4.0.3 (wifi) \'$\' for help]' });
    await report('idle');
    expect(phase.interruption).toMatchObject({ alarm: false, home: true, lock: 'home' });
    await home();
    expect(phase.interruption?.lock).toBeNull();
  });

  it('a lost link keeps the phase and the lock; the reconnect does not end them', async () => {
    const { machine, job, phase, report, startInto2, end } = await fresh();
    job.load('a.nc', PLATE_WITH_HOLE);
    await startInto2();
    await end({ kind: 'cancelled' });
    fake.handler?.({ session: machine.session, event: { type: 'disconnected', value: 'WLAN weg' } });
    await answers();
    expect(phase.current).toBe('interrupted');
    expect(phase.interruption?.lock).toBe('offline');
    expect(phase.zeroLock).toBe('Ecke gesperrt, bis der Job beendet ist');

    await vi.advanceTimersByTimeAsync(2000);
    expect(machine.link).toBe('connected');
    await report('idle');
    expect(phase.current).toBe('interrupted');
    expect(phase.interruption).toMatchObject({ contour: 2, lock: null });
    expect(await machine.send('G10 L20 P1 X0 Y0')).toBe(false);
  });

  it('is locked when the controller reports another work zero than the run cut with', async () => {
    const { job, phase, report, startInto2, end } = await fresh();
    job.load('a.nc', PLATE_WITH_HOLE);
    await startInto2();
    await end({ kind: 'cancelled' });
    await report('idle', { wco: { ...WCO, x: WCO.x + 0.5 } });
    expect(phase.interruption?.lock).toBe('zeroMoved');
  });

  it('stays free when the probing of the job itself moved Z during the run', async () => {
    const { job, phase, report, startInto2, end } = await fresh();
    job.load('a.nc', PLATE_WITH_HOLE); // probes before every pierce
    await startInto2();
    // The probe in the run set Z anew (G10 L20 P1 Z…): the controller reports another Z offset.
    await report('run', { wco: { ...WCO, z: WCO.z - 0.7 } });
    await end({ kind: 'cancelled' });
    await report('idle', { wco: { ...WCO, z: WCO.z - 0.7 } });
    expect(phase.interruption?.lock).toBeNull();
  });
});

describe('what the phase Unterbrochen locks', () => {
  it('a line that would move the zero is not sent, said in the console and a notice, never as a link fault', async () => {
    const { machine, job, notice, startInto2, end } = await fresh();
    job.load('a.nc', PLATE_WITH_HOLE);
    await startInto2();
    await end({ kind: 'cancelled' });
    for (const line of ['G10 P1 L20 X0 Y0', 'G90 G10 L20 P1 X0', 'N10 G10 L20 P1 X0', 'G0G92X0', '$RST=#', '$RST=*']) {
      expect(await machine.send(line), line).toBe(false);
    }
    expect(fake.sent).toEqual([]);
    expect(machine.error).toBeNull();
    expect(machine.log.at(-1)?.text).toBe('Nicht gesendet: Ecke gesperrt, bis der Job beendet ist');
    expect(notice.current).toMatchObject({ tone: 'warn', text: 'Nicht gesendet: Ecke gesperrt, bis der Job beendet ist' });
  });

  it('keeps the sheet rotation, from any caller', async () => {
    const { job, startInto2, end } = await fresh();
    job.load('a.nc', PLATE_WITH_HOLE);
    job.setRotation(2);
    await startInto2();
    await end({ kind: 'cancelled' });
    job.setRotation(0);
    expect(job.rotation).toBe(2);
    job.endInterrupted();
    job.setRotation(0);
    expect(job.rotation).toBe(0);
  });

  it('locks the zero and the rotation for a rest job loaded from the preview, too', async () => {
    const { job, phase } = await fresh();
    job.load('a.nc', PLATE_WITH_HOLE);
    expect(job.resumeFrom(1)).toBeNull();
    expect(phase.current).toBe('setup');
    expect(phase.zeroLock).toBe('Ecke gesperrt, solange der Restjob geladen ist. „Ganzen Job laden“ gibt sie frei.');
    job.setRotation(3);
    expect(job.rotation).toBe(0);
  });
});

describe('after a restart of Kerf', () => {
  it('finds the interrupted job, its contour, cause and lock again, until "Job beenden"', async () => {
    const store = memoryStorage();
    vi.stubGlobal('localStorage', store);
    const before = await fresh();
    before.job.load('a.nc', PLATE_WITH_HOLE);
    before.job.setRotation(2);
    await before.startInto2();
    await before.end({ kind: 'cancelled' });
    expect(store.data.get('kerf.interrupted')).toContain('"contour":2');

    const after = await fresh();
    expect(after.phase.current).toBe('interrupted');
    expect(after.job.name).toBe('a.nc');
    expect(after.job.rotation).toBe(2);
    expect(after.phase.interruption).toMatchObject({ contour: 2, from: 2, index: 1, stopped: true });
    expect(after.phase.zeroLock).toBe('Ecke gesperrt, bis der Job beendet ist');
    expect(await after.machine.send('G10 L20 P1 X0 Y0')).toBe(false);

    after.job.endInterrupted();
    expect(store.data.get('kerf.interrupted')).toBe('');
    const again = await fresh();
    expect(again.phase.current).toBe('setup');
  });

  it('a sheet job is saved without its text and made again from the sheet, or dropped', async () => {
    const store = memoryStorage();
    vi.stubGlobal('localStorage', store);
    const before = await fresh();
    before.job.load('Tafel.nc', PLATE_WITH_HOLE, { kind: 'sheet', key: 'abc' });
    await before.startInto2();
    await before.end({ kind: 'cancelled' });
    expect(JSON.parse(store.data.get('kerf.interrupted')!)).toMatchObject({ text: '', origin: { kind: 'sheet', key: 'abc' } });

    const after = await fresh();
    expect(after.phase.current).toBe('interrupted');
    expect(after.job.awaitsSheet).toBe(true);
    // The planner made the same sheet again (restoreSheetJob): the job is whole once more.
    after.job.restoreSheet(PLATE_WITH_HOLE);
    expect(after.job.awaitsSheet).toBe(false);
    expect(after.phase.interruption).toMatchObject({ contour: 2, total: 2, index: 1 });

    const changed = await fresh();
    changed.job.restoreSheet(null);
    expect(changed.phase.current).toBe('setup');
    expect(changed.job.name).toBeNull();
    expect(store.data.get('kerf.interrupted')).toBe('');
    expect(changed.notice.current?.text).toBe('Unterbrochenen Job verworfen: Die Tafel in Schneiden ist nicht mehr die, von der er stammt.');
  });

  it('a full storage leaves no older record and says so', async () => {
    const store = memoryStorage();
    vi.stubGlobal('localStorage', store);
    const { job, notice, startInto2, end } = await fresh();
    job.load('a.nc', PLATE_WITH_HOLE);
    await startInto2();
    expect(store.data.has('kerf.interrupted')).toBe(true);
    store.setItem = () => {
      throw new Error('QuotaExceededError');
    };
    await end({ kind: 'cancelled' });
    expect(job.stopPoint).not.toBeNull();
    expect(store.data.has('kerf.interrupted')).toBe(false);
    expect(notice.current?.text).toBe('Unterbrechung nicht gespeichert: Der Browser-Speicher ist voll. Nach einem Neustart weiß Kerf nichts mehr davon.');
  });

  it('a job taken over after the reload becomes interrupted when it stops', async () => {
    const store = memoryStorage();
    vi.stubGlobal('localStorage', store);
    const before = await fresh();
    before.job.load('a.nc', PLATE_WITH_HOLE);
    await before.startInto2();
    // The window reloads mid-run: the backend hands the running job back.
    fake.busy = 'stream';
    const after = await fresh();
    expect(after.job.adopted).toBe('stream');
    expect(after.phase.current).toBe('running');
    fake.jobHandler?.({ session: after.machine.session, event: { type: 'end', value: { kind: 'cancelled' } } });
    await answers();
    expect(after.phase.current).toBe('interrupted');
    // Where it stopped is unknown: it goes on from the contour that run started with.
    expect(after.phase.interruption).toMatchObject({ contour: 1, stopped: false });
    expect(after.phase.interruption?.reason).toBe('Der Job von vorher wurde abgebrochen. Werkstück prüfen.');
  });
});
