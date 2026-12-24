// The first way of a job that goes on after a stop: round the parts cut before, up at the top.
import { beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_OPTIONS } from '../cam/plate.svelte';
import type { CutParams, Placement } from '../cam/types';
import { cam, loadCamSync } from '../cam/wasm';
import { TRAVEL } from '../machine-limits';
import { sourceOf } from '../profile/sources';
import { approachLines, cutLine, firstPlace, freeContours, shownWay } from './approach';
import { checkProgram } from './checks';
import { readProgram, type Program, type Vec3 } from './program';
import { randomJob } from './random-job';
import { restFrom, rotateProgram, type RestJob } from './transform';

type Pt = [number, number];
const WCO: Vec3 = [200, 100, -80];
const steel = sourceOf('powermax45-sync')!.rows.find((c) => c.material === 'Baustahl' && c.thickness === 3 && c.torch === 'Maschinenbrenner') as CutParams;

beforeAll(async () => {
  const load = async <T>(name: string) => (await import(/* @vite-ignore */ name)) as T;
  const { readFileSync } = await load<{ readFileSync(p: string): Uint8Array<ArrayBuffer> }>('node:fs');
  loadCamSync(readFileSync('ui/src/lib/wasm/pkg/kerf_wasm_bg.wasm'));
});

/** Four plates in a row, 60 mm apart, each with a hole. */
function row(): Placement[] {
  return [0, 1, 2, 3].map((i) => ({ shape: cam.shape({ kind: 'holePlate', w: 100, h: 200, r: 0, holeD: 20, inset: 40, nx: 1, ny: 1 }), x: 10 + i * 160, y: 60, rot: 0, name: `P${i}` }));
}

function inside([x, y]: Pt, poly: Pt[]): boolean {
  let inn = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]!;
    const [xj, yj] = poly[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inn = !inn;
  }
  return inn;
}

const goes = (lines: string[]): Pt[] =>
  lines.flatMap((l) => {
    const w = /^G0 X(-?[\d.]+) Y(-?[\d.]+)$/.exec(l);
    return w ? [[Number(w[1]), Number(w[2])] as Pt] : [];
  });

function overFree(from: Pt, way: Pt[], full: Program, count: number): boolean {
  const free = freeContours(full, count, 60).map((c) => cutLine(full, c));
  let at = from;
  for (const to of way) {
    for (let k = 0; k <= 400; k++) {
      const p: Pt = [at[0] + ((to[0] - at[0]) * k) / 400, at[1] + ((to[1] - at[1]) * k) / 400];
      if (free.some((f) => inside(p, f))) return true;
    }
    at = to;
  }
  return false;
}

