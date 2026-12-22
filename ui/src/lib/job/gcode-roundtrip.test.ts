/**
 * Ties the Rust G-code to the UI: plans a sheet with the wasm module, reads the program back with
 * the job reader (`program.ts`, the one the preview, simulation and checks use) and compares it
 * with the planned toolpaths: same contours, same pierce points, every end point within 0.01 mm,
 * arcs in the planned direction and the same cut length.
 */
import { sourceOf } from '../profile/sources';
import { beforeAll, describe, expect, it } from 'vitest';
import { cam, loadCamSync } from '../cam/wasm';
import type { Placement, Toolpath, Vertex } from '../cam/types';
import { readProgram, type Move } from './program';

beforeAll(async () => {
  // Tests run in Node; the UI's tsconfig has no Node types, so the module name stays a value.
  const fs = 'node:fs';
  const { readFileSync } = (await import(/* @vite-ignore */ fs)) as { readFileSync: (u: URL) => Uint8Array<ArrayBuffer> };
  loadCamSync(readFileSync(new URL('../wasm/pkg/kerf_wasm_bg.wasm', import.meta.url)));
});

const steel = (t: number) => sourceOf('powermax45-sync')!.rows.find((c) => c.material === 'Baustahl' && c.thickness === t && c.torch === 'Maschinenbrenner')!;

/** Length of the segment from `a` to `b` (line, or arc by `a.b`). */
function segLength(a: Vertex, b: Vertex): number {
  const chord = Math.hypot(b.x - a.x, b.y - a.y);
  if (a.b === 0 || chord === 0) return chord;
  const sweep = 4 * Math.atan(Math.abs(a.b));
  return (chord / (2 * Math.sin(sweep / 2))) * sweep;
}

/** The planned path as (from-vertex, to-point) pairs: lead-in, contour, lead-out. */
function planned(tp: Toolpath): { a: Vertex; to: [number, number] }[] {
  const out: { a: Vertex; to: [number, number] }[] = [];
  const start = tp.path.verts[0]!;
  tp.leadIn.forEach((a, i) => {
    const b = tp.leadIn[i + 1] ?? start;
    out.push({ a, to: [b.x, b.y] });
  });
  const n = tp.path.verts.length;
  tp.path.verts.forEach((a, i) => {
    const b = tp.path.verts[(i + 1) % n]!;
    out.push({ a, to: [b.x, b.y] });
  });
  for (let i = 0; i + 1 < tp.leadOut.length; i++) {
    const b = tp.leadOut[i + 1]!;
    out.push({ a: tp.leadOut[i]!, to: [b.x, b.y] });
  }
  return out;
}

function sheet(): Placement[] {
  const t = (template: Parameters<typeof cam.shape>[0], x: number, y: number, rot: number, name: string): Placement => ({ shape: cam.shape(template), x, y, rot, name });
  return [
    t({ kind: 'holePlate', w: 200, h: 120, r: 10, holeD: 14, inset: 20, nx: 2, ny: 2 }, 10, 10, 0, 'Fußplatte'),
    t({ kind: 'holePlate', w: 100, h: 60, r: 0, holeD: 6, inset: 12, nx: 3, ny: 2 }, 230, 10, 0, 'Lochblech'),
    t({ kind: 'flange', d: 220, dIn: 80, n: 8, pcd: 170, holeD: 14 }, 350, 10, 0, 'Flansch'),
    t({ kind: 'gusset', a: 150, b: 150, c: 15 }, 10, 160, 30, 'Knotenblech'),
    t({ kind: 'ring', d: 120, dIn: 60 }, 200, 160, 0, 'Ring'),
    t({ kind: 'slot', l: 90, w: 30 }, 350, 260, 17.5, 'Langloch'),
    t(
      {
        kind: 'custom',
        shape: {
          outer: {
            verts: [
              { x: 0, y: 0, b: 0 },
              { x: 100, y: 0, b: 0.3 },
              { x: 100, y: 60, b: -0.25 },
              { x: 0, y: 60, b: 0 },
            ],
          },
          holes: [],
        },
      },
      600,
      260,
      90,
      'Bogen',
    ),
  ];
}

