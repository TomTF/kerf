import { sourceOf } from './profile/sources';
import { beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_OPTIONS } from './cam/plate.svelte';
import { loadCamSync } from './cam/wasm';
import { readProgram } from './job/program';
import {
  CLEAR_CHECKED,
  CLEAR_UNCHECKED,
  centreClear,
  clearance,
  expectedTorch,
  holeArea,
  holeDiameter,
  measureHole,
  sheetPolygon,
  spotProblem,
  thicknessDiffers,
  torchAt,
  type SpotFacts,
} from './probe-hole';
import { probeHoleProgram } from './probe-hole-gcode';

beforeAll(async () => {
  const fs = 'node:fs';
  const { readFileSync } = (await import(/* @vite-ignore */ fs)) as { readFileSync: (u: URL) => Uint8Array<ArrayBuffer> };
  loadCamSync(readFileSync(new URL('./wasm/pkg/kerf_wasm_bg.wasm', import.meta.url)));
});

const laser = { x: 42, y: -18.5 };
const facts = (o: Partial<SpotFacts> = {}): SpotFacts => ({
  target: [600, 600],
  zero: [100, 100],
  laser,
  sheet: sheetPolygon({ w: 1000, h: 800 }),
  parts: [],
  locked: [],
  clear: CLEAR_UNCHECKED,
  dia: 10,
  leadIn: 0,
  ...o,
});

describe('hole size and clearance', () => {
  it('is 10 mm up to 4 mm sheet and twice the thickness from 5 mm', () => {
    expect([1, 3, 4].map(holeDiameter)).toEqual([10, 10, 10]);
    expect([5, 8, 10].map(holeDiameter)).toEqual([10, 16, 20]);
  });

  it('asks 100 mm while the offset was never checked, 15 mm after', () => {
    expect(clearance(false)).toBe(CLEAR_UNCHECKED);
    expect(clearance(true)).toBe(CLEAR_CHECKED);
  });
});

describe('torch target', () => {
  it('lies the offset behind the crosshair, and the crosshair goes to it from there', () => {
    const target = torchAt([642, 581.5], laser);
    expect(target).toEqual([600, 600]);
    expect(expectedTorch(target, laser)).toEqual([558, 618.5]);
  });
});

describe('spotProblem', () => {
  it('accepts a free spot', () => {
    expect(spotProblem(facts())).toBeNull();
  });

  it('refuses a target outside the travel, also when only the crosshair move would leave it', () => {
    expect(spotProblem(facts({ target: [1510, 600] }))).toBe('travel');
    expect(spotProblem(facts({ target: [30, 600] }))).toBe('travel');
  });

  it('refuses a target beside the sheet and one nearer the edge than the clearance', () => {
    expect(spotProblem(facts({ target: [800, 600], laser: { x: 0, y: 0 }, sheet: sheetPolygon({ w: 600, h: 800 }) }))).toBe('offSheet');
    expect(spotProblem(facts({ target: [190, 600] }))).toBe('edge');
    expect(spotProblem(facts({ target: [190, 600], clear: CLEAR_CHECKED }))).toBeNull();
  });

  it('refuses a target near planned parts and locked areas, with the clearance of the case', () => {
    const box = { minX: 380, minY: 450, maxX: 470, maxY: 520 };
    expect(spotProblem(facts({ parts: [box] }))).toBe('part');
    expect(spotProblem(facts({ locked: [box] }))).toBe('locked');
    expect(spotProblem(facts({ parts: [box], clear: CLEAR_CHECKED }))).toBeNull();
  });

  it('counts the hole radius and the lead-in: a 20 mm sheet (hole 40 mm) needs more than 15 mm to a part', () => {
    const box = { minX: 380, minY: 450, maxX: 470, maxY: 520 };
    // The target (500, 500) lies 30 mm from the box: enough for 15 + 5, not for 15 + 20 or 15 + 5 + 12.
    expect(spotProblem(facts({ parts: [box], clear: CLEAR_CHECKED }))).toBeNull();
    expect(spotProblem(facts({ parts: [box], clear: CLEAR_CHECKED, dia: 40 }))).toBe('part');
    expect(spotProblem(facts({ parts: [box], clear: CLEAR_CHECKED, leadIn: 12 }))).toBe('part');
    expect(spotProblem(facts({ locked: [box], clear: CLEAR_CHECKED, dia: 40 }))).toBe('locked');
    expect(spotProblem(facts({ target: [190, 600], clear: CLEAR_CHECKED, dia: 190 }))).toBe('edge');
    expect(centreClear(facts({ clear: CLEAR_CHECKED, dia: 40, leadIn: 3 }))).toBe(38);
  });

  it('follows a free sheet shape', () => {
    const tri = sheetPolygon({ w: 500, h: 500, outline: [[0, 0], [500, 0], [0, 500]] });
    expect(spotProblem(facts({ target: [400, 400], sheet: tri, clear: 15 }))).toBe('offSheet');
    expect(spotProblem(facts({ target: [200, 200], sheet: tri, clear: 15 }))).toBeNull();
  });
});

describe('measureHole', () => {
  it('says the offset is right under 0.2 mm', () => {
    const r = measureHole([600, 600], [558.1, 618.4], { x: 42, y: -18.5 });
    expect(r.verdict).toBe('same');
  });

  it('gives the new offset from where the torch stands on the hole', () => {
    // The hole lay 0.8 mm further right and 0.3 mm further back than the old offset says.
    const r = measureHole([600, 600], [558.8, 618.8], { x: 42, y: -18.5 });
    expect(r.next).toEqual({ x: 41.2, y: -18.8 });
    expect([r.dx, r.dy]).toEqual([-0.8, -0.3]);
    expect(r.verdict).toBe('change');
  });

  it('asks again over 5 mm', () => {
    expect(measureHole([600, 600], [540, 600], { x: 42, y: -18.5 }).verdict).toBe('far');
  });
});

describe('holeArea', () => {
  it('is the hole with the safety distance', () => {
    expect(holeArea([100, 50], 10, 5)).toEqual({ minX: 90, minY: 40, maxX: 110, maxY: 60 });
  });
});

describe('probeHoleProgram', () => {
  it('cuts one hole centred on the spot, with a pierce and no other part', () => {
    const cut = sourceOf('powermax45-sync')!.rows.find((c) => c.material === 'Baustahl' && c.thickness === 3)!;
    const text = probeHoleProgram({ centre: [250, 300], dia: holeDiameter(3), cut, options: { ...DEFAULT_OPTIONS } });
    const p = readProgram(text);
    expect(p.contours).toHaveLength(1);
    const b = p.contours[0]!.bbox;
    // The box holds the lead-in too; the hole's middle is within it, near the spot.
    expect((b.minX + b.maxX) / 2).toBeGreaterThan(240);
    expect((b.minX + b.maxX) / 2).toBeLessThan(260);
    expect((b.minY + b.maxY) / 2).toBeGreaterThan(290);
    expect((b.minY + b.maxY) / 2).toBeLessThan(310);
    expect(text).toMatch(/M3/);
    expect(text).toMatch(/M5/);
  });
});

describe('thicknessDiffers', () => {
  it('flags a clearly other sheet only', () => {
    expect(thicknessDiffers(null, 3)).toBe(false);
    expect(thicknessDiffers(3, 3)).toBe(false);
    expect(thicknessDiffers(3, 4)).toBe(true);
    expect(thicknessDiffers(3, 5)).toBe(true);
    expect(thicknessDiffers(10, 11)).toBe(false);
  });
});