describe('the first way of a rest job', () => {
  for (const deg of [0, 8]) {
    it(`goes round the free parts, from anywhere on the table (${deg}°)`, () => {
      const text = cam.plan({ name: 'T', parts: row(), cut: steel, options: DEFAULT_OPTIONS }).gcode;
      const plain = readProgram(text);
      const full = readProgram(rotateProgram(text, deg).text);
      let straightOver = 0;
      for (let index = 1; index < plain.contours.length; index++) {
        const rest = restFrom(text, plain, index, WCO) as RestJob;
        const program = readProgram(rotateProgram(rest.text, deg).text, { wco: WCO });
        const to = firstPlace(program)!;
        for (const from of [[-200, -100], [800, 160], [300, 600], [-150, 160]] as Pt[]) {
          const lines = approachLines({ program, full, resumedAt: index + 1, from, wco: WCO, air: 10, torchRadius: 18, slatSpacing: 60 });
          expect(lines.slice(0, 2)).toEqual(['M5', 'G53 G0 Z-1']);
          const way = goes(lines);
          expect(way).toHaveLength(lines.length - 2);
          expect(Math.hypot(way.at(-1)![0] - to[0], way.at(-1)![1] - to[1])).toBeLessThan(0.002);
          if (overFree(from, [to], full, index)) straightOver++;
          expect(overFree(from, way, full, index), `contour ${index + 1} from ${from}`).toBe(false);
          for (const [x, y] of way) expect(x + WCO[0] >= 0 && y + WCO[1] >= 0).toBe(true);
        }
      }
      // The way matters: straight, some of them pass over a free part.
      expect(straightOver).toBeGreaterThan(3);
    });
  }

  it('random sheets: never over a free part when there is a way round', () => {
    const over: string[] = [];
    let straightOver = 0;
    for (let seed = 0; seed < 60; seed++) {
      const j = randomJob(seed);
      const { torchRadius, slatSpacing } = j.options;
      const full = readProgram(rotateProgram(j.text, j.deg).text);
      const wco: Vec3 = [160, 140, -80];
      const rest = restFrom(j.text, readProgram(j.text), j.index, wco) as RestJob;
      const program = readProgram(rotateProgram(rest.text, j.deg).text, { wco });
      const from: Pt = [TRAVEL.x[0] + j.at[0] * (TRAVEL.x[1] - TRAVEL.x[0]) - wco[0], TRAVEL.y[0] + j.at[1] * (TRAVEL.y[1] - TRAVEL.y[0]) - wco[1]];
      // The torch may stand over a free part itself: then the first bit is over it, whatever the way.
      const free = freeContours(full, j.index, slatSpacing).map((c) => cutLine(full, c));
      if (free.some((f) => inside(from, f))) continue;
      const facts = { program, full, resumedAt: j.index + 1, from, wco, torchRadius, slatSpacing };
      if (overFree(from, goes(approachLines({ ...facts, air: 0 })), full, j.index)) straightOver++;
      if (overFree(from, goes(approachLines({ ...facts, air: 10 })), full, j.index)) over.push(`seed ${seed}, contour ${j.index + 1}`);
    }
    expect(straightOver).toBeGreaterThan(8);
    expect(over).toEqual([]);
  }, 30_000);

  it('is the way its preview shows; with the place of the torch unknown none', () => {
    const text = cam.plan({ name: 'T', parts: row(), cut: steel, options: DEFAULT_OPTIONS }).gcode;
    const full = readProgram(text);
    const rest = (restFrom(text, full, 4, WCO) as RestJob).text;
    const program = readProgram(rest, { wco: WCO });
    const facts = { program, full, resumedAt: 5, wco: WCO, air: 10, torchRadius: 18, slatSpacing: 60 };
    const at: Vec3 = [-150, 160, 20];
    const shown = readProgram(rest, { wco: WCO, way: shownWay(program, facts, at)! });
    const way = shown.moves.filter((mv) => !mv.line);
    expect(way[0]!.from).toEqual(at);
    const sent = goes(approachLines({ ...facts, from: [-150, 160] }));
    expect(sent.length).toBeGreaterThan(1);
    expect(way.slice(1).map((mv) => [mv.to[0], mv.to[1]])).toEqual(sent);
    expect(way.every((mv) => mv.kind === 'rapid' && mv.contour < 0)).toBe(true);
    // The contours are the same, later by the way.
    const later = shown.contours[0]!.t0 - program.contours[0]!.t0;
    expect(shown.contours.map((c) => c.firstLine)).toEqual(program.contours.map((c) => c.firstLine));
    for (const [k, c] of shown.contours.entries()) expect(c.t0 - program.contours[k]!.t0).toBeCloseTo(later, 6);

    const unknown = readProgram(rest, { wco: WCO, way: shownWay(program, null, null)! });
    const to = firstPlace(program)!;
    expect(unknown.moves.every((mv) => mv.line > 0)).toBe(true);
    expect(unknown.moves[0]!.from.slice(0, 2)).toEqual(to);
  });

  it('is straight, still at the top, with the detours switched off', () => {
    const text = cam.plan({ name: 'T', parts: row(), cut: steel, options: DEFAULT_OPTIONS }).gcode;
    const full = readProgram(text);
    const program = readProgram((restFrom(text, full, 4, WCO) as RestJob).text);
    const lines = approachLines({ program, full, resumedAt: 5, from: [900, 160], wco: WCO, air: 0, torchRadius: 18, slatSpacing: 60 });
    expect(lines).toHaveLength(3);
  });

  it('a slug wider than the slats is free too, a narrow one is not', () => {
    const parts: Placement[] = [{ shape: cam.shape({ kind: 'ring', d: 200, dIn: 100 }), x: 10, y: 10, rot: 0, name: 'R' }];
    const p = readProgram(cam.plan({ name: 'T', parts, cut: steel, options: DEFAULT_OPTIONS }).gcode);
    expect(freeContours(p, 1, 60).map((c) => c.index)).toEqual([0]);
    expect(freeContours(p, 1, 120)).toEqual([]);
    expect(freeContours(p, 2, 120).map((c) => c.index)).toEqual([1]);
  });
});

describe('checks of a rest job', () => {
  it('see the parts cut before the stop and count the contours of the whole job', () => {
    const square = (x: number, y: number) => [`G0 X${x} Y${y}`, 'G38.2 Z-5 F500', 'M3', 'G1 Z1.5 F500', 'M62 P0', `G1 X${x + 50} F2000`, `Y${y + 50}`, `X${x}`, `Y${y}`, 'M63 P0', 'M5', 'G0 Z15'];
    // The third square is cut last, straight over the first one from the second.
    const text = ['G90 G21', 'G0 Z15', ...square(100, 0), ...square(200, 0), ...square(0, 0), 'M30'].join('\n');
    const full = readProgram(text);
    expect(checkProgram(full, null).findings.map((f) => f.text).join()).toContain('Kontur 1');
    const rest = readProgram((restFrom(text, full, 1, null) as RestJob).text);
    const found = checkProgram(rest, null, { program: full, count: 1 }).findings;
    expect(found).toHaveLength(1);
    expect(found[0]!.text).toContain('Kontur 1,');
    expect(rest.contours[found[0]!.contour!]!.pierce.slice(0, 2)).toEqual([0, 0]);
    // The first place of the rest is reached by Kerf's own way.
    const last = readProgram((restFrom(text, full, 2, null) as RestJob).text);
    expect(checkProgram(last, null, { program: full, count: 2 }).findings).toEqual([]);
  });
});
