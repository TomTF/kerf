/**
 * "Datei" in Zeichnen: an opened DXF or SVG drawing. A DXF comes in at the size it states. An SVG
 * often states none, so its size can be set here, and is asked for when the file names no mm. A DXF
 * without a unit is taken as mm, and can be switched to inches. The flat parts of an Onshape Part
 * Studio open here too, side by side and each with its name and thickness.
 */
import { CamError, cam } from './wasm';
import { boxOf, contourBox } from './layout';
import type { DrawingRest, Import, Spot, SpotChoice, StudioPart } from './types';
import { called, type Origin } from '../onshape/link';
import { locale, m, type Lang } from '../i18n/i18n.svelte';

/** The size of an SVG: stated by the file, not stated (to be checked), or settled by the operator. */
export type SizeState = 'stated' | 'ask' | 'set';

export type Drawing = Omit<Import, 'parts'> & DrawingRest & { parts: (Import['parts'][number] & Partial<StudioPart>)[] };

/**
 * `source` is the file's text (or the Part Studio `from` Onshape as JSON) and `lang` the language `result` was read in: its warnings and unit
 * come from the CAM core, so the panel reads it again after a switch.
 */
export const drawing = $state<{
  file: string | null;
  source: string | null;
  /** The Part Studio it is, null for a file. */
  from: Origin | null;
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
}>({ file: null, source: null, from: null, lang: null, result: null, inch: null, svg: null, on: [], count: 1, choice: { repair: [], leave: [] }, at: null, tour: [] });

const isSvg = (name: string, text: string) => /\.svg$/i.test(name) || /^\s*(<\?xml|<!--|<!DOCTYPE svg|<svg)/i.test(text);

/** Opens a drawing; throws with the reason if it cannot be read, and what was open stays. */
export function openDrawing(name: string, text: string) {
  if (/\.(nc|gcode|gc|ngc|tap|cnc)$/i.test(name)) throw new CamError(m().draw.file.isProgram);
  const base = name.replace(/\.(dxf|svg)$/i, '');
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
  drawing.from = null;
  opened(base, text);
  drawing.on = drawing.result.parts.map(() => true);
  drawing.count = 1;
}

function opened(name: string, source: string) {
  drawing.file = name;
  drawing.source = source;
  drawing.lang = locale.lang;
  drawing.choice = { repair: [], leave: [] };
  wholeDrawing();
}

/** Thicknesses this close are the same sheet (mm). */
export const sameSheet = (a: number, b: number) => Math.abs(a - b) < 0.05;

/** The parts as thick as the sheet; without any those of the thickness most of them have. */
export function tickBySheet(parts: { thickness?: number | null }[], sheet: number): boolean[] {
  const like = (t: number | null | undefined) => (p: { thickness?: number | null }) => (t == null ? p.thickness == null : p.thickness != null && sameSheet(p.thickness, t));
  if (parts.some(like(sheet))) return parts.map(like(sheet));
  let best = parts[0]?.thickness;
  for (const p of parts) if (parts.filter(like(p.thickness)).length > parts.filter(like(best)).length) best = p.thickness;
  return parts.map(like(best));
}

/**
 * Opens a Part Studio, `text` being what Onshape said about it. Ticked are the parts for the sheet
 * `sheet` mm thick, or only `part` (none if it is not there any more); fetched again, the ticks and the count stay. Without a flat
 * part nothing opens, and the answer says why.
 */
export function openStudio(text: string, from: Origin, sheet: number, part?: string): string[] | null {
  const r = cam.studio(text);
  if (!r.parts.length) return [...r.warnings, ...r.notes];
  const before = drawing.from;
  const again = before && before.document === from.document && before.tab === from.tab && before.at.id === from.at.id;
  const was = new Map(again ? drawing.result?.parts.map((p, i) => [p.id, drawing.on[i]!]) : []);
  const byRule = tickBySheet(r.parts, sheet);
  drawing.on = r.parts.map((p, i) => (part !== undefined ? p.id === part : (was.get(p.id) ?? byRule[i]!)));
  if (!again) drawing.count = 1;
  drawing.result = r;
  drawing.inch = null;
  drawing.svg = null;
  drawing.from = from;
  opened(called(from), text);
  return null;
}

/** The names of its parts, each only once: Onshape allows the same name twice. */
export function partNames(parts: { name?: string }[]): string[] {
  const used = new Set<string>();
  return parts.map(({ name = '' }) => {
    let free = name;
    for (let n = 2; used.has(free.toLowerCase()); n++) free = `${name} ${n}`;
    used.add(free.toLowerCase());
    return free;
  });
}

/** The open drawing as it is set, with these spots repaired or left. */
function read(choice: SpotChoice, scale = drawing.svg?.scale ?? 1, inch = drawing.inch ?? false): Drawing {
  const text = drawing.source ?? '';
  if (drawing.from) return cam.studio(text);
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
