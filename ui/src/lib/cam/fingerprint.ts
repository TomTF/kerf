/**
 * A short, stable key for the state of the sheet a job is made from. A job remembers it, so Kerf
 * can tell when the sheet changed after the job went to the machine.
 */
import type { CamOptions, CutParams, Template } from './types';

export interface SheetState {
  parts: { name: string; template: Template; x: number; y: number; rot: number }[];
  torch: string;
  /** Absent for the standard cartridge, so its keys stay as they were. */
  cartridge?: string;
  material: string;
  thickness: number;
  options: CamOptions;
  /** The cut data in use; part of the key so an edited table entry counts as a change. */
  cut: CutParams | null;
  /** A hole pattern (6b) rather than the sheet; absent for a sheet, so its keys stay as they were. */
  holes?: true;
  /** Holes of a sheet too thick to pierce; absent otherwise, so other keys stay as they were. */
  edgeHoles?: string;
  /** What of the machine goes into the program; absent for the one Kerf was built for. */
  machine?: object;
}

/** Numbers closer than this count as equal: float noise from a drag or a conversion is no change. */
const STEP = 1e-6;

/**
 * JSON with object keys sorted and numbers counted in STEPs: equal content gives equal text,
 * whatever order keys came in.
 */
export function stableText(v: unknown): string {
  if (typeof v === 'number' && Number.isFinite(v)) return String(Math.round(v / STEP));
  if (Array.isArray(v)) return `[${v.map(stableText).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    const keys = Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${stableText(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

/** cyrb53: a fast 53-bit string hash, as base-36 text. Not for security, only to compare states. */
export function hashText(s: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/**
 * Key of everything that goes into the job (what `cam.plan` gets). Part ids are left out (they
 * are renumbered on every start), and so is the sheet: its size, margin and gap only steer the
 * layout checks, not the program.
 */
export function sheetFingerprint(s: SheetState): string {
  return hashText(
    stableText({
      parts: s.parts.map((p) => ({ name: p.name, template: p.template, x: p.x, y: p.y, rot: p.rot })),
      torch: s.torch,
      cartridge: s.cartridge,
      material: s.material,
      thickness: s.thickness,
      options: s.options,
      cut: s.cut,
      holes: s.holes,
      edgeHoles: s.edgeHoles,
      machine: s.machine,
    }),
  );
}
