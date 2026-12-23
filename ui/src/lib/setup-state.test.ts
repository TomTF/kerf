// The live state of Einrichten against a fake backend: "Ausrichten" and "Antasten einfügen".
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import type { MachineBackend, MachineStatus, Position, SessionEvent, ThcBackend } from './backend/types';
import { FILE_WITHOUT_PROBE } from './job/fixtures';

const fake = vi.hoisted(() => ({
  handler: null as ((ev: SessionEvent) => void) | null,
  sent: [] as string[],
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
  // No THC answers: these tests are about the sheet and the file.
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

const OLD = { x: 5.853, y: 25.802, z: -15.8 };
/** Lets the awaited answers of the store come in. */
const answers = () => vi.advanceTimersByTimeAsync(0);

async function fresh() {
  vi.resetModules();
  const { machine } = await import('./machine.svelte');
  const { job } = await import('./job/job.svelte');
  const { notice } = await import('./notice.svelte');
  const { setup } = await import('./setup-state.svelte');
  await machine.connect({ kind: 'simulator' });
  let mpos = { x: 100, y: 50, z: -12 };
  let wco: Position = OLD;
  const report = async (kind: 'idle' | 'jog' = 'idle') => {
    const value: MachineStatus = {
      state: { kind },
      mpos,
      wpos: { x: mpos.x - wco.x, y: mpos.y - wco.y, z: mpos.z - wco.z },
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
  /** The torch is at `x`, `y` (machine), the controller reports the offset `w`. */
  const at = async (x: number, y: number, w: Position = wco, kind: 'idle' | 'jog' = 'idle') => {
    mpos = { ...mpos, x, y };
    wco = w;
    await report(kind);
  };
  await report();
  return { machine, job, notice, setup, at };
}

beforeEach(() => {
  fake.handler = null;
  fake.sent = [];
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

/** Point 1 at `x`, `y`, taken by the controller. */
async function pointOne(f: Awaited<ReturnType<typeof fresh>>, x = 100, y = 50) {
  await f.at(x, y);
  f.setup.alignOpen();
  const done = f.setup.alignPoint1();
  await answers();
  await f.at(x, y, { x, y, z: OLD.z });
  await done;
}

describe('Ausrichten', () => {
  it('goes to point 2 only once the controller shows the new corner', async () => {
    const f = await fresh();
    f.setup.alignOpen();
    const done = f.setup.alignPoint1();
    await answers();
    expect(fake.sent).toEqual(['G10 L20 P1 X0 Y0']);
    expect(f.setup.align).toEqual({ step: 1 });
    await f.at(100, 50, { x: 100, y: 50, z: OLD.z });
    await done;
    expect(f.setup.align).toEqual({ step: 2, p1: [100, 50], error: null });
  });

  it('stays at point 1 when the controller does not take the corner', async () => {
    const f = await fresh();
    f.setup.alignOpen();
    const done = f.setup.alignPoint1();
    await vi.advanceTimersByTimeAsync(10000);
    await done;
    expect(f.setup.align).toEqual({ step: 1 });
    expect(f.notice.current?.tone).toBe('warn');
  });

  it('goes on when the torch already stands on the corner (the controller has nothing to change)', async () => {
    const f = await fresh();
    f.job.load('a.nc', FILE_WITHOUT_PROBE);
    f.job.setRotation(2);
    await f.at(100, 50, { x: 100, y: 50, z: OLD.z });
    f.setup.alignOpen();
    const done = f.setup.alignPoint1();
    await vi.advanceTimersByTimeAsync(10000);
    await done;
    expect(f.setup.align).toEqual({ step: 2, p1: [100, 50], error: null });
    // Point 2 sets the angle; until then the old one stays.
    expect(f.job.rotation).toBe(2);
  });

  it('sends nothing while the machine jogs, and says why the points wait', async () => {
    const f = await fresh();
    expect(f.setup.alignWait).toBeNull();
    await f.at(100, 50, OLD, 'jog');
    expect(f.setup.alignWait).toBe('Erst stillstehen: die Maschine fährt noch.');
    f.setup.alignOpen();
    await f.setup.alignPoint1();
    expect(fake.sent).toEqual([]);
    expect(f.setup.align).toEqual({ step: 1 });
  });

  it('asks about an edge between 15° and 45°: "Neu messen" goes back, "Übernehmen" takes it', async () => {
    const f = await fresh();
    f.job.load('a.nc', FILE_WITHOUT_PROBE);
    f.job.markPreviewSeen();
    await pointOne(f);
    // 22.4° up to the right.
    const r = 300;
    const deg = 22.4;
    await f.at(100 + r * Math.cos((deg * Math.PI) / 180), 50 + r * Math.sin((deg * Math.PI) / 180));
    f.setup.alignPoint2();
    expect(f.setup.align).toMatchObject({ step: 'ask', p1: [100, 50], deg: expect.closeTo(22.4, 6) });
    expect(f.job.rotation).toBe(0);
    f.setup.alignAgain();
    expect(f.setup.align).toEqual({ step: 1 });
    await pointOne(f, 110, 60);
    await f.at(110 + r * Math.cos((deg * Math.PI) / 180), 60 + r * Math.sin((deg * Math.PI) / 180));
    f.setup.alignPoint2();
    f.setup.alignAccept();
    expect(f.setup.align).toBeNull();
    expect(f.job.rotation).toBeCloseTo(22.4, 6);
    // The job turned a lot: the preview is to be seen again.
    expect(f.job.stamps.previewSeen).toBe(false);
  });

  it('takes a usual angle at once and keeps the preview seen', async () => {
    const f = await fresh();
    f.job.load('a.nc', FILE_WITHOUT_PROBE);
    f.job.markPreviewSeen();
    await pointOne(f);
    await f.at(400, 55);
    f.setup.alignPoint2();
    expect(f.setup.align).toBeNull();
    expect(f.job.rotation).toBeCloseTo((Math.atan2(5, 300) * 180) / Math.PI, 6);
    expect(f.job.stamps.previewSeen).toBe(true);
  });

  it('refuses point 2 left of point 1, or an edge steeper than 45°', async () => {
    const f = await fresh();
    await pointOne(f);
    await f.at(20, 60);
    f.setup.alignPoint2();
    expect(f.setup.align).toMatchObject({ step: 2, error: { kind: 'right' } });
    await f.at(200, 250);
    f.setup.alignPoint2();
    expect(f.setup.align).toMatchObject({ step: 2, error: { kind: 'steep' } });
  });

  it('closes on a disconnect, and on a new homing', async () => {
    const f = await fresh();
    f.setup.alignOpen();
    expect(f.setup.aligning).toBe(true);
    await f.machine.disconnect();
    expect(f.setup.align).toBeNull();

    const g = await fresh();
    g.setup.alignOpen();
    g.machine.homedAt = Date.now();
    expect(g.setup.align).toBeNull();
  });
});

describe('Schneidspannung without a link to the THC', () => {
  const USES_THC = '(THC-Soll: 127 V)\n' + FILE_WITHOUT_PROBE;

  it('a job that uses the THC keeps the step open until the operator chooses to cut without the link', async () => {
    const f = await fresh();
    f.job.load('a.nc', USES_THC);
    expect(f.setup.thcStep).toMatchObject({ job: 127, set: null, without: false });
    f.setup.cutWithoutThc();
    expect(f.setup.thcStep).toMatchObject({ without: true });
    // The choice belongs to this file: another one asks again.
    f.job.load('b.nc', USES_THC.replace('G0', 'G00'));
    expect(f.setup.thcStep).toMatchObject({ without: false });
  });

  it('a job that does not use the THC has no such step', async () => {
    const f = await fresh();
    f.job.load('a.nc', 'G21 G90\nG0 X10 Y10\nG1 X20 F1000');
    expect(f.setup.thcStep).toBeNull();
  });
});

describe('Antasten einfügen', () => {
  it('puts the probes in, searching 20 mm deep, and says so', async () => {
    const f = await fresh();
    f.job.load('fusion-halter.nc', FILE_WITHOUT_PROBE);
    expect(f.setup.unprobed).toBe(12);
    f.setup.addProbes();
    expect(f.setup.unprobed).toBe(0);
    expect(f.job.name).toBe('fusion-halter.nc');
    expect(f.job.text).toContain('G38.2 Z-20 F');
    expect(f.notice.current?.text).toBe(
      'Antasten vor 12 Zündungen eingefügt, es sucht bis 20 mm unter dem Nullpunkt. Die Datei selbst ist unverändert.',
    );
  });

  it('says why when it cannot', async () => {
    const f = await fresh();
    f.job.load('relativ.nc', 'G91 G21\nG0 X10 Y10 Z3\nM3\nG1 X5 F2000\nM5');
    f.setup.addProbes();
    expect(f.notice.current).toMatchObject({ tone: 'warn', text: expect.stringContaining('G91') });
    expect(f.job.text).not.toContain('G38.2');
  });

  it('says why when the job cannot be replaced (a job is interrupted)', async () => {
    const f = await fresh();
    f.job.load('fusion-halter.nc', FILE_WITHOUT_PROBE);
    vi.spyOn(f.job, 'load').mockReturnValue(false);
    f.setup.addProbes();
    expect(f.notice.current).toMatchObject({ tone: 'warn', text: 'Job läuft noch' });
    expect(f.job.text).not.toContain('G38.2');
  });
});

describe('Ecke mit dem Laserkreuz', () => {
  /** A laser 30 mm right of and 20 mm in front of the torch. */
  async function withLaser() {
    const f = await fresh();
    const { sheetForm } = await import('./sheet-form.svelte');
    sheetForm.laser = { x: 30, y: -20 };
    return f;
  }

  it('"Ecke hier" puts the corner under the laser crosshair, not the torch', async () => {
    const f = await withLaser();
    await f.at(100, 50);
    f.setup.zeroXY();
    await answers();
    expect(fake.sent).toEqual(['G10 L2 P1 X130 Y30 G21']);
  });

  it('Ausrichten: point 1 is where the laser crosshair stands', async () => {
    const f = await withLaser();
    await f.at(100, 50);
    f.setup.alignOpen();
    const done = f.setup.alignPoint1();
    await answers();
    expect(fake.sent).toEqual(['G10 L2 P1 X130 Y30 G21']);
    await f.at(100, 50, { x: 130, y: 30, z: OLD.z });
    await done;
    expect(f.setup.align).toEqual({ step: 2, p1: [130, 30], error: null });
  });

  it('takes the torch when Optionen say "Ecke anfahren mit Brenner"', async () => {
    const f = await withLaser();
    const { sheetForm } = await import('./sheet-form.svelte');
    sheetForm.setPointer('corner', 'torch');
    await f.at(100, 50);
    f.setup.zeroXY();
    await answers();
    expect(fake.sent).toEqual(['G10 L20 P1 X0 Y0']);
  });
});
