// "Null" with its undo in the notice bar, against a fake backend.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MachineBackend, MachineStatus, Position, SessionEvent } from './backend/types';
import { PLATE_WITH_HOLE } from './job/fixtures';

const fake = vi.hoisted(() => ({
  handler: null as ((ev: SessionEvent) => void) | null,
  sent: [] as string[],
}));

vi.mock('./backend', () => {
  let session = 0;
  const backend: MachineBackend = {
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
      pins: { limitX: false, limitY: false, limitZ: false, probe: false, door: false, hold: false, reset: false, cycleStart: false },
      overrides: null,
      sd: null,
    };
    fake.handler?.({ session: machine.session, event: { type: 'message', value: { type: 'status', value } } });
    await answers();
  };
  await report(OLD);
  return { machine, job, notice, zeroing, report };
}

beforeEach(() => {
  fake.handler = null;
  fake.sent = [];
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
    expect(fake.sent.at(-1)).toBe('G10 L2 P1 X5.853');
    await report(OLD);
    expect(machine.offsetPending).toBe(false);
    expect(machine.zero).not.toEqual(stamp); // the stamp from before the zero
    expect(notice.current).toBeNull();
  });

  it('brings the sheet rotation back only once the old offset shows', async () => {
    const { job, notice, zeroing, report } = await fresh();
    job.load('a.nc', PLATE_WITH_HOLE);
    job.setRotation(1.5);
    void zeroing.zero(['x', 'y']);
    expect(job.rotation).toBe(0);
    await report({ x: MPOS.x, y: MPOS.y, z: OLD.z });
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
    expect(machine.zero).toEqual({ x: null, y: null, wco: null });
    // The real machine's first report has another offset: it must not count as the zero.
    await report({ x: 300, y: 400, z: -20 });
    expect(machine.zeroTimes).toEqual({ x: null, y: null });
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
