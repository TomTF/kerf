import { sourceOf } from '../profile/sources';
import { beforeAll, describe, expect, it } from 'vitest';
import { checkProgram } from '../job/checks';
import { readProgram } from '../job/program';
import { emptySketch } from '../sketch/model';
import { cutSegments } from '../sketch/pattern';
import { buildDemo } from '../sketch/samples';
import { cam, CamError, loadCamSync } from './wasm';

beforeAll(async () => {
  // Tests run in Node; the UI's tsconfig has no Node types, so the module name stays a value.
  const fs = 'node:fs';
  const { readFileSync } = (await import(/* @vite-ignore */ fs)) as { readFileSync: (u: URL) => Uint8Array<ArrayBuffer> };
  loadCamSync(readFileSync(new URL('../wasm/pkg/kerf_wasm_bg.wasm', import.meta.url)));
});

const steel3 = () => sourceOf('powermax45-sync')!.rows.find((c) => c.material === 'Baustahl' && c.thickness === 3)!;

describe('kerf-cam in the web view', () => {
  it('builds templates and reports bad dimensions in German', () => {
    const s = cam.shape({ kind: 'flange', d: 200, dIn: 60, n: 6, pcd: 150, holeD: 14 });
    expect(s.holes).toHaveLength(7);
    expect(() => cam.shape({ kind: 'rect', w: 10, h: 10, r: 8 })).toThrow(CamError);
  });

  it('writes G-code that passes Kerf’s own checks', () => {
    const parts = [
      { shape: cam.shape({ kind: 'holePlate', w: 120, h: 80, r: 5, holeD: 10, inset: 15, nx: 2, ny: 2 }), x: 20, y: 20, rot: 0, name: 'Platte' },
      { shape: cam.shape({ kind: 'ring', d: 90, dIn: 40 }), x: 160, y: 20, rot: 0, name: 'Ring' },
    ];
    const job = cam.plan({ name: 'Test', parts, cut: steel3() });
    expect(job.warnings).toEqual([]);
    expect(job.toolpaths).toHaveLength(7);
    // Work zero at the sheet corner, sheet on the table at X 100 / Y 100, Z zero 80 mm down.
    const wco: [number, number, number] = [100, 100, -80];
    const p = readProgram(job.gcode, { wco });
    const r = checkProgram(p, wco);
    expect(r.findings.filter((f) => f.level === 'error')).toEqual([]);
    expect(r.findings).toEqual([]);
    expect(r.summary.filter((s) => !s.ok)).toEqual([]);
    expect(p.contours).toHaveLength(7);
  });

  it('travels between parts without crossing cut ones', () => {
    const t = (template: Parameters<typeof cam.shape>[0], x: number, y: number) => ({ shape: cam.shape(template), x, y, rot: 0, name: '' });
    const plate = { kind: 'holePlate', w: 200, h: 120, r: 10, holeD: 14, inset: 20, nx: 2, ny: 2 } as const;
    const gusset = { kind: 'gusset', a: 150, b: 150, c: 15 } as const;
    const ring = { kind: 'ring', d: 120, dIn: 60 } as const;
    const parts = [
      t(plate, 10, 10),
      t(plate, 220, 10),
      t({ kind: 'flange', d: 220, dIn: 80, n: 8, pcd: 170, holeD: 14 }, 430, 10),
      t(gusset, 660, 10),
      t(gusset, 820, 10),
      t(gusset, 10, 140),
      t(ring, 170, 140),
      t(ring, 300, 140),
    ];
    const job = cam.plan({ name: 'Demo', parts, cut: steel3() });
    const wco: [number, number, number] = [0, 0, -80];
    const r = checkProgram(readProgram(job.gcode, { wco }), wco);
    expect(r.findings.map((f) => f.text)).toEqual([]);
  });

  it('cuts a DXF drawing', () => {
    // Bracket 120 × 60 with rounded right end (LWPOLYLINE with bulges), a 20 mm bore and a slot.
    const g = (pairs: [number, string | number][]) => pairs.map(([c, v]) => `${c}\n${v}`).join('\n');
    const text = [
      g([[0, 'SECTION'], [2, 'HEADER'], [9, '$INSUNITS'], [70, 4], [0, 'ENDSEC'], [0, 'SECTION'], [2, 'ENTITIES']]),
      g([[0, 'LWPOLYLINE'], [8, 'Kontur'], [90, 4], [70, 1], [10, 0], [20, 0], [10, 90], [20, 0], [42, 1], [10, 90], [20, 60], [10, 0], [20, 60]]),
      g([[0, 'CIRCLE'], [8, 'Kontur'], [10, 90], [20, 30], [40, 10]]),
      g([[0, 'LINE'], [10, 20], [20, 25], [11, 50], [21, 25]]),
      g([[0, 'ARC'], [10, 50], [20, 30], [40, 5], [50, 270], [51, 90]]),
      g([[0, 'LINE'], [10, 50], [20, 35], [11, 20], [21, 35]]),
      g([[0, 'ARC'], [10, 20], [20, 30], [40, 5], [50, 90], [51, 270]]),
      g([[0, 'TEXT'], [8, '0'], [1, 'Kerf'], [0, 'ENDSEC'], [0, 'EOF']]),
    ].join('\n');
    const r = cam.dxf(text);
    expect(r.unit).toBe('mm');
    expect(r.parts).toHaveLength(1);
    expect(r.parts[0]!.shape.holes).toHaveLength(2);
    expect(r.warnings).toEqual(['Nicht geschnitten: 1 × Text']);
    const job = cam.plan({ name: 'DXF', parts: [{ shape: r.parts[0]!.shape, x: 20, y: 20, rot: 0, name: 'Halter' }], cut: steel3() });
    const wco: [number, number, number] = [100, 100, -80];
    const c = checkProgram(readProgram(job.gcode, { wco }), wco);
    expect(c.findings.map((f) => f.text)).toEqual([]);
    expect(() => cam.dxf('kein dxf')).toThrow(CamError);
  });

  it('nests and leaves what does not fit', () => {
    const plate = cam.shape({ kind: 'rect', w: 100, h: 60, r: 0 });
    const r = cam.nest(
      Array.from({ length: 7 }, (_, i) => [plate, `P${i}`] as [typeof plate, string]),
      { w: 300, h: 200, margin: 10, gap: 10 },
      false,
    );
    expect(r.placements).toHaveLength(4);
    expect(r.left).toHaveLength(3);
  });

  it('nests inside a free sheet shape', () => {
    const square = cam.shape({ kind: 'rect', w: 100, h: 100, r: 0 });
    // A right triangle: under its slanted edge rows of 4, 3, 2 and 1 squares.
    const r = cam.nest(
      Array.from({ length: 12 }, (_, i) => [square, `S${i}`] as [typeof square, string]),
      { w: 600, h: 600, margin: 10, gap: 10, outline: [[0, 0], [600, 0], [0, 600]] },
      false,
    );
    expect(r.placements).toHaveLength(10);
    expect(r.placements.every((p) => p.x + p.y + 200 <= 600 - 10 * Math.SQRT2 + 1e-6)).toBe(true);
  });
});

