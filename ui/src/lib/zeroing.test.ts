// "Null" with its undo in the notice bar, against a fake backend.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JobEvent, MachineBackend, MachineStatus, Position, SessionEvent, SessionJobEvent } from './backend/types';
import { PLATE_WITH_HOLE } from './job/fixtures';

const fake = vi.hoisted(() => ({
  handler: null as ((ev: SessionEvent) => void) | null,
  jobHandler: null as ((ev: SessionJobEvent) => void) | null,
  sent: [] as string[],
  started: [] as string[][],
}));

vi.mock('./backend', () => {
  let session = 0;
  const backend: MachineBackend = {
    async setLanguage() {},
    async connect() {
      session += 1;
      return { session, url: 'ws://127.0.0.1:9000/', name: null };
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
const OLD = { x: 5.853, y: 25.802, z: -15.8 };

/** Lets the awaited answers of the store come in. */
const answers = () => vi.advanceTimersByTimeAsync(0);

async function fresh() {
  vi.resetModules();
  const { machine } = await import('./machine.svelte');
  const { job } = await import('./job/job.svelte');
  const { notice } = await import('./notice.svelte');
  const { zeroing } = await import('./zeroing.svelte');
  await machine.connect({ kind: 'simulator' });
  const report = async (wco: Position, kind: 'idle' | 'jog' = 'idle') => {
    const value: MachineStatus = {
      state: { kind },
      mpos: MPOS,
      wpos: { x: MPOS.x - wco.x, y: MPOS.y - wco.y, z: MPOS.z - wco.z },
      wco,
      feed: 0,
      spindle: 0,
      pins: { limitX: false, limitY: false, limitZ: false, probe: false, toolsetter: false, door: false, hold: false, reset: false, cycleStart: false },
      overrides: null,
      sd: null,
    };
    fake.handler?.({ session: machine.session, event: { type: 'message', value: { type: 'status', value } } });
    await answers();
  };
  await report(OLD);
  /** The run under way ends as `end` says. */
  const end = async (value: Extract<JobEvent, { type: 'end' }>['value']) => {
    fake.jobHandler?.({ session: machine.session, event: { type: 'end', value } });
    await answers();
  };
  return { machine, job, notice, zeroing, report, end };
}

beforeEach(() => {
  fake.handler = null;
  fake.jobHandler = null;
  fake.sent = [];
  fake.started = [];
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('zero with undo', () => {
  it('offers the undo once the zero shows, and sets the old offset back without a move', async () => {
    const { machine, notice, zeroing, report } = await fresh();
    void zeroing.zero(['x']);
    await answers();
    expect(fake.sent).toEqual(['G10 L20 P1 X0']);
    expect(notice.current).toBeNull(); // not taken yet
    await report({ ...OLD, x: MPOS.x });
    expect(notice.current?.text).toBe('X auf null gesetzt.');
    expect(notice.current?.action?.label).toBe('Rückgängig');
    const stamp = { ...machine.zero };
    notice.act();
    await answers();
    expect(fake.sent.at(-1)).toBe('G10 L2 P1 X5.853 G21');
    await report(OLD);
    expect(machine.offsetPending).toBe(false);
    expect(machine.zero).not.toEqual(stamp); // the stamp from before the zero
    expect(notice.current).toBeNull();
  });

  it('a zero from "Ablauf" offers its undo on the step, not in the notice bar, while it can be done', async () => {
    const { machine, notice, zeroing, report } = await fresh();
    void zeroing.zero(['x', 'y'], true);
    await answers();
    expect(zeroing.inlineUndo(['x', 'y'])).toBeNull(); // not taken yet
    await report({ x: MPOS.x, y: MPOS.y, z: OLD.z });
    expect(notice.current).toBeNull();
    const undo = zeroing.inlineUndo(['x', 'y'])!;
    expect(undo.ready).toBe(true);
    // Only on the step that set it.
    expect(zeroing.inlineUndo(['z'])).toBeNull();
    // Jogging: still offered, its button waits.
    await report({ x: MPOS.x, y: MPOS.y, z: OLD.z }, 'jog');
    expect(zeroing.inlineUndo(['x', 'y'])!.ready).toBe(false);
    await report({ x: MPOS.x, y: MPOS.y, z: OLD.z });
    zeroing.inlineUndo(['x', 'y'])!.run();
    await answers();
    expect(fake.sent.at(-1)).toBe('G10 L2 P1 X5.853 Y25.802 G21');
    expect(zeroing.inlineUndo(['x', 'y'])).toBeNull();
    await report(OLD);
    expect(machine.offsetPending).toBe(false);
  });

  it('the undo on the step goes once the offset changed elsewhere', async () => {
    const { zeroing, report } = await fresh();
    void zeroing.zero(['x', 'y'], true);
    await answers();
    await report({ x: MPOS.x, y: MPOS.y, z: OLD.z });
    expect(zeroing.inlineUndo(['x', 'y'])).not.toBeNull();
    await report({ x: 1, y: 2, z: OLD.z }); // G92 typed in the console
    expect(zeroing.inlineUndo(['x', 'y'])).toBeNull();
  });

  it('brings the sheet rotation back only once the old offset shows', async () => {
    const { job, notice, zeroing, report } = await fresh();
    job.load('a.nc', PLATE_WITH_HOLE);
    job.setRotation(1.5);
    void zeroing.zero(['x', 'y']);
    // The old angle goes only once the controller shows the new corner.
    expect(job.rotation).toBe(1.5);
    await report({ x: MPOS.x, y: MPOS.y, z: OLD.z });
    expect(job.rotation).toBe(0);
    notice.act();
    await answers();
    await answers();
    expect(job.rotation).toBe(0); // the controller has not taken the old offset yet
    await report(OLD);
    expect(job.rotation).toBe(1.5);
  });

  it('warns when the old offset does not come back', async () => {
    const { job, notice, zeroing, report } = await fresh();
    job.load('a.nc', PLATE_WITH_HOLE);
    job.setRotation(1.5);
    void zeroing.zero(['x', 'y']);
    await report({ x: MPOS.x, y: MPOS.y, z: OLD.z });
    notice.act();
    await answers();
    await vi.advanceTimersByTimeAsync(6000);
    await answers();
    expect(job.rotation).toBe(0);
    expect(notice.current).toMatchObject({ tone: 'warn', text: 'Alter Nullpunkt nicht übernommen. Nullpunkt prüfen.' });
  });

  it('is withdrawn when a job starts, and a late tap does nothing', async () => {
    const { job, notice, zeroing, report } = await fresh();
    job.load('a.nc', PLATE_WITH_HOLE);
    void zeroing.zero(['x']);
    await report({ ...OLD, x: MPOS.x });
    const action = notice.current!.action!;
    await job.start();
    await answers();
    expect(notice.current).toBeNull();
    fake.sent = [];
    action.run();
    await answers();
    expect(fake.sent).toEqual([]);
    expect(notice.current).toMatchObject({ tone: 'warn', text: 'Nicht zurückgenommen: inzwischen lief ein Job.' });
  });

  it('is refused while jogging (the controller would answer error 9)', async () => {
    const { notice, zeroing, report } = await fresh();
    void zeroing.zero(['x']);
    await report({ ...OLD, x: MPOS.x });
    await report({ ...OLD, x: MPOS.x }, 'jog');
    fake.sent = [];
    notice.act();
    await answers();
    expect(fake.sent).toEqual([]);
    expect(notice.current?.text).toBe('Nicht zurückgenommen: die Maschine muss stehen.');
  });

  it('a zero still waiting when the target changes is dropped, not stamped on the new machine', async () => {
    const { machine, notice, zeroing, report } = await fresh();
    void zeroing.zero(['x', 'y']);
    await answers();
    expect(machine.offsetPending).toBe(true);
    // Within the wait: switch to the real machine (allowed: idle, no job).
    await vi.advanceTimersByTimeAsync(1000);
    await machine.switchTo({ kind: 'controller', url: 'ws://192.168.0.190/' }, false);
    expect(machine.offsetPending).toBe(false);
    expect(machine.status).toBeNull();
    expect(machine.zero).toEqual({ x: null, y: null, z: null, wco: null });
    // The real machine's first report has another offset: it must not count as the zero.
    await report({ x: 300, y: 400, z: -20 });
    expect(machine.zeroTimes).toEqual({ x: null, y: null, z: null });
    expect(notice.current).toBeNull();
    await vi.advanceTimersByTimeAsync(6000);
    expect(notice.current).toBeNull();
  });

  it('an undo offered before a reconnect is refused afterwards and sends nothing', async () => {
    const { machine, notice, zeroing, report } = await fresh();
    void zeroing.zero(['x']);
    await report({ ...OLD, x: MPOS.x });
    const action = notice.current!.action!;
    await machine.connect({ kind: 'simulator' });
    await report({ ...OLD, x: MPOS.x });
    fake.sent = [];
    action.run();
    await answers();
    expect(fake.sent).toEqual([]);
    expect(notice.current?.text).toBe('Nicht zurückgenommen: die Verbindung wurde inzwischen neu aufgebaut.');
  });

  it('a corner the controller did not take keeps the sheet rotation; the same corner again too', async () => {
    const { job, zeroing, report } = await fresh();
    job.load('a.nc', PLATE_WITH_HOLE);
    job.setRotation(1.5);
    const refused = zeroing.zero(['x', 'y']);
    await vi.advanceTimersByTimeAsync(6000);
    expect(await refused).toBe(false);
    expect(job.rotation).toBe(1.5);

    await report({ x: MPOS.x, y: MPOS.y, z: OLD.z }); // the torch stands on the corner already
    const same = zeroing.zero(['x', 'y'], true);
    await vi.advanceTimersByTimeAsync(6000);
    expect(await same).toBe(true);
    expect(job.rotation).toBe(1.5);
  });

  it('"Ecke hier" where the old zero already was is done with the ok, not after the wait', async () => {
    const { machine, zeroing, report } = await fresh();
    await report({ x: MPOS.x, y: MPOS.y, z: OLD.z }); // the old corner is where the torch stands
    let done = false;
    void zeroing.zero(['x', 'y'], true).then((ok) => (done = ok));
    await answers();
    expect(done).toBe(true);
    expect(machine.offsetPending).toBe(false);
    expect(machine.zero.x).not.toBeNull(); // stamped now (counts once homed)
  });

  it('says so when the controller did not take the zero, and nothing when it had nothing to change', async () => {
    const { notice, zeroing, report } = await fresh();
    void zeroing.zero(['x']);
    await vi.advanceTimersByTimeAsync(6000);
    await answers();
    expect(notice.current).toMatchObject({ tone: 'warn', text: 'Nullpunkt X nicht übernommen. Meldung in der Konsole prüfen.' });
    notice.dismiss();

    await report({ ...OLD, x: MPOS.x }); // X stands at work zero
    void zeroing.zero(['x']);
    await vi.advanceTimersByTimeAsync(6000);
    await answers();
    expect(notice.current).toBeNull();
  });
});

describe('Z antasten', () => {
  /** Where the probe sets Z0: the switch triggered at Z −80, 1,5 mm below the surface. */
  const PROBED = { ...OLD, z: -78.5 };

  it('probes as a sequence, stamps Z once the offset shows, and offers the undo', async () => {
    const { machine, job, notice, zeroing, report, end } = await fresh();
    const done = zeroing.probeZ(1.5);
    await answers();
    expect(fake.started).toEqual([['G91 G21', 'G38.2 Z-87.5 F300', 'G53 G0 Z#5063', 'G10 L20 P1 Z-1.5', 'G90 G54', 'G0 Z5']]);
    expect(fake.sent).toEqual([]); // not past the job lock, so Stopp ends it
    expect(job.busy).toBe(true);
    expect(zeroing.probing).toBe(true);
    expect(job.task).toBe('Z wird angetastet …');
    await report(PROBED);
    await end({ kind: 'done' });
    // Taken: a free sheet shape notes where it probed (setup-state).
    expect(await done).toBe('taken');
    expect(zeroing.probing).toBe(false);
    expect(job.result).toBeNull(); // no "Fertig" that reads as a job
    expect(job.task).toBeNull();
    expect(machine.zero.z).toBe(Date.now());
    expect(notice.current?.text).toBe('Z auf Blechoberfläche gesetzt.');
    expect(notice.current?.action?.label).toBe('Rückgängig');

    notice.act();
    await answers();
    expect(fake.sent.at(-1)).toBe('G10 L2 P1 Z-15.8 G21');
    await report(OLD);
    expect(machine.offsetPending).toBe(false);
    expect(machine.zero.z).toBeNull(); // the stamp from before
  });

  it('a probe that lands on the same Z0 again says so, without an undo', async () => {
    const { notice, zeroing, report, end } = await fresh();
    await report(PROBED);
    const done = zeroing.probeZ(1.5);
    await answers();
    await end({ kind: 'done' });
    await vi.advanceTimersByTimeAsync(1500);
    expect(await done).toBe('same');
    expect(notice.current).toMatchObject({ tone: 'info', text: 'Z auf Blechoberfläche gesetzt.', action: null });
  });

  it('an alarm or Stopp leaves the Z stamp alone and says why', async () => {
    const { machine, notice, zeroing, end } = await fresh();
    const done = zeroing.probeZ(1.5);
    await answers();
    await end({ kind: 'alarm', code: 5 });
    // Failed: nothing to note, the shape's probe point stays as it was.
    expect(await done).toBeNull();
    expect(machine.zero.z).toBeNull();
    expect(machine.offsetPending).toBe(false);
    expect(notice.current).toMatchObject({ tone: 'warn', text: 'Z antasten abgebrochen (Antasten: kein Blech gefunden). Z-Nullpunkt prüfen.' });

    const stopped = zeroing.probeZ(1.5);
    await answers();
    await end({ kind: 'cancelled' });
    expect(await stopped).toBeNull();
    expect(notice.current).toMatchObject({ tone: 'warn', text: 'Z antasten abgebrochen (Gestoppt). Z-Nullpunkt prüfen.' });
  });
});

describe('the phase Unterbrochen', () => {
  it('sends nothing from any button or the console until "Job beenden" frees the corner', async () => {
    const { machine, job, notice, zeroing, end } = await fresh();
    const { phase } = await import('./phase-state.svelte');
    job.load('a.nc', PLATE_WITH_HOLE);
    job.setRotation(2);
    await job.start();
    await answers();
    await end({ kind: 'cancelled' });
    expect(phase.current).toBe('interrupted');
    fake.sent = [];

    void zeroing.zero(['x', 'y']);
    await answers();
    expect(notice.current).toMatchObject({ tone: 'warn', text: 'Ecke gesperrt, bis der Job beendet ist' });
    expect(job.rotation).toBe(2); // the corner's angle stays too
    await zeroing.probeZ(1.5);
    await machine.setOffset('G10 L20 P1 Z0');
    expect(await machine.send('G10 L20 P1 X0 Y0')).toBe(false);
    expect(await machine.send('g92 x0')).toBe(false);
    expect(fake.sent).toEqual([]);
    expect(fake.started).toHaveLength(1); // the job; no probe sequence after it
    expect(machine.log.at(-1)?.text).toBe('Nicht gesendet: Ecke gesperrt, bis der Job beendet ist');
    // Jogging stays possible: the torch may have to come out of the way.
    expect(await machine.send('$J=G91 X10 F1000')).toBe(true);

    job.endInterrupted();
    expect(phase.current).toBe('setup');
    void zeroing.zero(['x', 'y']);
    await answers();
    expect(fake.sent.at(-1)).toBe('G10 L20 P1 X0 Y0');
  });

  it('stays with the rest job loaded, and "Job beenden" loads the whole job again', async () => {
    const { machine, job, end } = await fresh();
    const { phase } = await import('./phase-state.svelte');
    job.load('a.nc', PLATE_WITH_HOLE);
    await job.start();
    await answers();
    const lines = fake.started[0]!;
    // Past the hole's torch-off: the outer contour is the one to go on with.
    const acked = lines.findIndex((l) => /^M5/.test(l)) + 2;
    fake.jobHandler?.({ session: machine.session, event: { type: 'progress', value: { acked, total: lines.length } } });
    await end({ kind: 'cancelled' });
    expect(phase.interruption).toMatchObject({ contour: 2, total: 2, index: 1, stopped: true, alarm: false, lock: null });
    expect(job.resumeFrom(1)).toBeNull();
    expect(phase.current).toBe('interrupted');
    expect(phase.interruption).toMatchObject({ contour: 2, total: 2, index: null });

    job.endInterrupted();
    expect(phase.current).toBe('setup');
    expect(job.resumedAt).toBe(0);
    expect(job.program?.contours).toHaveLength(2);
  });
});
