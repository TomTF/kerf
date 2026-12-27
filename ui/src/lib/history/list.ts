/** The history as lists: the jobs by day, and the parts that were cut, found by name or size. */
import { templateSize } from '../cam/catalog';
import { stableText } from '../cam/fingerprint';
import { contourBox } from '../cam/layout';
import type { Template } from '../cam/types';
import { cam } from '../cam/wasm';
import { m } from '../i18n/i18n.svelte';
import { kindOf, type PastCut, type PastJob, type PastShape } from './entry';

/** The jobs of each day, both newest first as they come. */
export function byDay(jobs: readonly PastJob[]): { day: number; jobs: PastJob[] }[] {
  const out: { day: number; jobs: PastJob[] }[] = [];
  for (const j of jobs) {
    const day = new Date(j.at).setHours(0, 0, 0, 0);
    const last = out.at(-1);
    if (last?.day === day) last.jobs.push(j);
    else out.push({ day, jobs: [j] });
  }
  return out;
}

/** Material and thickness as one key, for the filter. */
export const sheetKey = (c: Pick<PastCut, 'material' | 'thickness'>) => `${c.material}|${c.thickness}`;

/** The sheets there are, those cut last first. */
export function sheetsOf(jobs: readonly PastJob[]): PastCut[] {
  const out = new Map<string, PastCut>();
  for (const j of jobs) if (j.cut && !out.has(sheetKey(j.cut))) out.set(sheetKey(j.cut), j.cut);
  return [...out.values()];
}

/** A part cut once or more from one kind of sheet. */
export interface PartRow {
  id: string;
  shape: PastShape;
  cut: PastCut | null;
  /** The jobs it was in, newest first. */
  jobs: PastJob[];
  /** What tells it from a newer one with the same name and size; null when nothing has to. */
  differs: string | null;
}

/** The sizes a part may be looked for by. */
const sizesOf = (t: Template): number[] => (templateSize(t).match(/\d+(?:[.,]\d+)?/g) ?? []).map((x) => Number(x.replace(',', '.')));

/** Every word is in the name, or is one of the sizes ("flansch 220"). */
export function matches(find: string, name: string, sizes: readonly number[]): boolean {
  const words = find.toLowerCase().split(/[\s×x*]+(?=\d)|\s+/).filter(Boolean);
  return words.every((w) => {
    if (name.toLowerCase().includes(w)) return true;
    const n = Number(w.replace(',', '.').replace(/mm$/, ''));
    return Number.isFinite(n) && sizes.some((s) => Math.abs(s - n) < 0.5);
  });
}

function holesOf(t: Template): number {
  try {
    return cam.shape(t).holes.length;
  } catch {
    return 0;
  }
}

/** How the shape `b` differs from `a`, in a few words; null when they are the same. */
export function shapeDiff(a: Template, b: Template): string | null {
  if (stableText(a) === stableText(b)) return null;
  const t = m().history.diff;
  if (templateSize(a) !== templateSize(b)) return t.size;
  const [x, y] = [holesOf(a), holesOf(b)];
  return x === y ? (y ? t.other : t.outline) : t.holes(y);
}

export function partRows(jobs: readonly PastJob[], find: string): PartRow[] {
  const rows = new Map<string, PartRow>();
  for (const j of jobs) {
    if (kindOf(j) !== 'sheet') continue;
    for (const shape of j.shapes) {
      if (!matches(find, shape.name, sizesOf(shape.template))) continue;
      const c = j.cut;
      const id = `${shape.name}|${c ? `${sheetKey(c)}|${c.torch}|${c.cartridge}` : ''}|${stableText(shape.template)}`;
      const row = rows.get(id);
      if (!row) rows.set(id, { id, shape, cut: c, jobs: [j], differs: null });
      else if (row.jobs.at(-1) !== j) row.jobs.push(j);
    }
  }
  const list = [...rows.values()];
  list.forEach((r, i) => {
    const twin = list.slice(0, i).find((o) => o.shape.name === r.shape.name && templateSize(o.shape.template) === templateSize(r.shape.template) && stableText(o.shape.template) !== stableText(r.shape.template));
    if (twin) r.differs = shapeDiff(twin.shape.template, r.shape.template);
  });
  return list;
}

/** Files and hole patterns by name or size; they are found as the job they were. */
export function otherJobs(jobs: readonly PastJob[], find: string): PastJob[] {
  return jobs.filter((j) => {
    if (j.file) return matches(find, j.name, [j.file.w, j.file.h]);
    if (!j.holes) return false;
    const b = contourBox(j.holes.shape.outer);
    return matches(find, j.name, [b.maxX - b.minX, b.maxY - b.minY]);
  });
}

/** The parts by name, each once: `Lasche, Winkel`. */
export function titleOf(j: PastJob): string {
  return j.shapes.length ? [...new Set(j.shapes.map((s) => s.name))].join(', ') : j.name;
}
