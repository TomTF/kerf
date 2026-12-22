import { sourceOf } from './profile/sources';
import { beforeAll, describe, expect, it } from 'vitest';
import { dotAt, dotLines, jobAmps, jobProbe, laserTarget, tourStep, turned } from './drill-marks';
import type { CamOptions } from './cam/types';
import { cam, loadCamSync } from './cam/wasm';
import { startHoles } from './job/start-holes';

beforeAll(async () => {
  // Tests run in Node; the UI's tsconfig has no Node types, so the module name stays a value.
  const fs = 'node:fs';
  const { readFileSync } = (await import(/* @vite-ignore */ fs)) as { readFileSync: (u: URL) => Uint8Array<ArrayBuffer> };
  loadCamSync(readFileSync(new URL('./wasm/pkg/kerf_wasm_bg.wasm', import.meta.url)));
});

const OPTIONS: CamOptions = { leadIn: 4, leadOut: 2, holeFactor: 2.5, holeFeedPct: 60, overburn: 1.5, probeOffset: 1.5, safeZ: 15, probeStart: 6, plungeFeed: 500, probeFeed: 1000, rapidClearance: 10, torchRadius: 18, slatSpacing: 60 };

/** A ring on 20 mm mild steel: edge start for the outline, a start hole for the hole. */
function thickJob(): string[] {
  const cut = sourceOf('powermax45-sync')!.rows.find((c) => c.torch === 'Maschinenbrenner' && c.cartridge === 'Standard' && c.material === 'Baustahl' && c.thickness === 20)!;
  const sheet: [number, number][] = [[0, 0], [1500, 0], [1500, 1000], [0, 1000]];
  const parts = [{ shape: cam.shape({ kind: 'ring', d: 120, dIn: 60 }), x: 40, y: 40, rot: 0, name: 'Ring' }];
  return cam.plan({ name: 'Ring', parts, cut, options: { ...OPTIONS, sheet, edgeHoles: 'drill' } }).gcode.split('\n');
}

/** The Powermax's marking values, as the template has them. */
const MARK = { height: 3.5, dwell: 0.3 };

describe('Bohrpunkte markieren', () => {
  it('reads the probe of a thick job and dots its start holes probing the same way', () => {
    const lines = thickJob();
    const holes = startHoles(lines);
    expect(holes.length).toBe(1);
    const probe = jobProbe(lines)!;
    expect(probe).toEqual({ from: 6, to: expect.any(Number), feed: 1000, setZ: -1.5 });
    expect(probe.to).toBeLessThan(-10);
    const g = dotLines(holes, probe, MARK);
    const [x, y] = holes[0]!;
    // Per dot: there, probe, Z0 on the sheet, marking height, on, stand, off, up. THC never on.
    expect(g.slice(2)).toEqual([
      `G0 X${x} Y${y}`,
      'G0 Z6',
      `G38.2 Z${probe.to} F1000`,
      'G53 G0 Z#5063',
      'G10 L20 P1 Z-1.5',
      `G0 X${x} Y${y} Z${MARK.height}`,
      'M3 S1000',
      `G4 P${MARK.dwell}`,
      'M5',
      'G0 Z15',
    ]);
    expect(g.some((l) => l.startsWith('M62'))).toBe(false);
  });

  it('knows no probe in a program without one', () => {
    expect(jobProbe(['G0 X10 Y10', 'M3', 'G1 X20'])).toBeNull();
  });

  it('turns the points like the job, around the work zero', () => {
    const [p] = turned([[100, 0]], 90);
    expect(p![0]).toBeCloseTo(0, 6);
    expect(p![1]).toBeCloseTo(100, 6);
    expect(turned([[3, 4]], 0)).toEqual([[3, 4]]);
  });

  it('puts the crosshair on the point: the torch stands beside it by the laser offset', () => {
    expect(laserTarget([120, 45], { x: 100, y: 50 }, { x: 30, y: -20 })).toEqual([190, 115]);
  });

  it('goes up first and then slowly sideways', () => {
    expect(tourStep([190, 115], -1)).toEqual(['G90 G21', 'G53 G0 Z-1', 'G53 G1 X190 Y115 F2000']);
  });
});

describe('the marking run in the panel', () => {
  const probe = { from: 5, to: -5, feed: 300, setZ: 0 };
  const three: [number, number][] = [[10, 10], [20, 10], [30, 10]];

  it('counts the point the controller is at from the lines it took', () => {
    const g = dotLines(three, probe, MARK);
    // Each point starts with its rapid "G0 X… Y…" on a line of its own.
    const starts = g.flatMap((l, i) => (/^G0 X[\d.-]+ Y[\d.-]+$/.test(l) ? [i] : []));
    expect(starts).toHaveLength(3);
    expect(dotAt(0, 3)).toBe(1);
    expect(dotAt(starts[1]!, 3)).toBe(2);
    expect(dotAt(starts[2]!, 3)).toBe(3);
    expect(dotAt(g.length, 3)).toBe(3);
  });

  it('reads the current from the job header, null without one', () => {
    expect(jobAmps(['(Kerf)', '(Material: Baustahl 16 mm, 45 A, Standard)'])).toBe('45');
    expect(jobAmps(['(Material: Edelstahl 3 mm, 30 A, FineCut, 428926)'])).toBe('30');
    expect(jobAmps(['G90', 'G0 X0'])).toBeNull();
  });
});
