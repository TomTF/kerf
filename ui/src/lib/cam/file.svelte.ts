/**
 * "Datei" in Zeichnen: an opened DXF or SVG drawing. A DXF comes in at the size it states. An SVG
 * often states none, so its size can be set here, and is asked for when the file names no mm. A DXF
 * without a unit is taken as mm, and can be switched to inches.
 */
import { CamError, cam } from './wasm';
import { sameFile } from '../places/source';
import { boxOf, contourBox } from './layout';
import type { DrawingRest, Import, Spot, SpotChoice } from './types';
import { locale, m, type Lang } from '../i18n/i18n.svelte';
import type { Fetched } from '../places/take';

/** The size of an SVG: stated by the file, not stated (to be checked), or settled by the operator. */
export type SizeState = 'stated' | 'ask' | 'set';

export type Drawing = Import & DrawingRest;

/**
 * `source` is the file's text and `lang` the language `result` was read in: its warnings and unit
 * come from the CAM core, so the panel reads it again after a switch.
 */
export const drawing = $state<{
  file: string | null;
  source: string | null;
  lang: Lang | null;
  result: Drawing | null;
  /** DXF without a unit only: its numbers are inches, not mm. */
  inch: boolean | null;
  /** SVG only: how many times the size the file states, and what is known about it. */
  svg: { scale: number; size: SizeState; mmScale: number | null } | null;
  on: boolean[];
  count: number;
  /** The spots repaired and those left on purpose. */
  choice: SpotChoice;
  /** The spot seen close up, and the ones "Nächste Stelle" goes through. */
  at: number | null;
  tour: number[];
  /** Its place; null of one chosen in the window of the system, or of a sketch. */
  from: Fetched | null;
}>({ file: null, source: null, lang: null, result: null, inch: null, svg: null, on: [], count: 1, choice: { repair: [], leave: [] }, at: null, tour: [], from: null });

const isSvg = (name: string, text: string) => /\.svg$/i.test(name) || /^\s*(<\?xml|<!--|<!DOCTYPE svg|<svg)/i.test(text);

/** Opens a drawing; throws with the reason if it cannot be read, and what was open stays. */
export function openDrawing(name: string, text: string, from: Fetched | null = null) {
  if (/\.(nc|gcode|gc|ngc|tap|cnc)$/i.test(name)) throw new CamError(m().draw.file.isProgram);
  const base = name.replace(/\.(dxf|svg)$/i, '');
  // Fetched again and still the same: repairs and ticks stay.
  if (from && drawing.from && drawing.source === text && drawing.file === base && sameFile(from.at, drawing.from.at)) {
    drawing.from = from;
    return;
  }
  if (isSvg(name, text)) {
    const r = cam.svg(text, 1);
    drawing.svg = { scale: 1, size: r.sized ? 'stated' : 'ask', mmScale: r.mmScale };
    drawing.result = r;
    drawing.inch = null;
  } else {
    const r = cam.dxf(text);
    drawing.result = r;
    drawing.inch = r.unitStated ? null : false;
    drawing.svg = null;
  }
  drawing.file = base;
  drawing.source = text;
  drawing.from = from;
  drawing.lang = locale.lang;
  drawing.on = drawing.result.parts.map(() => true);
  drawing.count = 1;
  drawing.choice = { repair: [], leave: [] };
  wholeDrawing();
}

/** The open drawing as it is set, with these spots repaired or left. */
function read(choice: SpotChoice, scale = drawing.svg?.scale ?? 1, inch = drawing.inch ?? false): Drawing {
  const text = drawing.source ?? '';
  return drawing.svg ? cam.svg(text, scale, choice) : cam.dxf(text, inch, choice);
}

/** The warnings in the language of the UI. */
export function rereadDrawing() {
  if (!drawing.source || drawing.lang === locale.lang) return;
  try {
    drawing.result = read(drawing.choice);
  } catch {
    // Read before, so it reads again; should it not, the old texts stay.
  }
  drawing.lang = locale.lang;
}

/**
 * The box around all shapes of a drawing (mm), the open ones too, so its size stays when one of
 * them is repaired. Loose lines count only when there is nothing else.
 */
export function drawingSize(r: Import & Partial<DrawingRest>): { w: number; h: number } {
  const lines = r.lines ?? [];
  const open = lines.slice(r.loose ?? 0);
  const b = boxOf(r.parts.length + open.length ? open : lines);
  for (const p of r.parts) {
    const box = contourBox(p.shape.outer);
    b.minX = Math.min(b.minX, p.x);
    b.minY = Math.min(b.minY, p.y);
    b.maxX = Math.max(b.maxX, p.x + box.maxX);
    b.maxY = Math.max(b.maxY, p.y + box.maxY);
  }
  return { w: b.maxX - b.minX, h: b.maxY - b.minY };
}