describe('sketch patterns in the CAM core', () => {
  /** A sample sketch as cut: its part, and the job with each hole as a toolpath. */
  function cut(name: Parameters<typeof buildDemo>[0], skip?: number[]) {
    const s = emptySketch();
    buildDemo(name, s);
    if (skip) s.pats[0]!.skip = skip;
    const r = cam.sketch(cutSegments(s));
    expect(r.parts).toHaveLength(1);
    const job = cam.plan({ name, parts: [{ shape: r.parts[0]!.shape, x: 20, y: 20, rot: 0, name }], cut: steel3() });
    return { holes: r.parts[0]!.shape.holes, job };
  }

  it('cuts every copy as a hole of its own with a lead-in, inside the part', () => {
    const { holes, job } = cut('row');
    expect(holes).toHaveLength(7);
    const inner = job.toolpaths.filter((t) => t.kind !== 'outer');
    expect(inner).toHaveLength(7);
    expect(inner.every((t) => t.leadIn.length > 0)).toBe(true);
    expect(job.toolpaths.filter((t) => t.kind === 'outer')).toHaveLength(1);
    const wco: [number, number, number] = [0, 0, -80];
    expect(checkProgram(readProgram(job.gcode, { wco }), wco).findings).toEqual([]);
  });

  it('leaves out skipped copies: the bolt circle has its bore and 7 of 8 holes', () => {
    expect(cut('flange').holes).toHaveLength(1 + 7);
    expect(cut('row', [2, 4]).holes).toHaveLength(5);
  });
});
