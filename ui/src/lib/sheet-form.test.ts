// The free sheet shape store against fake machine, job, zero and sheet stores: tracing with the
// laser offset, closing at point 1, the lock while lines cross, taking, the check at point 1 for a
// shape from before (also while a rest job locks the zero), moving only after the homing, a double
// tap, the probe that counts only with its Z zero, the place found for a file, and what is kept
// across a restart.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readProgram } from './job/program';

const stored = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => stored.get(k) ?? null,
  setItem: (k: string, v: string) => void stored.set(k, v),
  removeItem: (k: string) => void stored.delete(k),
});

const fake = vi.hoisted(() => ({
  machine: {
    link: 'connected',
    stale: false,
    homed: true,
    homedAt: 1000 as number | null,
    offsetPending: false,
    zero: { x: null, y: null, z: 5 as number | null },
    status: { mpos: { x: 0, y: 0, z: 0 }, wco: { x: 0, y: 0, z: 0 }, state: { kind: 'idle' } } as {
      mpos: { x: number; y: number; z: number };
      wco: { x: number; y: number; z: number };
      state: { kind: string };
    },
  },
  zeros: [] as unknown[],
  moves: [] as string[][],
  unseen: 0,
  phase: { zeroLock: null as string | null },
  job: { run: 'idle', program: null, text: '', rotation: 0, origin: null } as Record<string, unknown>,
  shapes: [] as unknown[],
  sheet: { w: 1000, h: 1500, margin: 10, gap: 10 } as Record<string, unknown>,
}));

vi.mock('./machine.svelte', () => ({ machine: fake.machine }));
vi.mock('./job/job.svelte', () => ({
  job: new Proxy(
    {
      sequence: async (lines: string[]) => {
        fake.moves.push(lines);
        return null;
      },
      unseePreview: () => void fake.unseen++,
    } as Record<string, unknown>,
    { get: (o, k: string) => (k in o ? o[k] : fake.job[k]) },
  ),
}));
vi.mock('./phase-state.svelte', () => ({
  phase: {
    get zeroLock() {
      return fake.phase.zeroLock;
    },
  },
}));
vi.mock('./notice.svelte', () => ({ notice: { show: () => {} } }));
vi.mock('./zeroing.svelte', () => ({
  zeroing: {
    zero: async (...args: unknown[]) => {
      fake.zeros.push(args);
      return true;
    },
  },
}));
vi.mock('./cam/plate.svelte', () => ({
  CRATER: 1.5,
  plate: {
    get sheet() {
      return fake.sheet;
    },
    layoutFaults: { beyond: new Set(), edge: new Set() },
    // Lead-in 4 mm, kerf 1.5 mm: ceil(4 + 1.5 + 1.5) = 7 mm clearance.
    clearance: 7,
    options: { leadIn: 4 },
    cut: { kerf: 1.5 },
    setSheet: (s: Record<string, unknown>) => (fake.sheet = { ...fake.sheet, ...s }),
    setShape: (outline: unknown, size?: Record<string, unknown>) => {
      fake.shapes.push(outline);
      fake.sheet = outline ? { ...fake.sheet, outline } : { w: fake.sheet.w, h: fake.sheet.h, margin: fake.sheet.margin, gap: fake.sheet.gap, ...size };
    },
  },
}));

async function fresh() {
  vi.resetModules();
  return (await import('./sheet-form.svelte')).sheetForm;
}

/** The torch at (x, y). */
const at = (x: number, y: number) => (fake.machine.status = { ...fake.machine.status, mpos: { x, y, z: 0 } });

beforeEach(() => {
  stored.clear();
  fake.zeros = [];
  fake.shapes = [];
  fake.sheet = { w: 1000, h: 1500, margin: 10, gap: 10 };
  fake.machine.homedAt = 1000;
  fake.machine.homed = true;
  fake.machine.zero = { x: null, y: null, z: 5 };
  fake.moves = [];
  fake.unseen = 0;
  fake.phase.zeroLock = null;
  fake.job = { run: 'idle', program: null, text: '', rotation: 0, origin: null };
  fake.machine.status = { mpos: { x: 0, y: 0, z: 0 }, wco: { x: 0, y: 0, z: 0 }, state: { kind: 'idle' } };
});

