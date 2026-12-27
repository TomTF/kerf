/**
 * A job that was cut, as the history keeps it (Design-Konzept 21a): what lay on the sheet with the
 * drawings the parts came from, what it was cut with, and how it ended. Kerf writes it by itself;
 * a change to a part later never changes an entry.
 */
import { contourBox, type Box } from '../cam/layout';
import { validSource, validTemplate, type PartSource } from '../cam/library.svelte';
import type { Template } from '../cam/types';
import { RATINGS, type CutRating } from '../finish';
import { readHolePattern, type HolePattern } from '../sketch/holes';

export interface PastShape {
  name: string;
  template: Template;
  source?: PartSource;
}

export interface PastPart {
  /** Which of `shapes`. */
  s: number;
  x: number;
  y: number;
  rot: number;
  done: boolean;
  /** The torch was in it when the job stopped: not done, but the sheet is cut there. */
  begun?: boolean;
}

/** What it was cut with. */
export interface PastCut {
  material: string;
  thickness: number;
  torch: string;
  cartridge: string;
  feed: number;
}

export interface PastFile {
  w: number;
  h: number;
  /** What it cuts (SVG path, Y up), unless that would be too much. */
  d: string | null;
  /** The text is on the shelf `programs`, under the entry's `id`. */
  kept: boolean;
}

/** `unseen`: Kerf was closed or lost the machine before the end. */
export type PastEnd = 'running' | 'done' | 'stopped' | 'unseen';

export interface PastJob {
  id: string;
  /** Which job it was: the state of the sheet, or the text of the file. */
  key: string;
  /** When it was cut, the last time (ms). */
  at: number;
  /** How long it cut (ms); null when not seen whole. */
  ms: number | null;
  sim: boolean;
  /** Of the file or the hole pattern; for a sheet the parts say more. */
  name: string;
  machine: string;
  cut: PastCut | null;
  contours: number;
  /** The contours cut, from the first on. */
  cutTo: number;
  end: PastEnd;
  rating: CutRating | null;
  /** Cut so often, one after the other. */
  runs: number;
  shapes: PastShape[];
  parts: PastPart[];
  sheet: { w: number; h: number; outline?: [number, number][] } | null;
  holes: HolePattern | null;
  file: PastFile | null;
}

export type PastKind = 'sheet' | 'holes' | 'file';
export const kindOf = (j: PastJob): PastKind => (j.file ? 'file' : j.holes ? 'holes' : 'sheet');

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const text = (v: unknown): v is string => typeof v === 'string';

/** An entry from a file, or null: one that is damaged must not take the others with it. */
export function readJob(raw: string): PastJob | null {
  try {
    const j = JSON.parse(raw) as PastJob;
    if (!j || !text(j.id) || !text(j.key) || !num(j.at) || !Array.isArray(j.shapes) || !Array.isArray(j.parts)) return null;
    const shapes = j.shapes.map((s) => ({ name: String(s.name), template: validTemplate(s.template), source: validSource(s.source) }));
    for (const s of shapes) if (s.template.kind === 'custom') contourBox(s.template.shape.outer);
    const parts = j.parts.filter((p) => shapes[p.s] && num(p.x) && num(p.y)).map((p) => ({ s: p.s, x: p.x, y: p.y, rot: num(p.rot) ? p.rot : 0, done: p.done === true, ...(p.begun === true ? { begun: true } : {}) }));
    const holes = readHolePattern(j.holes);
    const file = j.file && num(j.file.w) && num(j.file.h) ? { w: j.file.w, h: j.file.h, d: text(j.file.d) ? j.file.d : null, kept: j.file.kept === true } : null;
    if (!parts.length && !holes && !file) return null;
    const c = j.cut;
    return {
      id: j.id,
      key: j.key,
      at: j.at,
      ms: num(j.ms) ? j.ms : null,
      sim: j.sim === true,
      name: String(j.name ?? ''),
      machine: String(j.machine ?? ''),
      cut: c && text(c.material) && num(c.thickness) && text(c.torch) && text(c.cartridge) && num(c.feed) ? c : null,
      contours: num(j.contours) ? j.contours : 0,
      cutTo: num(j.cutTo) ? j.cutTo : 0,
      end: (['running', 'done', 'stopped'] as const).find((e) => e === j.end) ?? 'unseen',
      rating: RATINGS.find((r) => r === j.rating) ?? null,
      runs: num(j.runs) ? Math.max(1, j.runs) : 1,
      shapes,
      parts,
      sheet: j.sheet && num(j.sheet.w) && num(j.sheet.h) ? j.sheet : null,
      holes,
      file,
    };
  } catch {
    return null;
  }
}

/** How many of each shape there were, and how many of them are done. */
export function countOf(j: PastJob): { all: number; done: number }[] {
  const out = j.shapes.map(() => ({ all: 0, done: 0 }));
  for (const p of j.parts) {
    out[p.s]!.all++;
    if (p.done) out[p.s]!.done++;
  }
  return out;
}

/** What of a job is at the machine for each contour: which part, and whether it is its outline. */
export type Owner = { part: number; outer: boolean };

/** The parts whose outline is among the first `cutTo` contours: only they are out of the sheet. */
export function finished(owners: readonly Owner[], cutTo: number): Set<number> {
  return new Set(owners.slice(0, cutTo).flatMap((o) => (o.outer ? [o.part] : [])));
}

/** The path of what a file cuts is not kept beyond this many characters. */
const PATH_MAX = 60_000;

/** The cuts of a program as a picture. */
export function filePicture(lines: readonly (readonly [number, number])[][], box: Box | null): Pick<PastFile, 'w' | 'h' | 'd'> {
  const r = (v: number) => Math.round(v * 10) / 10;
  if (!box) return { w: 0, h: 0, d: null };
  const d = lines.map((l) => l.map(([x, y], i) => `${i ? 'L' : 'M'}${r(x - box.minX)} ${r(y - box.minY)}`).join('')).join('');
  return { w: r(box.maxX - box.minX), h: r(box.maxY - box.minY), d: d && d.length <= PATH_MAX ? d : null };
}
