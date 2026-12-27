/** Jobs for screenshots and tests in a browser (`?past`): on the list only, never written. */
import { contourBox } from '../cam/layout';
import type { Shape, Template } from '../cam/types';
import { cam } from '../cam/wasm';
import { m } from '../i18n/i18n.svelte';
import { readProgram } from '../job/program';
import { WIDE_BRACKET } from '../job/fixtures';
import type { HolePattern } from '../sketch/holes';
import { filePicture, type PastCut, type PastJob, type PastShape } from './entry';

const MIN = 60_000;
const DAY = 24 * 60 * MIN;

/** At `h`:`min`, `back` days ago. */
const time = (now: number, back: number, h: number, min: number) => new Date(now - back * DAY).setHours(h, min, 0, 0);

/** Parts in rows, as "Anordnen" would lay them. */
function lay(shapes: PastShape[], counts: number[], done = Infinity): PastJob['parts'] {
  const out: PastJob['parts'] = [];
  let [x, y, high] = [20, 20, 0];
  shapes.forEach((s, i) => {
    const b = contourBox(cam.shape(s.template).outer);
    const [w, h] = [b.maxX - b.minX, b.maxY - b.minY];
    for (let n = 0; n < counts[i]!; n++) {
      if (x + w > 980) [x, y, high] = [20, y + high + 20, 0];
      out.push({ s: i, x: x - b.minX, y: y - b.minY, rot: 0, done: out.length < done });
      x += w + 20;
      high = Math.max(high, h);
    }
  });
  return out;
}

export function demoJobs(holes: HolePattern | null, now = Date.now()): PastJob[] {
  const names = m().demoParts;
  const foot: PastShape = { name: names.basePlate, template: { kind: 'holePlate', w: 160, h: 90, r: 5, holeD: 14, inset: 18, nx: 2, ny: 2 } };
  const flange = (n: number): PastShape => ({ name: names.flange, template: { kind: 'flange', d: 220, dIn: 80, n, pcd: 170, holeD: 16 } });
  const gusset: PastShape = { name: names.gusset, template: { kind: 'gusset', a: 150, b: 150, c: 15 } };
  const ring: PastShape = { name: names.ring, template: { kind: 'ring', d: 120, dIn: 60 } };
  const strap: PastShape = { name: names.strip, template: { kind: 'holePlate', w: 220, h: 60, r: 30, holeD: 18, inset: 30, nx: 2, ny: 1 } };
  const own: Template = { kind: 'custom', shape: cam.shape({ kind: 'rect', w: 120, h: 80, r: 12 }) as Shape };
  const lid: PastShape = { name: names.holePlate, template: own, source: { kind: 'dxf', file: 'deckel.dxf' } };
  const cut = (thickness: number, feed: number, material = 'Baustahl'): PastCut => ({ material, thickness, torch: 'Maschinenbrenner', cartridge: 'Standard', feed });
  const four = [foot, flange(8), gusset, ring];
  let n = 0;
  const job = (at: number, c: PastCut | null, shapes: PastShape[], counts: number[], more: Partial<PastJob> = {}): PastJob => {
    const parts = lay(shapes, counts, more.end === 'stopped' ? 5 : Infinity);
    const contours = parts.reduce((sum, p) => sum + 1 + cam.shape(shapes[p.s]!.template).holes.length, 0);
    return { id: `demo-${n}`, key: `demo-${n++}`, at, ms: 192_000, sim: false, name: '', machine: 'Corgi', cut: c, contours, cutTo: contours, end: 'done', rating: 'good', runs: 1, shapes, parts, sheet: { w: 1000, h: 500 }, holes: null, file: null, ...more };
  };
  const p = readProgram(WIDE_BRACKET);
  const lines = p.contours.map((_, i) => p.moves.filter((mv) => mv.contour === i).map((mv) => [mv.to[0], mv.to[1]] as const));
  const box = contourBox({ verts: lines.flat().map(([x, y]) => ({ x, y, b: 0 })) });
  return [
    job(Math.min(now - 5 * MIN, time(now, 0, 16, 5)), cut(6, 1800), [strap, gusset], [3, 3], { runs: 3, ms: 124_000 }),
    job(Math.min(now - 110 * MIN, time(now, 0, 14, 20)), cut(3, 3500), four, [2, 1, 3, 2]),
    job(time(now, 8, 10, 42), cut(3, 3500), four, [2, 1, 3, 2], { end: 'stopped', cutTo: 17, rating: null, ms: 95_000 }),
    ...(holes ? [job(time(now, 8, 9, 15), cut(3, 3500), [], [], { name: holes.name, holes, contours: holes.shape.holes.length, ms: 38_000 })] : []),
    job(time(now, 18, 17, 31), null, [], [], { name: 'halterung-links.nc', contours: p.contours.length, ms: 52_000, file: { ...filePicture(lines, box), kept: true } }),
    job(time(now, 18, 16, 48), cut(2, 5200, 'Aluminium'), [lid], [1], { sim: true }),
    job(time(now, 24, 11, 3), cut(8, 1400), [flange(8)], [2]),
    job(time(now, 37, 11, 3), cut(8, 1400), [flange(6)], [1], { end: 'unseen', rating: null, ms: null }),
  ].sort((a, b) => b.at - a.at);
}