/** Takes the numbers of a DXF without a unit as inches or as mm. */
export function setInch(inch: boolean) {
  if (drawing.inch === null || drawing.inch === inch || !drawing.source) return;
  rescale(inch ? 25.4 : 1 / 25.4, (choice) => read(choice, 1, inch));
  drawing.inch = inch;
}

/** The whole drawing of a DXF without a unit, its numbers taken as mm or as inches. */
export function sizeIn(inch: boolean): { w: number; h: number } | null {
  if (drawing.inch === null || !drawing.result) return null;
  const { w, h } = drawingSize(drawing.result);
  const k = (inch ? 25.4 : 1) / (drawing.inch ? 25.4 : 1);
  return { w: w * k, h: h * k };
}

/** The same drawing read in another size; the ticks stay with their parts. */
function show(r: Drawing) {
  if (r.parts.length !== drawing.on.length) drawing.on = r.parts.map(() => true);
  drawing.result = r;
}

/**
 * Reads the drawing `k` times as large. What may be repaired depends on the size in mm, so the
 * spots are found anew; the chosen ones are those at the same place.
 */
function rescale(k: number, readIt: (choice: SpotChoice) => Drawing) {
  const before = drawing.result?.spots ?? [];
  const plain = readIt({ repair: [], leave: [] });
  const again = (ids: number[]) =>
    ids.flatMap((id) => {
      const s = before[id];
      const same = s && plain.spots.find((n) => n.fix !== 'none' && Math.hypot(n.x - s.x * k, n.y - s.y * k) < 0.01 * Math.max(1, k));
      return same ? [same.id] : [];
    });
  const choice = { repair: again(drawing.choice.repair), leave: again(drawing.choice.leave) };
  show(choice.repair.length + choice.leave.length ? readIt(choice) : plain);
  drawing.choice = choice;
  wholeDrawing();
}

/** Reads the SVG again at another scale: curves keep their accuracy at the size they are cut in. */
function setScale(scale: number) {
  const { svg, source } = drawing;
  if (!svg || !source) return;
  rescale(scale / svg.scale, (choice) => read(choice, scale));
  drawing.svg = { ...svg, scale, size: 'set' };
}

/** Width or height of the whole drawing; the other one follows. */
export function resizeDrawing(side: 'w' | 'h', mm: number) {
  if (!drawing.svg || !drawing.result) return;
  setScale((drawing.svg.scale * mm) / drawingSize(drawing.result)[side]);
}

/** The size if the numbers in the file are taken as mm; null if that is the size it has, or nothing is asked. */
export function sizeAsMm(): { w: number; h: number } | null {
  const { svg, result } = drawing;
  if (!svg?.mmScale || !result || svg.size !== 'ask') return null;
  const k = svg.mmScale / svg.scale;
  if (Math.abs(k - 1) < 0.01) return null;
  const s = drawingSize(result);
  return { w: s.w * k, h: s.h * k };
}

export function takeAsMm() {
  if (drawing.svg?.mmScale) setScale(drawing.svg.mmScale);
}

/** The size shown is right. */
export function confirmSize() {
  if (drawing.svg) drawing.svg.size = 'set';
}

/** Repairs or leaves spots; the others stay as they are. */
function choose(choice: SpotChoice) {
  show(read(choice));
  drawing.choice = choice;
}

const without = (ids: number[], id: number) => ids.filter((i) => i !== id);

/** Closes all small gaps and cuts back all lines that reach over, but none left on purpose. */
export function repairAll() {
  const more = (drawing.result?.spots ?? []).filter((s) => s.fix === 'auto' && s.state === 'open').map((s) => s.id);
  choose({ ...drawing.choice, repair: [...drawing.choice.repair, ...more] });
  wholeDrawing();
}

export function repairSpot(id: number) {
  choose({ repair: [...without(drawing.choice.repair, id), id], leave: without(drawing.choice.leave, id) });
}

export function leaveSpot(id: number) {
  choose({ repair: without(drawing.choice.repair, id), leave: [...without(drawing.choice.leave, id), id] });
}

/** Takes one repair back. */
export function undoSpot(id: number) {
  choose({ ...drawing.choice, repair: without(drawing.choice.repair, id) });
}

/** Takes all repairs back; what was left on purpose stays so. */
export function undoRepairs() {
  choose({ ...drawing.choice, repair: [] });
  wholeDrawing();
}

/** Shows a spot close up; "Nächste Stelle" then goes through `tour`. */
export function lookAt(id: number, tour: number[]) {
  drawing.at = id;
  drawing.tour = tour;
}

export function wholeDrawing() {
  drawing.at = null;
  drawing.tour = [];
}

/** The spot seen close up. */
export const spotAt = (): Spot | null => (drawing.at === null ? null : (drawing.result?.spots[drawing.at] ?? null));

/** The next spot of the tour; null after the last. */
export function nextSpot(): number | null {
  const i = drawing.at === null ? -1 : drawing.tour.indexOf(drawing.at);
  return drawing.tour[i + 1] ?? null;
}