describe('G-code from kerf-cam read back by the job reader', () => {
  for (const t of [3, 10]) {
    it(`matches the planned toolpaths (${t} mm)`, () => {
      const job = cam.plan({ name: 'Rundlauf', parts: sheet(), cut: steel(t) });
      // In 10 mm sheet the 6 mm holes only get the advice to drill.
      expect(job.warnings.filter((w) => !w.includes('Blechdicke'))).toEqual([]);
      const p = readProgram(job.gcode);
      expect(p.problems).toEqual([]);
      expect(p.torchOnAtEnd).toBe(false);
      expect(p.thcOnAtTorchOff).toEqual([]);
      expect(p.contours).toHaveLength(job.toolpaths.length);

      job.toolpaths.forEach((tp, i) => {
        const c = p.contours[i]!;
        expect(Math.hypot(c.pierce[0] - tp.pierce[0], c.pierce[1] - tp.pierce[1])).toBeLessThan(0.01);
        // XY moves with the torch on (the plunge to cut height moves Z only).
        const xy = p.moves.filter((m: Move) => m.contour === i && m.kind === 'cut' && Math.hypot(m.to[0] - m.from[0], m.to[1] - m.from[1]) > 1e-9);
        const want = planned(tp);
        expect(xy).toHaveLength(want.length);
        xy.forEach((m, k) => {
          const w = want[k]!;
          expect(Math.hypot(m.to[0] - w.to[0], m.to[1] - w.to[1]), `contour ${i}, move ${k}`).toBeLessThan(0.01);
          // An arc in the program turns the way the planned bulge does.
          if (m.arc) expect(m.arc.ccw, `contour ${i}, move ${k}`).toBe(w.a.b > 0);
        });
        const length = want.reduce((s, w) => s + segLength(w.a, { x: w.to[0], y: w.to[1], b: 0 }), 0);
        expect(Math.abs(c.length - length), `contour ${i}`).toBeLessThan(0.05);
        // THC only on contours planned with it.
        expect(xy.some((m) => m.thc)).toBe(tp.thc);
      });
    });

    it(`states the time the job reader finds (${t} mm)`, () => {
      // Schneiden and Maschine show the reader's time; the header must not tell another one.
      const job = cam.plan({ name: 'Rundlauf', parts: sheet(), cut: steel(t) });
      const m = /Zeit ca\. (\d+):(\d\d)\)/.exec(job.gcode)!;
      const header = Number(m[1]) * 60 + Number(m[2]);
      const read = readProgram(job.gcode).duration;
      expect(Math.abs(header - read) / read, `${header} s against ${read.toFixed(1)} s`).toBeLessThan(0.03);
    });
  }

  it('states the time the job reader finds when Z rapids dominate', () => {
    // Many small holes close together: per pierce the torch travels ~30 mm in Z at 2500 mm/min
    // but only ~12 mm in XY at 8000, so a wrong Z rate would show here first.
    const plate = cam.shape({ kind: 'holePlate', w: 130, h: 130, r: 0, holeD: 5, inset: 9, nx: 10, ny: 10 });
    const job = cam.plan({ name: 'Lochraster', parts: [{ shape: plate, x: 10, y: 10, rot: 0, name: 'Raster' }], cut: steel(3) });
    const prog = readProgram(job.gcode);
    const rapidTime = (z: boolean) =>
      prog.moves.filter((mv) => mv.kind === 'rapid' && (mv.to[2] !== mv.from[2]) === z).reduce((s, mv) => s + mv.t1 - mv.t0, 0);
    expect(rapidTime(true)).toBeGreaterThan(3 * rapidTime(false));
    const m = /Zeit ca\. (\d+):(\d\d)\)/.exec(job.gcode)!;
    const header = Number(m[1]) * 60 + Number(m[2]);
    expect(Math.abs(header - prog.duration) / prog.duration, `${header} s against ${prog.duration.toFixed(1)} s`).toBeLessThan(0.03);
  });
});
