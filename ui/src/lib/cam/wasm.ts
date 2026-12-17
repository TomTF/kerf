/**
 * The CAM core (crates/kerf-cam via crates/kerf-wasm) in the web view. Everything crosses as
 * JSON text; an `{error}` answer becomes a thrown `CamError` with the German reason.
 */
import init, { cutTable, importDxf, nestParts, placedShape, planJob, templateShape, initSync } from '../wasm/pkg/kerf_wasm.js';
import wasmUrl from '../wasm/pkg/kerf_wasm_bg.wasm?url';
import type { CutParams, DxfImport, Placement, PlannedJob, Shape, Sheet, Template } from './types';

export class CamError extends Error {}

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

function call<T>(fn: (input: string) => string, input: unknown): T {
  const out = JSON.parse(fn(JSON.stringify(input))) as T | { error: string };
  if (out && typeof out === 'object' && 'error' in out && typeof out.error === 'string') throw new CamError(out.error);
  return out as T;
}

export const cam = {
  cutTable: (): CutParams[] => JSON.parse(cutTable()) as CutParams[],
  shape: (t: Template): Shape => call<Shape>(templateShape, t),
  /** Parts in a DXF drawing (text of the file). */
  dxf: (text: string): DxfImport => {
    const out = JSON.parse(importDxf(text)) as DxfImport | { error: string };
    if ('error' in out) throw new CamError(out.error);
    return out;
  },
  placed: (p: Placement): Shape => call<Shape>(placedShape, p),
  plan: (job: { name: string; parts: Placement[]; cut: CutParams; options?: object }): PlannedJob => call<PlannedJob>(planJob, job),
  nest: (shapes: [Shape, string][], sheet: Sheet, rotate: boolean): { placements: Placement[]; left: number[] } =>
    call(nestParts, { shapes, sheet, rotate }),
};