describe('tracing', () => {
  it('takes the crosshair: the torch position plus the laser offset', async () => {
    const f = await fresh();
    f.setMode('free');
    f.setLaser(-40, 10);
    at(240, 290);
    f.addPoint();
    expect(f.points).toEqual([[200, 300]]);
  });

  it('locks "Form schließen" under three points, and closes back at point 1', async () => {
    const f = await fresh();
    f.setMode('free');
    expect(f.closeBlock).toBe('mindestens 3 Punkte');
    for (const [x, y] of [
      [100, 100],
      [500, 100],
      [500, 400],
    ] as const)
      at(x, y), f.addPoint();
    expect(f.closeBlock).toBeNull();
    // Back within 5 mm of point 1: closed, no fourth point.
    at(103, 102);
    f.addPoint();
    expect(f.closed).toBe(true);
    expect(f.points).toHaveLength(3);
    expect(f.valid).toBe(true);
  });

  it('locks "Punkt hier" while the last line crosses an old one, until that point is deleted', async () => {
    const f = await fresh();
    f.setMode('free');
    for (const [x, y] of [
      [0, 0],
      [400, 0],
      [400, 300],
      [200, -100],
    ] as const)
      at(x, y), f.addPoint();
    expect(f.crossing).toEqual({ a: 2, b: 0 });
    expect(f.pointBlock).toBe('erst Kreuzung lösen');
    f.removeLast();
    expect(f.crossing).toBeNull();
    expect(f.pointBlock).toBeNull();
  });
});

describe('taking the shape', () => {
  async function closed() {
    const f = await fresh();
    f.preview(
      [
        [200, 300],
        [800, 280],
        [700, 700],
      ],
      true,
      false,
    );
    return f;
  }

  it('puts the zero on the lower left of its box and gives Schneiden the shape', async () => {
    const f = await closed();
    expect(await f.take()).toBe(true);
    expect(fake.zeros).toEqual([[['x', 'y'], true, { x: 200, y: 280, rot: 0 }]]);
    expect(fake.sheet.outline).toEqual([
      [0, 20],
      [600, 0],
      [500, 420],
    ]);
    expect(f.check).toBe(false);
    expect(f.last?.points).toHaveLength(3);
  });

  it('wants point 1 checked after a new homing, and for the shape reused from Schneiden', async () => {
    const f = await closed();
    await f.take();
    fake.machine.homedAt = 2000;
    expect(f.check).toBe(true);
    f.useRect(1000, 1500);
    expect(fake.sheet.outline).toBeUndefined();
    f.reuseLast();
    expect(f.free && f.closed && f.check).toBe(true);
    // On point 1 (the laser offset taken into account), then confirmed: it counts again.
    f.setLaser(10, 0);
    at(190, 300);
    expect(f.onPoint1).toBe(true);
    await f.take();
    expect(f.check).toBe(false);
  });

  it('asks before the traced points go, and keeps them on "Behalten"', async () => {
    const f = await closed();
    f.setMode('rect');
    expect(f.asking).toBe('rect');
    f.answer(false);
    expect(f.mode).toBe('free');
    expect(f.points).toHaveLength(3);
    f.setMode('rect');
    f.answer(true);
    expect(f.mode).toBe('rect');
    expect(f.points).toEqual([]);
  });

  it('is remembered across a restart, laser offset included', async () => {
    const f = await fresh();
    f.setLaser(-38.5, 12);
    f.preview(
      [
        [200, 300],
        [800, 280],
        [700, 700],
      ],
      true,
      false,
    );
    await f.take();
    const again = await fresh();
    expect(again.free && again.closed).toBe(true);
    expect(again.points).toHaveLength(3);
    expect(again.laser).toEqual({ x: -38.5, y: 12 });
    expect(again.taken).not.toBeNull();
  });
});

