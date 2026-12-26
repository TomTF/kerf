/**
 * The CAM core (crates/kerf-cam via crates/kerf-wasm) in the web view. Everything crosses as
 * JSON text; an `{error}` answer becomes a thrown `CamError` with the reason in the UI language.
 */
import init, {
  fontName,
  importDxf,
  importSketches,
  importStep,
  importStudio,
  importSvg,
  initSync,
  nestParts,
  placedShape,
  planJob,
  setLanguage,
  sketchShapes,
  templateShape,
  textShapes,
  unfoldSheet,
  wayRound,
} from '../wasm/pkg/kerf_wasm.js';
import wasmUrl from '../wasm/pkg/kerf_wasm_bg.wasm?url';
import { locale } from '../i18n/i18n.svelte';
import type { Box } from './layout';
import type { BendMark, BentSheet, CamOptions, CutParams, DxfImport, FlatSheet, Import, Placement, PlannedJob, Shape, Sheet, SketchSeg, SpotChoice, StudioPart, StudioSketch, SvgImport, Template, TextOptions } from './types';

export class CamError extends Error {}

/** No spot of a drawing repaired, none left on purpose. */
const NOTHING: SpotChoice = { repair: [], leave: [] };

let ready: Promise<void> | null = null;

/** Loads the WASM module once; every call below needs it. */
export function loadCam(): Promise<void> {
  ready ??= init({ module_or_path: wasmUrl }).then(() => undefined);
  return ready;
}

/** For tests (Node): instantiate from the file's bytes. */
export function loadCamSync(bytes: BufferSource) {
  initSync({ module: bytes });
  ready = Promise.resolve();
}

/**
 * The core's errors and warnings in the UI language. Set before every call (a store in the
 * core), so they follow a switch without a hook, and in the tests too. `plan` takes it in its
 * options as well (`CamOptions.lang`), for the program it writes.
 */
function speak() {
  setLanguage(locale.lang);
}

/** The answer of the core, or its reason thrown. */
function answer<T>(text: string): T {
  const out = JSON.parse(text) as T | { error: string };
  if (out && typeof out === 'object' && 'error' in out && typeof out.error === 'string') throw new CamError(out.error);
  return out as T;
}

function call<T>(fn: (input: string) => string, input: unknown): T {
  speak();
  return answer<T>(fn(JSON.stringify(input)));
}

/** What `importStep` answered, here or in models/step.worker.ts. */
export const readStep = (text: string): StudioPart[] => answer<{ parts: StudioPart[] }>(text).parts;

export const cam = {
  shape: (t: Template): Shape => call<Shape>(templateShape, t),
  /** Parts in a DXF drawing (text of the file); without a unit in it, its numbers are inches or mm. */
  dxf: (text: string, inch = false, choice: SpotChoice = NOTHING): DxfImport => {
    speak();
    const out = JSON.parse(importDxf(text, inch, JSON.stringify(choice))) as DxfImport | { error: string };
    if ('error' in out) throw new CamError(out.error);
    return out;
  },
  /** Parts in an SVG drawing (text of the file), `scale` times the size it states. */
  svg: (text: string, scale: number, choice: SpotChoice = NOTHING): SvgImport => {
    speak();
    const out = JSON.parse(importSvg(text, scale, JSON.stringify(choice))) as SvgImport | { error: string };
    if ('error' in out) throw new CamError(out.error);
    return out;
  },
  /** The parts of an Onshape Part Studio and what can be cut of each; `answers`: what onshape/backend.ts got. */
  studio: (answers: unknown): StudioPart[] => call<{ parts: StudioPart[] }>(importStudio, answers).parts,
  /** The parts in a STEP file (its text). For tests: the UI has it read beside the window (models/file.svelte.ts). */
  step: (text: string, name = ''): StudioPart[] => {
    speak();
    return readStep(importStep(text, name));
  },
  /** A bent sheet laid flat with these K factors, one for each of its radii. */
  unfold: (bent: BentSheet, k: number[], mark: BendMark): FlatSheet => call<FlatSheet>(unfoldSheet, { bent, k, mark }),
  /** The sketches of an Onshape Part Studio. */
  sketches: (answers: unknown): StudioSketch[] => call<{ sketches: StudioSketch[] }>(importSketches, answers).sketches,
  /** Parts formed by sketch segments. */
  sketch: (segs: SketchSeg[]): Import => call<Import>(sketchShapes, segs),
  /** Letters or a sign plate in the given font. */
  text: (font: Uint8Array, o: TextOptions): Import => call<Import>((input) => textShapes(font, input), o),
  /** The name stored in a font file ('' if unreadable). */
  fontName: (font: Uint8Array): string => fontName(font),
  placed: (p: Placement): Shape => call<Shape>(placedShape, p),
  /** Without `options.lang` the program, its warnings and part names come in the UI language. */
  plan: (job: { name: string; parts: Placement[]; cut: CutParams; options?: CamOptions }): PlannedJob =>
    call<PlannedJob>(planJob, { ...job, options: { ...job.options, lang: job.options?.lang ?? locale.lang } }),
  /** A rapid round the closed polygons `free`, outside a planned job; `over`: there is no way round. */
  wayRound: (w: { from: [number, number]; to: [number, number]; free: [number, number][][]; hard: number; want: number; area: Box }): { via: [number, number][]; over: boolean } =>
    call(wayRound, w),
  /**
   * On a free sheet shape (`sheet.outline`) the parts stay inside its polygon and margin; no part's
   * box overlaps a `used` area (cut already, the safety distance inside it).
   */
  nest: (shapes: [Shape, string][], sheet: Sheet, rotate: boolean, used: Box[] = []): { placements: Placement[]; left: number[] } => {
    const { outline, ...rect } = sheet;
    const areas = used.map(({ minX, minY, maxX, maxY }) => ({ minX, minY, maxX, maxY }));
    return call(nestParts, { shapes, sheet: rect, rotate, outline, used: areas });
  },
};
