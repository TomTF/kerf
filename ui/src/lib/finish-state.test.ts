// Läuft, Pause, Fertig and the next sheet against a fake backend: the feed override of a run, the
// ways on from Fertig, the start dialog that waits for the same stop to be ticked, and the feed of
// a run kept for the material.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import type { MachineBackend, MachineStatus, Realtime, SessionEvent, SessionJobEvent, ThcBackend } from './backend/types';
import type { CutParams, Placement, Shape, Template } from './cam/types';
import { PLATE_WITH_HOLE } from './job/fixtures';

/** localStorage for the sheet store. */
const stored = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => stored.get(k) ?? null,
  setItem: (k: string, v: string) => void stored.set(k, v),
  removeItem: (k: string) => void stored.delete(k),
});

const fake = vi.hoisted(() => ({
  handler: null as ((ev: SessionEvent) => void) | null,
  jobHandler: null as ((ev: SessionJobEvent) => void) | null,
  started: 0,
  realtime: [] as string[],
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
    async send() {},
    async realtime(cmd: Realtime) {
      fake.realtime.push(cmd);
    },
    async onEvent(handler) {
      fake.handler = handler;
      return () => {};
    },
    async jobStart() {
      fake.started += 1;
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
  // No THC answers: the job is cut without it (asked once, see cutWithoutThc).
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

/** The CAM core: one rectangle part, and a job with Kerf's head lines for the cut data. */
/** The chart of the plasma source. */
vi.mock('./profile/sources', async (original) => {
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
    volts: 120,
    checked: false,
  });
  const real = await original<typeof import('./profile/sources')>();
  return { ...real, sourceOf: (id: string | null) => ({ ...real.sourceOf(id)!, rows: [entry(3), entry(5)] }) };
});

vi.mock('./cam/wasm', () => {
  class CamError extends Error {}
  const shape = (t: Template): Shape => {
    if (t.kind !== 'rect') throw new CamError('Maße ungültig');
    return {
      outer: {
        verts: [
          { x: 0, y: 0, b: 0 },
          { x: t.w, y: 0, b: 0 },
          { x: t.w, y: t.h, b: 0 },
          { x: 0, y: t.h, b: 0 },
        ],
      },
      holes: [],
    };
  };
  const cam = {
    shape,
    placed: (p: Placement): Shape => ({ outer: { verts: p.shape.outer.verts.map((v) => ({ ...v, x: v.x + p.x, y: v.y + p.y })) }, holes: [] }),
    // The parts' places in a comment: another layout is another job.
    plan: (job: { cut: CutParams; parts: Placement[] }) => ({
      gcode: `%\n(Material: ${job.cut.material} ${job.cut.thickness} mm, ${job.cut.current} A, ${job.cut.torch})\n(Vorschub ${job.cut.feed} mm/min, Zuendhoehe 3,8 mm)\n(Teile ${job.parts.map((p) => `${p.x},${p.y}`).join(' ')})\n${PLATE_WITH_HOLE.slice(2)}`,
      warnings: [],
      toolpaths: [],
    }),
    nest: () => ({ placements: [], left: [] }),
  };
  return { cam, CamError, loadCam: async () => {} };
});

const settle = async () => {
  await vi.advanceTimersByTimeAsync(0);
  flushSync();
};

/** `sheet`: the job taken from Schneiden (a Kerf job), else a file from elsewhere. */
async function fresh(sheet = false) {
  vi.resetModules();
  const { machine } = await import('./machine.svelte');
  const { job } = await import('./job/job.svelte');
  const { phase } = await import('./phase-state.svelte');
  const { setup } = await import('./setup-state.svelte');
  const { finish } = await import('./finish-state.svelte');
  const { plate } = await import('./cam/plate.svelte');
  const { notice } = await import('./notice.svelte');
  await machine.connect({ kind: 'simulator' });
  /** A status report: the state and the feed override. */
  const report = async (kind: 'idle' | 'run' | 'jog' | 'hold' = 'idle', feed = 100) => {
    const value: MachineStatus = {
      state: kind === 'hold' ? { kind, code: 0 } : { kind },
      mpos: { x: 100, y: 100, z: -10 },
      wpos: { x: 0, y: 0, z: 5 },
      wco: { x: 100, y: 100, z: -15 },
      feed: 0,
      spindle: 0,
      pins: { limitX: false, limitY: false, limitZ: false, probe: false, toolsetter: false, door: false, hold: false, reset: false, cycleStart: false },
      overrides: { feed, rapid: 100, spindle: 100 },
      sd: null,
    };
    fake.handler?.({ session: machine.session, event: { type: 'message', value: { type: 'status', value } } });
    await settle();
  };
  const jobEvent = async (event: SessionJobEvent['event']) => {
    fake.jobHandler?.({ session: machine.session, event });
    await settle();
  };
  /** Runs the loaded job to its end; the override goes to `feed` in its first contour. */
  const cut = async (feed = 100) => {
    await job.start();
    await report('run', 100);
    await jobEvent({ type: 'progress', value: { acked: 8, total: 40 } });
    await report('run', feed);
    vi.advanceTimersByTime(60_000);
    await jobEvent({ type: 'end', value: { kind: 'done' } });
    await report('idle', feed);
  };
  await report();
  if (sheet) {
    const { takeSheet } = await import('./job/take-sheet');
    await plate.load();
    plate.setCut('Maschinenbrenner', 'Baustahl', 3);
    plate.add({ kind: 'rect', w: 50, h: 50, r: 0 }, 'A', 1);
    expect(takeSheet()).toBe(true);
  } else {
    job.load('a.nc', PLATE_WITH_HOLE);
  }
  // Homed, corner and surface set, the preview seen, the THC left out: Start is ready.
  machine.previewPrepared();
  job.markPreviewSeen();
  setup.cutWithoutThc();
  // A minute later (the zero belongs to before the cut), with a fresh report.
  vi.advanceTimersByTime(60_000);
  await report();
  return { machine, job, phase, setup, finish, plate, notice, report, jobEvent, cut };
}

beforeEach(() => {
  stored.clear();
  fake.handler = null;
  fake.jobHandler = null;
  fake.started = 0;
  fake.realtime = [];
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 18, 12, 17));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('a run', () => {
  it('remembers the feed override and the contour it changed in', async () => {
    const f = await fresh();
    expect(f.setup.current.ready).toBe(true);
    await f.job.start();
    await f.report('run', 100);
    expect(f.phase.current).toBe('running');
    expect(f.finish.feed).toEqual({ pct: 100, since: null });
    // In contour 2 the operator turns it down.
    await f.jobEvent({ type: 'progress', value: { acked: 25, total: 40 } });
    await f.report('run', 90);
    expect(f.finish.feed).toEqual({ pct: 90, since: 2 });
    await f.report('hold', 90);
    expect(f.phase.current).toBe('paused');
    await f.jobEvent({ type: 'end', value: { kind: 'done' } });
    await f.report('idle', 90);
    expect(f.phase.current).toBe('finished');
    // A file from elsewhere: the line, from contour 2, without a value for the material.
    expect(f.finish.hint).toMatchObject({ pct: 90, since: 2, feed: null, cut: null, entry: null });
  });
});

describe('Fertig and the next sheet', () => {
  it('leaves the corner free; the dialog opens over Fertig, Abbrechen goes back to it', async () => {
    const f = await fresh();
    await f.cut();
    expect(f.phase.current).toBe('finished');
    expect(f.phase.zeroLock).toBeNull();
    // As after any cut, the corner was used.
    expect(f.setup.current.sheet.parts[0]!.done).toBe(false);

    f.finish.next();
    await settle();
    // Fertig stays behind the dialog; Einrichten already counts the sheet as the next one.
    expect(f.phase.current).toBe('finished');
    expect(f.setup.current.steps.find((s) => s.id === 'sheet')).toMatchObject({ done: true, state: 'gleicher Anschlag' });
    expect(f.finish.view?.rows[1]?.text).toBe('Ecke wie beim letzten Blech (gesetzt 12:17), liegt gerade');
    expect(f.finish.view?.start).toEqual({ state: 'locked', why: 'erst bestätigen' });
    // A tap on the locked "Starten" does nothing.
    f.finish.start();
    expect(fake.started).toBe(1);

    f.finish.cancel();
    await settle();
    expect(f.phase.current).toBe('finished');
    expect(f.finish.view).toBeNull();
    expect(f.setup.current.sheet.parts[0]!.done).toBe(false);
  });

  it('starts only once the same stop is ticked, and is Fertig again after it', async () => {
    const f = await fresh();
    await f.cut();
    f.finish.next();
    f.finish.confirm(true);
    await settle();
    expect(f.finish.view?.start).toEqual({ state: 'ready', why: null });
    f.finish.start();
    await settle();
    expect(fake.started).toBe(2);
    expect(f.finish.dialog).toBeNull();
    await f.report('run');
    expect(f.phase.current).toBe('running');
    vi.advanceTimersByTime(60_000);
    await f.jobEvent({ type: 'end', value: { kind: 'done' } });
    await f.report('idle');
    // The way picked belonged to the cut before: Fertig again, the corner used once more.
    expect(f.phase.current).toBe('finished');
    expect(f.phase.choice).toBeNull();
  });

  it('after a rest job: Abbrechen keeps Fertig and the rest job, Starten cuts the whole job', async () => {
    const f = await fresh();
    expect(f.job.resumeFrom(1)).toBeNull();
    // The rest job is a new load: the THC question again.
    f.setup.cutWithoutThc();
    await f.cut();
    expect(f.phase.current).toBe('finished');
    expect(f.job.resumedAt).toBe(2);
    f.finish.next();
    await settle();
    // The dialog speaks of the whole job.
    expect(f.finish.view?.rows[0]?.text).toContain('2 Konturen');
    f.finish.cancel();
    await settle();
    expect(f.phase.current).toBe('finished');
    expect(f.job.resumedAt).toBe(2);
    f.finish.next();
    f.finish.confirm(true);
    await settle();
    expect(f.finish.view?.start.state).toBe('ready');
    f.finish.start();
    await settle();
    expect(fake.started).toBe(2);
    expect(f.job.resumedAt).toBe(0);
    expect(f.job.full).toBeNull();
  });

  it('a job loaded again while the dialog is open (the same one) ends Fertig, the dialog and its way', async () => {
    const f = await fresh(true);
    const { takeSheet } = await import('./job/take-sheet');
    await f.cut();
    f.finish.next();
    f.finish.confirm(true);
    await settle();
    // "Übernehmen" in Schneiden again: the same text, but a new load.
    expect(takeSheet()).toBe(true);
    await settle();
    expect(f.phase.current).toBe('setup');
    expect(f.phase.choice).toBeNull();
    expect(f.finish.dialog).toBeNull();
    // The corner counts as used, not as "gleicher Anschlag"; Start is not green without the tick.
    expect(f.setup.current.steps.find((st) => st.id === 'sheet')?.done).toBe(false);
    expect(f.setup.current.ready).toBe(false);
  });

  it('the same after "von vorn" (resumeFrom(0))', async () => {
    const f = await fresh();
    await f.cut();
    f.finish.next();
    await settle();
    expect(f.job.resumeFrom(0)).toBeNull();
    await settle();
    expect(f.phase.current).toBe('setup');
    expect(f.phase.choice).toBeNull();
    expect(f.finish.dialog).toBeNull();
    expect(f.setup.current.steps.find((st) => st.id === 'sheet')?.done).toBe(false);
  });

  it('after a rest job "Starten" checks the whole job again and stays in Einrichten when it cannot start', async () => {
    // Contour 1 without a probe: the whole job has an error, the rest from contour 2 has none.
    const text = PLATE_WITH_HOLE.replace('G38.2 Z-50 F1000\nG10 L20 P1 Z-1.5\n', '');
    const f = await fresh();
    f.job.load('c.nc', text);
    f.job.markPreviewSeen();
    expect(f.job.resumeFrom(1)).toBeNull();
    f.setup.cutWithoutThc();
    await settle();
    await f.cut();
    expect(f.phase.current).toBe('finished');
    // The surface probed after the cut: the whole job does not probe every pierce.
    f.machine.previewPrepared();
    f.finish.next();
    f.finish.confirm(true);
    await settle();
    expect(f.finish.view?.start.state).toBe('ready');
    f.finish.start();
    await settle();
    expect(fake.started).toBe(1);
    expect(f.phase.current).toBe('setup');
    expect(f.job.full).toBeNull();
    expect(f.notice.current).toMatchObject({ tone: 'warn', text: 'Der ganze Job lässt sich so nicht starten: in Einrichten steht, was fehlt.' });
  });

  it('takes the tick back when the angle changes, and closes for another job', async () => {
    const f = await fresh();
    await f.cut();
    f.finish.next();
    f.finish.confirm(true);
    await settle();
    expect(f.finish.confirmed).toBe(true);
    f.job.setRotation(1.5);
    await settle();
    expect(f.finish.confirmed).toBe(false);
    expect(f.finish.view?.start.why).toBe('erst bestätigen');
    // Another job loaded (from Schneiden, the library): Fertig is over, so is the dialog and its way.
    f.job.load('b.nc', `${PLATE_WITH_HOLE}\n`);
    await settle();
    expect(f.finish.view).toBeNull();
    expect(f.phase.choice).toBeNull();
    expect(f.phase.current).toBe('setup');
  });

  it('locks "Starten" while the machine is not at rest, and says an override off 100 %', async () => {
    const f = await fresh();
    await f.cut(90);
    f.finish.next();
    f.finish.confirm(true);
    await f.report('jog', 90);
    expect(f.finish.view?.start).toEqual({ state: 'locked', why: 'Maschine ist nicht bereit' });
    expect(f.finish.view?.rows.at(-1)).toMatchObject({ id: 'feed', text: 'steht auf 90 %', warn: true });
  });

  it('a new sheet: corner and surface anew, the old angle gone, no amber "schon geschnitten"', async () => {
    const f = await fresh();
    f.job.setRotation(3);
    await f.cut();
    f.finish.fresh();
    await settle();
    expect(f.phase.current).toBe('setup');
    expect(f.job.rotation).toBe(0);
    const [corner, surface] = f.setup.current.sheet.parts;
    expect(corner).toMatchObject({ done: false, warn: false, now: true });
    expect(surface!.done).toBe(false);
  });

  it('a new sheet has nothing cut on it: the locked areas of the old one go', async () => {
    const f = await fresh();
    f.plate.markCut([{ minX: 0, minY: 0, maxX: 50, maxY: 50 }], 1, false);
    f.job.setRotation(3);
    await f.cut();
    f.finish.fresh();
    expect(f.plate.used).toEqual([]);
    expect(f.job.rotation).toBe(0);
    // The undo is whole: the areas, the old angle and Fertig come back.
    expect(f.notice.current?.text).toBe('1 Fläche freigegeben.');
    f.notice.act();
    expect(f.plate.used.length).toBe(1);
    expect(f.job.rotation).toBe(3);
    expect(f.phase.choice).toBeNull();
    expect(f.phase.current).toBe('finished');
  });

  it('"Neues Blech …" after "Weitere Teile", taken back: the areas and their corner lock return', async () => {
    const f = await fresh(true);
    await f.cut();
    f.finish.more(() => {});
    const lock = f.phase.cornerLock;
    expect(lock).not.toBeNull();
    // As NewSheetDialog does it.
    const { freeAllWithUndo } = await import('./finish-state.svelte');
    const before = f.phase.sheetChanged();
    freeAllWithUndo(() => f.phase.restoreChoice(before));
    expect(f.phase.choice?.way).toBe('new');
    expect(f.phase.cornerLock).toBeNull();
    f.notice.act();
    expect(f.phase.choice).toEqual(before);
    expect(f.plate.used.length).toBe(1);
    expect(f.phase.cornerLock).toBe(lock);
    expect(f.setup.more).toBe('cut');
  });

  it('the next sheet at the same stop has nothing cut on it either, once it starts', async () => {
    const f = await fresh();
    f.plate.markCut([{ minX: 0, minY: 0, maxX: 50, maxY: 50 }], 1, false);
    await f.cut();
    f.finish.next();
    f.finish.cancel();
    expect(f.plate.used.length).toBe(1);
  });

  it('more parts from this sheet: the cut parts are locked in Schneiden, the corner stays', async () => {
    const f = await fresh(true);
    await f.cut();
    const go = vi.fn();
    f.finish.more(go);
    await settle();
    expect(go).toHaveBeenCalledOnce();
    expect(f.phase.current).toBe('setup');
    expect(f.plate.used.length).toBe(1);
    expect(f.plate.parts).toEqual([]);
    expect(f.notice.current?.text).toBe('1 geschnittenes Teil ist gesperrt, neue Teile kommen daneben.');
    // The job just cut is still loaded: its step holds Start back, the corner is the same sheet's.
    expect(f.setup.current.job.cutAgain).toBe(true);
    expect(f.setup.current.ready).toBe(false);
    expect(f.setup.current.sheet.parts[0]).toMatchObject({ done: true, state: 'gleiches Blech, Teile daneben · 12:17' });
    // The areas lie right only with this corner and angle: both are locked while they are there.
    // Z stays free: the next job may need "Oberfläche antasten".
    expect(f.phase.cornerLock).toBe('Ecke und Winkel gesperrt: die gesperrten Flächen gelten nur mit ihnen. „Neues Blech …“ in Schneiden gibt sie frei.');
    expect(f.phase.zeroLock).toBeNull();
    f.job.setRotation(2);
    expect(f.job.rotation).toBe(0);
    // "Dieselben noch einmal" puts the parts back.
    expect(f.notice.current?.action?.label).toBe('Dieselben noch einmal');
    f.notice.act();
    expect(f.plate.parts.length).toBe(1);
    expect(await f.machine.send('G10 L20 P1 X0 Y0')).toBe(false);
    expect(await f.machine.send('G10 L20 P1 Z-1.5')).toBe(true);
    const { zeroing } = await import('./zeroing.svelte');
    expect(zeroing.refused(['z'])).toBe(false);
    expect(zeroing.refused(['x', 'y'])).toBe(true);
    // The step "Blech": the corner names the lock, the surface may be probed.
    const [corner, surface] = f.setup.current.sheet.parts;
    expect(corner!.reason).toBe(f.phase.cornerLock);
    expect(surface!.reason).toBeNull();
    // "Neues Blech …" is the way out: it is not locked.
    const { sheetForm } = await import('./sheet-form.svelte');
    expect(sheetForm.againBlock).toBeNull();
    // With every area freed the corner may change again.
    f.plate.freeAllUsed();
    expect(f.phase.cornerLock).toBeNull();
  });

  it('more parts from this sheet: a new angle after the areas were freed and given back holds the job', async () => {
    const f = await fresh(true);
    await f.cut();
    f.finish.more(() => {});
    const areas = f.plate.freeAllUsed();
    f.job.setRotation(2);
    expect(f.job.rotation).toBe(2);
    f.plate.restoreUsed(areas);
    await settle();
    expect(f.setup.more).toBe('moved');
    expect(f.setup.current.job).toMatchObject({ cutAgain: false, onUsed: 'moved' });
    expect(f.setup.current.steps.find((s) => s.id === 'job')).toMatchObject({ done: false, state: 'Ecke/Winkel neu: gesperrte Flächen stimmen nicht mehr' });
    expect(f.setup.current.ready).toBe(false);
  });

  it('a job that cuts into a locked area is held, also without "Weitere Teile" (after a restart)', async () => {
    const f = await fresh();
    expect(f.setup.current.ready).toBe(true);
    // The test file cuts within 0..50 mm.
    f.plate.markCut([{ minX: 0, minY: 0, maxX: 200, maxY: 200 }], 1, false);
    await settle();
    expect(f.setup.onUsed).toBe('into');
    expect(f.setup.current.steps.find((s) => s.id === 'job')).toMatchObject({ done: false, warn: true, state: 'Job schneidet in gesperrte Fläche' });
    expect(f.setup.current.ready).toBe(false);
    f.plate.freeAllUsed();
    await settle();
    expect(f.setup.onUsed).toBeNull();
    expect(f.setup.current.ready).toBe(true);
  });

  it('more parts from this sheet: a new job from Schneiden goes beside the cut one with the same corner', async () => {
    const f = await fresh(true);
    await f.cut();
    f.finish.more(() => {});
    f.plate.add({ kind: 'rect', w: 40, h: 40, r: 0 }, 'B', 1);
    const b = f.plate.boxes.get(f.plate.parts[0]!.id)!;
    expect(f.plate.used.some((u) => b.minX < u.maxX && u.minX < b.maxX && b.minY < u.maxY && u.minY < b.maxY)).toBe(false);
    const { takeSheet } = await import('./job/take-sheet');
    expect(takeSheet()).toBe(true);
    await settle();
    expect(f.setup.more).toBe('beside');
    expect(f.setup.current.job.cutAgain).toBe(false);
    expect(f.setup.current.sheet.parts[0]).toMatchObject({ done: true, warn: false, state: 'gleiches Blech, Teile daneben · 12:17' });
    // A new sheet from Schneiden ends it: corner anew.
    f.phase.sheetChanged();
    await settle();
    expect(f.setup.current.sheet.parts[0]!.done).toBe(false);
  });
});

describe('Wie war der Schnitt?', () => {
  it('opens the cut data with what was seen, for the material chosen in Schneiden', async () => {
    const f = await fresh(true);
    const { nav } = await import('./nav.svelte');
    await f.cut();
    const go = vi.fn();
    f.finish.rate('good', go);
    expect(go).not.toHaveBeenCalled();
    expect(f.finish.rating).toBe('good');
    f.finish.rate('drossBelow', go);
    expect(go).toHaveBeenCalledOnce();
    expect(nav.cutHelp).toEqual({ rating: 'drossBelow', entry: { torch: 'Maschinenbrenner', cartridge: 'Standard', material: 'Baustahl', thickness: 3 } });
  });

  it('does not switch the material in Schneiden unasked: a notice says what to choose', async () => {
    const f = await fresh(true);
    const { nav } = await import('./nav.svelte');
    await f.cut();
    f.plate.setCut('Maschinenbrenner', 'Baustahl', 5);
    const go = vi.fn();
    f.finish.rate('bevel', go);
    expect(go).not.toHaveBeenCalled();
    expect(nav.cutHelp).toBeNull();
    expect(f.notice.current?.text).toBe(
      'Der Schnitt lief mit Baustahl 3 mm, in Schneiden ist Baustahl 5 mm gewählt. Dort Baustahl 3 mm wählen, um die Schnittdaten anzupassen.',
    );
  });

  it('a file from elsewhere: where to change it instead', async () => {
    const f = await fresh();
    await f.cut();
    const go = vi.fn();
    f.finish.rate('notThrough', go);
    expect(go).not.toHaveBeenCalled();
    expect(f.notice.current?.text).toBe('Die Datei kommt nicht aus Kerf: die Schnittdaten im CAM-Programm anpassen.');
  });
});

describe('Vorschub merken', () => {
  it('keeps the feed for the material, makes the job again with it and puts the override to 100 %; undo takes all back', async () => {
    const f = await fresh(true);
    await f.cut(90);
    expect(f.finish.hint).toMatchObject({ pct: 90, feed: 2286, written: false });
    const before = f.job.text;
    const loadedAt = f.job.stamps.loadedAt;

    f.finish.writeFeed();
    await settle();
    expect(f.plate.overrides['Maschinenbrenner|Baustahl|3']?.values.feed).toBe(2286);
    expect(f.job.text).toContain('(Vorschub 2286 mm/min');
    // The same job made again: Fertig, its stamps and the sheet link stay.
    expect(f.phase.current).toBe('finished');
    expect(f.job.stamps.loadedAt).toBe(loadedAt);
    expect(f.job.origin).toEqual({ kind: 'sheet', key: f.plate.fingerprint });
    expect(fake.realtime).toEqual(['feedReset']);
    expect(f.finish.hint).toMatchObject({ written: true });
    expect(f.finish.written?.retaken).toBe(true);
    // A second tap does nothing.
    f.finish.writeFeed();
    expect(fake.realtime).toEqual(['feedReset']);

    f.finish.undo();
    await settle();
    expect(f.plate.overrides['Maschinenbrenner|Baustahl|3']).toBeUndefined();
    expect(f.job.text).toBe(before);
    expect(f.job.origin).toEqual({ kind: 'sheet', key: f.plate.fingerprint });
    expect(fake.realtime).toEqual(['feedReset', 'feedReset', 'feedMinus10']);
    expect(f.finish.hint).toMatchObject({ written: false });
  });

  it('undo without a live link: the cut data go back, the job keeps the new feed at 100 %, the notice says so', async () => {
    const f = await fresh(true);
    await f.cut(90);
    f.finish.writeFeed();
    await settle();
    const made = f.job.text;
    // No report for a while: the link counts as stale.
    vi.advanceTimersByTime(10_000);
    await settle();
    expect(f.machine.stale).toBe(true);
    f.finish.undo();
    await settle();
    expect(f.plate.overrides['Maschinenbrenner|Baustahl|3']).toBeUndefined();
    expect(f.job.text).toBe(made);
    expect(fake.realtime).toEqual(['feedReset']);
    expect(f.notice.current).toMatchObject({
      tone: 'warn',
      text: 'Schnittdaten zurückgenommen. Der geladene Job behält den neuen Vorschub, der Regler bleibt auf 100 %.',
    });
  });

  it('a Kerf job that is not the sheet now: the material only, the job and the override stay', async () => {
    const f = await fresh(true);
    await f.cut(90);
    // The sheet changed in Schneiden since the job was taken.
    f.plate.add({ kind: 'rect', w: 40, h: 40, r: 0 }, 'B', 1);
    const before = f.job.text;
    f.finish.writeFeed();
    await settle();
    expect(f.plate.overrides['Maschinenbrenner|Baustahl|3']?.values.feed).toBe(2286);
    expect(f.job.text).toBe(before);
    expect(fake.realtime).toEqual([]);
    expect(f.finish.written?.retaken).toBe(false);
  });
});