describe('the review fixes', () => {
  const tri: [number, number][] = [
    [200, 300],
    [800, 280],
    [700, 700],
  ];

  it('takes a double tap on the same spot as one point', async () => {
    const f = await fresh();
    f.setMode('free');
    at(100, 100);
    f.addPoint();
    at(100.4, 100.2);
    f.addPoint();
    expect(f.points).toHaveLength(1);
  });

  it('reads a point only at standstill', async () => {
    const f = await fresh();
    f.setMode('free');
    fake.machine.status = { ...fake.machine.status, state: { kind: 'jog' } };
    expect(f.pointBlock).toBe('Maschine fährt noch');
    f.addPoint();
    expect(f.points).toEqual([]);
  });

  it('moves to a point only after the homing (G53 needs it)', async () => {
    const f = await fresh();
    f.preview(tri, true, true);
    fake.machine.homed = false;
    fake.machine.homedAt = null;
    expect(f.moveBlock).toBe('Erst Referenzfahrt');
    await f.goTo(0);
    expect(fake.moves).toEqual([]);
    fake.machine.homed = true;
    await f.goTo(0);
    expect(fake.moves[0]?.at(-1)).toBe('G53 G0 X200 Y300');
  });

  it('checks point 1 after a new homing without a new zero, also while a rest job locks it', async () => {
    const f = await fresh();
    f.preview(tri, true, true);
    fake.machine.homedAt = 2000;
    fake.phase.zeroLock = 'Ecke gesperrt, bis der Job beendet ist';
    expect(f.check).toBe(true);
    at(200, 300);
    expect(f.confirmBlock).toBeNull();
    expect(await f.confirmPoint1()).toBe(true);
    expect(f.check).toBe(false);
    expect(fake.zeros).toEqual([]);
    // And "Neu abfahren" waits for the end of the job.
    expect(f.againBlock).toBe('Ecke gesperrt, bis der Job beendet ist');
    f.again();
    expect(f.asking).toBeNull();
  });

  it('counts the probe only with the Z zero it gave', async () => {
    const f = await fresh();
    f.preview(tri, true, true);
    f.probed([500, 450]);
    expect(f.probeInside).toBe(true);
    fake.machine.zero = { x: null, y: null, z: 9 };
    expect(f.probeInside).toBe(false);
  });

  it('asks to trace again when the laser offset changes under open points', async () => {
    const f = await fresh();
    f.setMode('free');
    at(100, 100);
    f.addPoint();
    f.setLaser(-40, 0);
    expect(f.laserChanged).toBe(true);
    expect(f.pointBlock).toBe('Laserversatz geändert');
  });

  it('"Lage übernehmen" puts the zero and the turn found and wants the preview seen again', async () => {
    const f = await fresh();
    // A 300 × 100 plate in an upright 160 × 500 shape: only turned by 90° or 270°.
    const plate = ['G21 G90', 'G0 X0 Y0', 'M3', 'G1 X300 Y0 F1000', 'G1 X300 Y100', 'G1 X0 Y100', 'G1 X0 Y0', 'M5'].join('\n');
    fake.job = { ...fake.job, text: plate };
    f.preview(
      [
        [100, 100],
        [260, 100],
        [260, 600],
        [100, 600],
      ],
      true,
      true,
    );
    f.findFit();
    expect(f.fit?.kind).toBe('fits');
    // The proposal shows dashed in the picture: the plate turned upright inside the shape.
    const xs = f.ghost!.flat().map((p) => p[0]);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(100);
    await f.applyFit();
    const [, , zero] = fake.zeros[0] as [unknown, unknown, { rot: number }];
    expect([90, 270]).toContain(zero.rot);
    expect(fake.unseen).toBe(1);
    expect(f.fit).toBeNull();
  });

  it('a Schneiden job 5 mm nearer the edge than arranged reaches over it', async () => {
    const f = await fresh();
    f.preview(
      [
        [0, 0],
        [500, 0],
        [500, 400],
        [0, 400],
      ],
      true,
      true,
    );
    // A 100 mm square at the 10 mm margin: its path half the kerf outside, the lead-in 4 mm before it.
    const part = (dx: number) =>
      readProgram(
        ['G21 G90', `G0 X${5.25 + dx} Y50`, 'M3', `G1 X${9.25 + dx} Y50 F1000`, `G1 X${9.25 + dx} Y9.25`, `G1 X${110.75 + dx} Y9.25`, `G1 X${110.75 + dx} Y110.75`, `G1 X${9.25 + dx} Y110.75`, `G1 X${9.25 + dx} Y50`, 'M5'].join('\n'),
      );
    fake.job = { ...fake.job, origin: { kind: 'sheet', key: 'k' }, program: part(0) };
    expect(f.outside).toEqual([]);
    fake.job = { ...fake.job, program: part(-5) };
    expect(f.outside).toEqual([0]);
  });

  it('a new laser offset asks for point 1 again without a new zero, also under the zero lock', async () => {
    const f = await fresh();
    f.preview(
      [
        [200, 300],
        [800, 280],
        [700, 700],
      ],
      true,
      true,
    );
    f.setLaser(10, 0);
    expect(f.check).toBe(true);
    fake.phase.zeroLock = 'Ecke gesperrt, bis der Job beendet ist';
    at(190, 300);
    expect(await f.confirmPoint1()).toBe(true);
    expect(f.check).toBe(false);
    expect(fake.zeros).toEqual([]);
  });
});

