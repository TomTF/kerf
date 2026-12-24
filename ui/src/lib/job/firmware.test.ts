/**
 * The lines the UI itself writes, run on the real FluidNC firmware (tools/fluidnc-host): probing,
 * jogging, zeroing, moves to a point, and jobs it changes (rotated, resumed, probes put in). The
 * jobs of kerf-cam as they come are checked in crates/kerf-cam/tests/fluidnc_firmware.rs.
 *
 * Skipped unless the firmware is built: `npm run test:fluidnc`.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_OPTIONS } from '../cam/plate.svelte';
import type { Pins } from '../backend/types';
import type { CamOptions, CutParams, Placement } from '../cam/types';
import { cam, loadCamSync } from '../cam/wasm';
import { dotLines, jobProbe, laserTarget, tourStep } from '../drill-marks';
import { holeTargets, tourLines } from '../holes-setup';
import { holdJog, probeTest, probeZero, stepJog, zeroHere } from '../jog';
import { moveZ, TRAVEL } from '../machine-limits';
import { probeHoleProgram } from '../probe-hole-gcode';
import { sourceOf } from '../profile/sources';
import { moveToLines, pointSegDist, type Pt } from '../sheet-shape';
import { undoLine } from '../zero-undo';
import { addProbes, PROBE_MAX, type Probed } from './add-probes';
import { approachLines } from './approach';
import { contact, heightLine } from './contact';
import { FILE_WITHOUT_PROBE } from './fixtures';
import { HAS_FIRMWARE, onFirmware, type FirmwareEvent, type FirmwareRun, type Table } from './firmware';
import { contourSegments, place } from './fit';
import { frameLines } from './frame';
import { JOB_PREAMBLE } from './job.svelte';
import { readProgram, sendableLines, type Move, type Program } from './program';
import { randomJob } from './random-job';
import { restFrom, rotateProgram, type RestJob } from './transform';

const node = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process;

/** One motor step (0.075 mm on X and Y) on both axes: closer the motors cannot follow. */
const XY = 0.11;
const Z = 0.03;
/** The sheet does not lie flat: 1 mm per 100 mm in X, 0.5 mm in Y. */
const SLOPE: [number, number] = [0.01, 0.005];
const SHEET = -80;
/** The sheet falls away to the right: at X700 its surface is far below the travel of Z. */
const GONE: [number, number] = [-0.2, 0];

const job = (text: string) => [JOB_PREAMBLE, ...sendableLines(text)];
const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;
const count = (r: FirmwareRun, what: string) => r.events.filter((e) => e.what === what).length;
/** Tip over the sheet at machine Z `z`. */
const heightAt = (z: number, [x, y]: Pt, slope: Pt = [0, 0]) => z - SHEET - x * slope[0] - y * slope[1];

function ranThrough(r: FirmwareRun) {
  expect({ refused: r.refused, end: r.end, alarm: r.alarm }).toEqual({ refused: null, end: 'done', alarm: null });
}
function standsAt(r: FirmwareRun, [x, y]: Pt, h?: number, tol = Z) {
  expect(Math.hypot(r.at.x - x, r.at.y - y), `at ${r.at.x} ${r.at.y}, not ${x} ${y}`).toBeLessThan(XY);
  if (h !== undefined) expect(Math.abs(r.at.h - h), `height ${r.at.h}, not ${h}`).toBeLessThan(tol);
}

/** Each time the torch burns: where and how high it lit, and the way it went while cutting. */
interface Burn {
  on: FirmwareEvent;
  off: FirmwareEvent;
  way: FirmwareEvent[];
}
function burns(r: FirmwareRun): Burn[] {
  const out: Burn[] = [];
  let on: FirmwareEvent | null = null;
  let way: FirmwareEvent[] = [];
  for (const e of r.events) {
    if (e.what === 'torch_on') [on, way] = [e, []];
    else if (e.what === 'torch_off' && on) {
      out.push({ on, off: e, way });
      on = null;
    }
    if (on) way.push(e);
  }
  expect(on, 'the torch is still on').toBeNull();
  return out;
}

