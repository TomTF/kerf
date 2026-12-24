/**
 * "Datei" in Zeichnen: an opened DXF or SVG drawing. A DXF comes in at the size it states. An SVG
 * often states none, so its size can be set here, and is asked for when the file names no mm. A DXF
 * without a unit is taken as mm, and can be switched to inches.
 */
import { CamError, cam } from './wasm';
import { contourBox } from './layout';
import type { Import, SvgImport } from './types';
import { locale, m, type Lang } from '../i18n/i18n.svelte';

/** The size of an SVG: stated by the file, not stated (to be checked), or settled by the operator. */
export type SizeState = 'stated' | 'ask' | 'set';

/**
 * `source` is the file's text and `lang` the language `result` was read in: its warnings and unit
 * come from the CAM core, so the panel reads it again after a switch.
 */
export const drawing = $state<{
  file: string | null;
  source: string | null;
  lang: Lang | null;
  result: Import | null;
  /** DXF without a unit only: its numbers are inches, not mm. */
  inch: boolean | null;
  /** SVG only: how many times the size the file states, and what is known about it. */
  svg: { scale: number; size: SizeState; mmScale: number | null } | null;
  on: boolean[];
  count: number;
}>({ file: null, source: null, lang: null, result: null, inch: null, svg: null, on: [], count: 1 });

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
  drawing.file = base;
  drawing.source = text;
  drawing.lang = locale.lang;
  drawing.on = drawing.result.parts.map(() => true);
  drawing.count = 1;
}

/** The warnings in the language of the UI. */
export function rereadDrawing() {
  if (!drawing.source || drawing.lang === locale.lang) return;
  try {
    drawing.result = drawing.svg ? cam.svg(drawing.source, drawing.svg.scale) : cam.dxf(drawing.source, drawing.inch ?? false);
  } catch {
    // Read before, so it reads again; should it not, the old texts stay.
  }
  drawing.lang = locale.lang;
}

/** The box around all parts of a drawing (mm). */
export function drawingSize(r: Import): { w: number; h: number } {
  let b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const p of r.parts) {
    const box = contourBox(p.shape.outer);
    b = { minX: Math.min(b.minX, p.x), minY: Math.min(b.minY, p.y), maxX: Math.max(b.maxX, p.x + box.maxX), maxY: Math.max(b.maxY, p.y + box.maxY) };
  }
  return { w: b.maxX - b.minX, h: b.maxY - b.minY };
}

/** Takes the numbers of a DXF without a unit as inches or as mm. */
export function setInch(inch: boolean) {
  const { source } = drawing;
  if (drawing.inch === null || drawing.inch === inch || !source) return;
  show(cam.dxf(source, inch));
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
function show(r: Import) {
  if (r.parts.length !== drawing.on.length) drawing.on = r.parts.map(() => true);
  drawing.result = r;
}

/** Reads the SVG again at another scale: curves keep their accuracy at the size they are cut in. */
function setScale(scale: number) {
  const { svg, source } = drawing;
  if (!svg || !source) return;
  const r: SvgImport = cam.svg(source, scale);
  show(r);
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