/** Sideways over `sheet` with the torch off and the tip lower than `least` over it. */
function drags(r: FirmwareRun, least = 0.5): string[] {
  let torch = false;
  const out: string[] = [];
  r.events.forEach((e, i) => {
    if (e.what === 'torch_on') torch = true;
    if (e.what === 'torch_off') torch = false;
    const b = r.events[i - 1];
    if (!torch && b && Math.hypot(e.x - b.x, e.y - b.y) > XY && Math.min(b.h, e.h) < least) out.push(`${b.x},${b.y} h${b.h} → ${e.x},${e.y} h${e.h}`);
  });
  return out;
}

/** Distance of a point from a drawn move turned by `deg` around `zero`; an arc is measured as one, not by chords. */
function distanceTo(mv: Move, deg: number, zero: Pt): (p: Pt) => number {
  const at = (x: number, y: number) => place([x, y], deg, zero);
  const [a, b] = [at(mv.from[0], mv.from[1]), at(mv.to[0], mv.to[1])];
  const { arc } = mv;
  if (!arc) return (p) => pointSegDist(p, a, b);
  const c = at(arc.cx, arc.cy);
  const radius = Math.hypot(a[0] - c[0], a[1] - c[1]);
  const turn = (from: Pt, to: Pt) => {
    const w = Math.atan2(to[1] - c[1], to[0] - c[0]) - Math.atan2(from[1] - c[1], from[0] - c[0]);
    return (((arc.ccw ? w : -w) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  };
  const sweep = turn(a, b) < 1e-6 ? 2 * Math.PI : turn(a, b);
  return (p) => (turn(a, p) <= sweep ? Math.abs(Math.hypot(p[0] - c[0], p[1] - c[1]) - radius) : Math.min(Math.hypot(p[0] - a[0], p[1] - a[1]), Math.hypot(p[0] - b[0], p[1] - b[1])));
}

/**
 * The burns cut the contours of `program` (from `first` on), turned by `deg` around `zero`: nothing
 * off the drawn line, no drawn point left out.
 */
function cutsAsDrawn(r: FirmwareRun, program: Program, { deg = 0, zero = [0, 0] as Pt, first = 0, pierce = 0, cut = 0, tol = 0.05 }) {
  const drawn = [...contourSegments(program)].slice(first).map(([, segs]) => segs.map(([a, b]) => [place(a, deg, zero), place(b, deg, zero)] as [Pt, Pt]));
  const lines = [...contourSegments(program).keys()].slice(first).map((c) => program.moves.filter((mv) => mv.contour === c && mv.kind !== 'rapid').map((mv) => distanceTo(mv, deg, zero)));
  const all = burns(r);
  expect(all.length).toBe(drawn.length);
  all.forEach((b, i) => {
    const segs = drawn[i]!;
    const from = segs[0]![0];
    expect(Math.hypot(b.on.x - from[0], b.on.y - from[1]), `contour ${i}: lit beside its start`).toBeLessThan(XY);
    expect(Math.abs(b.on.h - pierce), `contour ${i}: pierced at ${b.on.h}`).toBeLessThan(tol);
    const exact = lines[i]!;
    const off = Math.max(...b.way.map((e) => Math.min(...exact.map((l) => l([e.x, e.y])))));
    expect(off, `contour ${i}: off the line`).toBeLessThan(XY + 0.05);
    const way = b.way.map((e): Pt => [e.x, e.y]).concat([[b.off.x, b.off.y]]);
    const missed = Math.max(...segs.map(([, q]) => Math.min(...way.slice(1).map((p, k) => pointSegDist(q, way[k]!, p)))));
    expect(missed, `contour ${i}: left out`).toBeLessThan(XY + 0.05);
    // Down at cut height once it moves on; the slope of the sheet is the THC's part.
    const lowest = Math.min(...b.way.map((e) => e.h));
    expect(lowest, `contour ${i}: cut height`).toBeGreaterThan(cut - 0.05 - (Math.abs(SLOPE[0]) + Math.abs(SLOPE[1])) * 120);
  });
}

const steel = (t: number): CutParams =>
  sourceOf('powermax45-sync')!.rows.find((c) => c.material === 'Baustahl' && c.thickness === t && c.torch === 'Maschinenbrenner')!;

function parts(): Placement[] {
  return [
    { shape: cam.shape({ kind: 'holePlate', w: 120, h: 80, r: 10, holeD: 20, inset: 22, nx: 2, ny: 1 }), x: 10, y: 10, rot: 0, name: 'Platte' },
    { shape: cam.shape({ kind: 'ring', d: 90, dIn: 40 }), x: 150, y: 10, rot: 0, name: 'Ring' },
  ];
}
const plan = (cut: CutParams, options: Partial<CamOptions> = {}) => cam.plan({ name: 'Test', parts: parts(), cut, options: { ...DEFAULT_OPTIONS, ...options } }).gcode;

beforeAll(async () => {
  const fs = 'node:fs';
  const { readFileSync } = (await import(/* @vite-ignore */ fs)) as { readFileSync: (u: URL) => Uint8Array<ArrayBuffer> };
  loadCamSync(readFileSync(new URL('../wasm/pkg/kerf_wasm_bg.wasm', import.meta.url)));
});

describe.skipIf(!HAS_FIRMWARE).concurrent('on the real FluidNC', { timeout: 60_000 }, () => {
  describe('probing', () => {
    for (const switchTravel of [0.5, 1.5, 3]) {
      it(`"Z antasten" puts Z0 on the sheet (switch travel ${switchTravel})`, async () => {
        const table: Table = { zero: [100, 100], start: [300, 200], height: 60, slope: SLOPE, switchTravel, zeroOff: 7 };
        const mpos = { x: 300, y: 200, z: SHEET + 60 + 300 * SLOPE[0] + 200 * SLOPE[1] };
        const lines = probeZero(mpos, switchTravel)!;
        const r = await onFirmware(`probe-zero-${switchTravel}`, lines, table);
        ranThrough(r);
        standsAt(r, [300, 200], 5);
        expect(count(r, 'torch_on')).toBe(0);
        // What the next line finds: Z10 is 10 mm over the sheet.
        const next = await onFirmware(`probe-zero-next-${switchTravel}`, [...lines, 'G0 Z10'], table);
        ranThrough(next);
        standsAt(next, [300, 200], 10);
      });

      it(`"Antasten testen" ends with the tip off the sheet (switch travel ${switchTravel})`, async () => {
        const r = await onFirmware(`probe-test-${switchTravel}`, probeTest({ x: 0, y: 0, z: SHEET + 20 })!, { height: 20, switchTravel });
        ranThrough(r);
        expect(count(r, 'touch')).toBe(1);
        expect(r.at.h).toBeGreaterThan(1);
      });
    }

    it('without a sheet ends in the probe alarm, above the soft limit', async () => {
      const r = await onFirmware('probe-nothing', probeZero({ x: 700, y: 0, z: -1 }, 1.5)!, { start: [700, 0], slope: GONE, height: -1 - SHEET + 140 });
      expect([r.end, r.alarm]).toEqual(['alarm', 5]);
    });
  });

  /**
   * Ohmic sensing: the shield is a second probe contact. The rule by which Kerf tells the two apart
   * (contact.ts) with what the real controller reports, and the height it gives.
   */
  describe('ohmic sensing', () => {
    const table: Table = { zero: [100, 100], start: [300, 200], height: 60, slope: SLOPE, zeroOff: 7 };
    const at = { x: 300, y: 200, z: SHEET + 60 + 300 * SLOPE[0] + 200 * SLOPE[1] };
    for (const [name, ohmic, by] of [
      ['on bare metal', 0, 'ohmic'],
      ['pressed on a little', 0.4, 'ohmic'],
      ['never', 1000, 'float'],
      ['only after the switch stopped it', 1.8, 'float'],
    ] as const) {
      it(`${name}: the reports name the ${by} contact, and Z0 is on the sheet`, async () => {
        const lines = probeZero(at, 1.5)!;
        const looked = await onFirmware(`ohmic-look-${ohmic}`, lines, { ...table, ohmic });
        ranThrough(looked);
        const reports = looked.said.filter((l) => l.startsWith('<Idle'));
        expect(reports.length, looked.said.join('\n')).toBeGreaterThanOrEqual(2);
        const [pressed, back] = reports.map((l) => /\|Pn:([A-Z]+)/.exec(l)?.[1] ?? '').map((p) => ({ probe: p.includes('P'), toolsetter: p.includes('T') }) as Pins);
        expect(contact(pressed!, back!), reports.join('\n')).toBe(by);
        const r = await onFirmware(`ohmic-height-${ohmic}`, lines.map((l) => heightLine(l, by)), { ...table, ohmic });
        ranThrough(r);
        // Pressed on by `ohmic` before the shield conducts, Kerf takes that for the touch.
        standsAt(r, [300, 200], by === 'ohmic' ? 5 - ohmic : 5);
      });
    }
  });

  describe('jogging and zeroing', () => {
    it('steps go the way they say, whatever modes were left', async () => {
      const r = await onFirmware('jog-step', [stepJog('x', 1, 10), stepJog('y', -1, 100), stepJog('z', 1, 1), stepJog('x', -1, 0.1)], { start: [300, 300], height: 20 });
      ranThrough(r);
      standsAt(r, [309.9, 200], 21);
    });

    it('a held key stops before the end of travel, with no alarm', async () => {
      const at = { x: 700, y: 400, z: -40 };
      const keys = [['x', 1], ['x', -1], ['y', 1], ['y', -1], ['z', 1], ['z', -1]] as const;
      await Promise.all(
        keys.map(async ([axis, dir]) => {
          const r = await onFirmware(`jog-hold-${axis}${dir}`, [holdJog(axis, dir, at)!], { start: [at.x, at.y], slope: GONE, height: heightAt(at.z, [at.x, at.y], GONE) });
          ranThrough(r);
          const [min, max] = TRAVEL[axis];
          const got = axis === 'z' ? r.at.h + SHEET + r.at.x * GONE[0] : r.at[axis];
          expect(near(got, dir > 0 ? max - 0.5 : min + 0.5, XY), `${axis}${dir}: ${got}`).toBe(true);
        }),
      );
    });

    it('zero here, and its undo', async () => {
      const table: Table = { zero: [100, 80], start: [250, 330], height: 12 };
      const zero = await onFirmware('zero', [zeroHere(['x', 'y', 'z']), 'G90 G21', 'G53 G0 X350', 'G54', 'G0 X10 Y20 Z3'], table);
      ranThrough(zero);
      standsAt(zero, [260, 350], 15);
      const undo = undoLine({ axes: ['x', 'y', 'z'], before: { x: 100, y: 80, z: SHEET } } as Parameters<typeof undoLine>[0]);
      const back = await onFirmware('zero-undo', [zeroHere(['x', 'y', 'z']), undo, 'G90 G21 G54', 'G0 X10 Y20 Z3'], table);
      ranThrough(back);
      standsAt(back, [110, 100], 3);
    });
  });

  describe('moves to a point', () => {
    /** Up first: nothing sideways before the torch is at the top. */
    const upFirst = (r: FirmwareRun) => expect(drags(r, 70)).toEqual([]);
    const table: Table = { zero: [200, 200], start: [300, 300], height: 3 };

    it('to a point and to a drill mark, in machine coordinates', async () => {
      for (const [name, lines] of [['move', moveToLines([740.5, 120.25])], ['tour-step', tourStep([740.5, 120.25], moveZ())]] as const) {
        const r = await onFirmware(name, lines, table);
        ranThrough(r);
        upFirst(r);
        standsAt(r, [740.5, 120.25], heightAt(moveZ(), [0, 0]));
      }
    });

    it('the tour of the holes rests with the laser on each', async () => {
      const p = readProgram(plan(steel(3)));
      const laser = { x: 40, y: -15 };
      const targets = holeTargets(p.contours, { x: 200, y: 200 }, laser);
      const r = await onFirmware('tour', tourLines(targets, moveZ()), table);
      ranThrough(r);
      upFirst(r);
      for (const [i, [x, y]] of targets.entries()) {
        const k = r.events.findIndex((e) => e.what === 'stand' && Math.hypot(e.x - x, e.y - y) < XY && near(e.h, heightAt(moveZ(), [0, 0]), Z));
        expect(k, `target ${i}`).toBeGreaterThanOrEqual(0);
        const go = r.events[k + 1];
        if (go) expect(go.t - r.events[k]!.t).toBeGreaterThan(1.45);
      }
    });

    it('the outline goes round the job, over the sheet', async () => {
      const r = await onFirmware('frame', frameLines({ minX: -5, minY: 10, maxX: 150.5, maxY: 90 }, 15), { ...table, height: 20 });
      ranThrough(r);
      expect(drags(r, 14.9)).toEqual([]);
      const stands = r.events.filter((e) => e.what === 'stand' || e.what === 'pos').map((e): Pt => [e.x, e.y]);
      for (const c of [[195, 210], [350.5, 210], [350.5, 290], [195, 290]] as Pt[]) {
        expect(Math.min(...stands.map((s) => Math.hypot(s[0] - c[0], s[1] - c[1]))), `corner ${c}`).toBeLessThan(1);
      }
      standsAt(r, [195, 210], 15);
      expect(count(r, 'torch_on')).toBe(0);
    });
  });

  it('marks the drill points at marking height on a sloped sheet', async () => {
    const probe = jobProbe(sendableLines(plan(steel(3))))!;
    const points: Pt[] = [[20, 30], [150, 60], [300.5, 200]];
    const zero: Pt = [100, 100];
    const r = await onFirmware('dots', dotLines(points, probe, { height: 2.5, dwell: 0.4 }), { zero, slope: SLOPE });
    ranThrough(r);
    expect(drags(r)).toEqual([]);
    const all = burns(r);
    expect(all.length).toBe(points.length);
    all.forEach((b, i) => {
      const [x, y] = laserTarget(points[i]!, { x: zero[0], y: zero[1] }, { x: 0, y: 0 });
      expect(Math.hypot(b.on.x - x, b.on.y - y)).toBeLessThan(XY);
      expect(Math.hypot(b.off.x - b.on.x, b.off.y - b.on.y, b.off.h - b.on.h), 'the torch moved').toBeLessThan(0.01);
      expect(Math.abs(b.on.h - 2.5)).toBeLessThan(0.05);
      const arc = r.events.find((e) => e.what === 'arc_on' && e.t >= b.on.t)!;
      expect(near(b.off.t - arc.t, 0.4, 0.05), `burnt ${b.off.t - arc.t} s`).toBe(true);
    });
  });

  it('cuts the test hole for the laser offset where the torch stands', async () => {
    const cut = steel(3);
    const text = probeHoleProgram({ centre: [150, 120], dia: 10, cut, options: { ...DEFAULT_OPTIONS } });
    const r = await onFirmware('probe-hole', job(text), { zero: [100, 100], start: [250, 220], slope: SLOPE });
    ranThrough(r);
    expect(drags(r)).toEqual([]);
    cutsAsDrawn(r, readProgram(text), { zero: [100, 100], pierce: cut.pierceHeight, cut: cut.cutHeight });
  });

  it('notices lines that are wrong', async () => {
    const cut = steel(3);
    const text = plan(cut);
    const p = readProgram(text);
    const zero: Pt = [300, 200];
    const shape = { zero, pierce: cut.pierceHeight, cut: cut.cutHeight };
    const probe = probeZero({ x: 0, y: 0, z: SHEET + 60 }, 1.5)!.filter((l) => !l.includes('#5063'));
    const dots = dotLines([[20, 30], [150, 60]], jobProbe(sendableLines(text))!, { height: 2.5, dwell: 0.4 });
    const rest = restFrom(text, p, 2, [300, 200, SHEET]) as RestJob;
    const undo = undoLine({ axes: ['x'], before: { x: 100, y: 0, z: 0 } } as Parameters<typeof undoLine>[0]).replace(' G21', '');
    const [overrun, low, turned, noLift, inch] = await Promise.all([
      onFirmware('bad-overrun', probe, { height: 60 }),
      onFirmware('bad-low', dots.filter((l, i) => i < 3 || l !== 'G0 Z15'), {}),
      onFirmware('bad-turned', job(rotateProgram(text, 1).text), { zero }),
      onFirmware('bad-no-lift', job(rest.text).filter((l, i) => i > 8 || l !== 'G0 Z15'), { zero, start: [330, 240], height: 0.2 }),
      onFirmware('bad-inch', [undo, 'G90 G21 G54', 'G0 X10'], {}),
    ]);
    expect(() => standsAt(overrun, [0, 0], 5)).toThrow('height');
    expect(drags(low, 2.6)).not.toEqual([]);
    expect(() => cutsAsDrawn(turned, p, shape)).toThrow('contour');
    expect(drags(noLift)).not.toEqual([]);
    expect(() => ranThrough(inch)).toThrow();
  });

  describe('changed jobs', () => {
    it('a file in inches goes on after a stop, turned', async () => {
      const square = (x: number, y: number) => [
        `G0 X${x} Y${y}`, 'G0 Z0.2', 'G38.2 Z-0.8 F40', 'G53 G0 Z#5063', 'G10 L20 P1 Z-0.059', `G0 X${x} Y${y} Z0.15`,
        'M3 S1000', 'G4 P0.5', 'G1 Z0.06 F20', `G1 X${x + 1} F100`, `Y${y + 1}`, `X${x}`, `G3 X${x} Y${y} I0 J-0.5`, 'M5', 'G0 Z0.6',
      ];
      const text = ['G90 G20', 'G0 Z0.6', ...square(1, 1), ...square(3, 1), ...square(3, 3), 'M30'].join('\n');
      const p = readProgram(text);
      expect(p.problems).toEqual([]);
      const zero: Pt = [300, 200];
      const rest = restFrom(text, p, 1, [300, 200, SHEET]) as RestJob;
      const r = await onFirmware('resume-inch', job(rotateProgram(rest.text, 7).text), { zero, start: [330, 240], height: 1.5 });
      ranThrough(r);
      expect(drags(r)).toEqual([]);
      cutsAsDrawn(r, p, { deg: 7, zero, first: 1, pierce: 0.15 * 25.4, cut: 0.06 * 25.4 });
    });

    it('a file without probes gets them: every pierce at its height over the sheet', async () => {
      const added = addProbes(FILE_WITHOUT_PROBE, { from: 6, to: -PROBE_MAX, feed: 1000, offset: 1.5 }) as Probed;
      expect(added.count).toBe(12);
      const r = await onFirmware('add-probes', job(added.text), { zero: [50, 50], slope: SLOPE });
      ranThrough(r);
      expect(count(r, 'touch')).toBe(12);
      expect(drags(r)).toEqual([]);
      cutsAsDrawn(r, readProgram(FILE_WITHOUT_PROBE), { zero: [50, 50], pierce: 3.8, cut: 1.5 });
    });

    for (const deg of [-12.5, 3, 90]) {
      it(`a job turned by ${deg}° cuts the turned drawing`, async () => {
        const cut = steel(3);
        const text = plan(cut);
        const turned = rotateProgram(text, deg);
        expect(turned.problems).toEqual([]);
        const zero: Pt = [300, 200];
        const r = await onFirmware(`turned-${deg}`, job(turned.text), { zero, slope: SLOPE });
        ranThrough(r);
        expect(drags(r)).toEqual([]);
        cutsAsDrawn(r, readProgram(text), { deg, zero, pierce: cut.pierceHeight, cut: cut.cutHeight });
      });
    }

    /** Stopped in the middle of a cut: the tip is still at cut height, on another contour. */
    const stopped: Table = { zero: [300, 200], start: [330, 240], height: 1.5, slope: SLOPE };
    for (const [name, deg] of [['resume', 0], ['resume-turned', 7]] as const) {
      it(`goes on after a stop, from any contour (${name})`, async () => {
        const cut = steel(3);
        const text = plan(cut);
        const p = readProgram(text);
        expect(p.contours.length).toBe(5);
        for (let from = 1; from < p.contours.length; from++) {
          const rest = restFrom(text, p, from, [300, 200, SHEET + 300 * SLOPE[0] + 200 * SLOPE[1]]) as RestJob;
          expect(rest).toHaveProperty('text');
          const r = await onFirmware(`${name}-${from}`, job(rotateProgram(rest.text, deg).text), stopped);
          ranThrough(r);
          expect(drags(r)).toEqual([]);
          cutsAsDrawn(r, p, { deg, zero: [300, 200], first: from, pierce: cut.pierceHeight, cut: cut.cutHeight });
        }
      });
    }

    it('a sheet too thick to pierce: start holes and edge starts, turned and gone on with', async () => {
      const cut = steel(20);
      expect(cut.edgeStart).toBe(true);
      const text = plan(cut, { edgeHoles: 'drill', sheet: [[0, 0], [400, 0], [400, 200], [0, 200]] });
      const p = readProgram(text);
      expect(text).toContain('Startbohrung');
      await Promise.all(
        p.contours.map(async (_, from) => {
          const rest = from ? (restFrom(text, p, from, [300, 200, SHEET]) as RestJob).text : text;
          const r = await onFirmware(`thick-${from}`, job(rotateProgram(rest, -5).text), stopped);
          ranThrough(r);
          expect(drags(r)).toEqual([]);
          // Lit at cut height, over the hole or beside the sheet; the probe was beside it, so the slope counts.
          cutsAsDrawn(r, p, { deg: -5, zero: [300, 200], first: from, pierce: cut.cutHeight, tol: 0.35, cut: cut.cutHeight });
        }),
      );
    });

    it('goes to where it goes on round the free parts, high up, and cuts the rest', async () => {
      const cut = steel(3);
      const text = plan(cut);
      const p = readProgram(text);
      // The torch was driven aside after the stop: behind the plate that is cut already.
      const start: Pt = [520, 250];
      for (const deg of [0, 7]) {
        const full = readProgram(rotateProgram(text, deg).text);
        const at = p.contours.length - 1;
        const rest = rotateProgram((restFrom(text, p, at, [300, 200, SHEET]) as RestJob).text, deg).text;
        const from: Pt = [start[0] - 300, start[1] - 200];
        const way = approachLines({ program: readProgram(rest), full, resumedAt: at + 1, from, wco: [300, 200, SHEET], air: 10, torchRadius: 18, slatSpacing: 60 });
        const lines = job(rest);
        const r = await onFirmware(`approach-${deg}`, [lines[0]!, ...way, ...lines.slice(1)], { ...stopped, start });
        ranThrough(r);
        expect(drags(r)).toEqual([]);
        const sideways = r.events.filter((e, i) => i > 0 && Math.hypot(e.x - r.events[i - 1]!.x, e.y - r.events[i - 1]!.y) > XY);
        expect(sideways[0]!.h, 'sideways before it is up').toBeGreaterThan(60);
        cutsAsDrawn(r, p, { deg, zero: [300, 200], first: at, pierce: cut.pierceHeight, cut: cut.cutHeight });
      }
    });

    it('random sheets go on from any contour, from anywhere on the table', async () => {
      const zero: Pt = [160, 140];
      const seeds = Array.from({ length: Number(node.env.KERF_RANDOM ?? 24) }, (_, i) => i);
      const wrong: string[] = [];
      const one = async (seed: number) => {
        const j = randomJob(seed);
        const p = readProgram(j.text);
        const full = readProgram(rotateProgram(j.text, j.deg).text);
        const wco: [number, number, number] = [...zero, SHEET];
        const rest = rotateProgram((restFrom(j.text, p, j.index, wco) as RestJob).text, j.deg).text;
        const start: Pt = [TRAVEL.x[0] + 1 + j.at[0] * (TRAVEL.x[1] - TRAVEL.x[0] - 2), TRAVEL.y[0] + 1 + j.at[1] * (TRAVEL.y[1] - TRAVEL.y[0] - 2)];
        const { rapidClearance: air, torchRadius, slatSpacing } = j.options;
        const way = approachLines({ program: readProgram(rest), full, resumedAt: j.index + 1, from: [start[0] - zero[0], start[1] - zero[1]], wco, air, torchRadius, slatSpacing });
        const lines = job(rest);
        const r = await onFirmware(`random-${seed % 6}`, [lines[0]!, ...way, ...lines.slice(1)], { zero, start, height: 1.5, switchTravel: j.options.probeOffset });
        ranThrough(r);
        expect(drags(r, 4)).toEqual([]);
        cutsAsDrawn(r, p, { deg: j.deg, zero, first: j.index, pierce: j.cut.pierceHeight, cut: j.cut.cutHeight });
      };
      await Promise.all(
        [0, 1, 2, 3, 4, 5].map(async (t) => {
          for (const seed of seeds.filter((n) => n % 6 === t)) await one(seed).catch((e: unknown) => wrong.push(`seed ${seed}: ${String(e).slice(0, 200)}`));
        }),
      );
      expect(wrong).toEqual([]);
    }, 300_000);

    it('goes on in a file that got its probes', async () => {
      const { text } = addProbes(FILE_WITHOUT_PROBE, { from: 6, to: -PROBE_MAX, feed: 1000, offset: 1.5 }) as Probed;
      const p = readProgram(text);
      const rest = restFrom(text, p, 6, [300, 200, SHEET + 4]) as RestJob;
      const r = await onFirmware('resume-probed', job(rest.text), stopped);
      ranThrough(r);
      expect(drags(r)).toEqual([]);
      cutsAsDrawn(r, p, { zero: [300, 200], first: 6, pierce: 3.8, cut: 1.5 });
    });
  });
});
