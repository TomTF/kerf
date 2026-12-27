/**
 * How sheet bends: the K factor for each material, thickness and inner radius (estimated by the
 * core, typed, or measured with a test strip) and how bend lines are marked. Both hold for every
 * part from then on; a test strip that was begun waits until it is measured.
 */
import { cam, CamError } from '../cam/wasm';
import { plate } from '../cam/plate.svelte';
import type { BendMark, BentInfo, BentSheet, Cut, KFrom, Template } from '../cam/types';
import { MARKS, num } from './bent-info';
import { hasLaser } from '../machine-limits';
import { profiles } from '../profile/profile.svelte';
import { kept } from '../store/kept';

/** The fibre that keeps its length lies between the inner side and the middle. */
export const K_MAX = 0.5;
/** A test strip (mm). */
export const STRIP = { long: 100, wide: 30 };

const KEY = 'kerf.bending';

/** A test strip not measured yet: how long it was, and its sides as far as they were typed. */
export interface Strip {
  long: number;
  a: number | null;
  b: number | null;
}
interface Known {
  k: number;
  from: KFrom;
}
interface Stored {
  mark: BendMark;
  /** By material, thickness and radius. */
  known: Record<string, Known>;
  strips: Record<string, Strip>;
}

export const possible = (k: number) => k >= 0 && k <= K_MAX;

function read(text: string | null): Stored {
  const out: Stored = { mark: 'notches', known: {}, strips: {} };
  try {
    const s = JSON.parse(text ?? '{}') as Partial<Stored>;
    if (MARKS.includes(s.mark!)) out.mark = s.mark!;
    for (const [key, v] of Object.entries(s.known ?? {})) if (num(v?.k) && possible(v.k) && (v.from === 'typed' || v.from === 'measured')) out.known[key] = { k: v.k, from: v.from };
    for (const [key, v] of Object.entries(s.strips ?? {})) if (num(v?.long)) out.strips[key] = { long: v.long, a: num(v.a) ? v.a : null, b: num(v.b) ? v.b : null };
  } catch {
    // Nothing stored that can be read: estimates.
  }
  return out;
}

function stored(): string | null {
  try {
    return kept.getItem(KEY);
  } catch {
    return null;
  }
}

const keyOf = (material: string, thickness: number, radius: number) => [material, thickness.toFixed(2), radius.toFixed(2)].join('|');

/**
 * K from a strip bent to 90°, its sides measured outside: what the two are longer together than
 * the strip was is what the bend saves. Holds whatever radius the tool really makes.
 */
export function measuredK(strip: Strip, thickness: number, radius: number): number | null {
  if (strip.a === null || strip.b === null) return null;
  const arc = strip.long + 2 * (radius + thickness) - strip.a - strip.b;
  return Math.round(((arc / (Math.PI / 2) - radius) / thickness) * 100) / 100 + 0; // never -0
}

/** The strip before it is bent, notched in the middle; long enough for the stop of the press. */
export function stripLength(thickness: number, radius: number): number {
  return Math.max(STRIP.long, Math.ceil((radius + thickness) * 0.8) * 10);
}
export function stripTemplate(long: number): Template {
  const [m, w, n] = [long / 2, STRIP.wide, 2];
  const at: [number, number][] = [[0, 0], [m - n, 0], [m, n], [m + n, 0], [long, 0], [long, w], [m + n, w], [m, w - n], [m - n, w], [0, w]];
  return { kind: 'custom', shape: { outer: { verts: at.map(([x, y]) => ({ x, y, b: 0 })) }, holes: [] } };
}

class Bending {
  #s = $state<Stored>(read(stored()));
  /** What was laid flat last of each sheet, and from what. */
  #flat = new WeakMap<BentSheet, { from: string; cut: Cut | null }>();

  /** Dots are put on the sheet by plasma or by hand under the laser: the machine needs one of them. */
  readonly canDot = $derived(profiles.active.plasma.marking !== null || hasLaser());
  readonly mark = $derived<BendMark>(this.#s.mark === 'dots' && !this.canDot ? 'notches' : this.#s.mark);

  /** The K factors of another state that are not known here; returns the undo. */
  bring(text: string | null): () => void {
    const from = read(text).known;
    const added = Object.keys(from).filter((k) => !this.#s.known[k]);
    for (const k of added) this.#s.known[k] = from[k]!;
    if (added.length) this.#save();
    return () => {
      for (const k of added) delete this.#s.known[k];
      if (added.length) this.#save();
    };
  }

  #save() {
    try {
      kept.setItem(KEY, JSON.stringify(this.#s));
    } catch {
      /* private mode: it holds until the reload */
    }
  }
  setMark(mark: BendMark) {
    this.#s.mark = mark;
    this.#save();
  }

  /** The K for a bend in the material chosen in Schneiden. */
  factor(thickness: number, { r, k }: { r: number; k: number }): Known {
    const own = this.#s.known[keyOf(plate.material, thickness, r)];
    return own ? { k: own.k, from: own.from } : { k, from: 'estimated' };
  }
  setFactor(thickness: number, radius: number, k: number, from: 'typed' | 'measured') {
    this.#s.known[keyOf(plate.material, thickness, radius)] = { k, from };
    this.#save();
  }

  /** The strip begun for this bend. */
  strip(thickness: number, radius: number): Strip | null {
    return this.#s.strips[keyOf(plate.material, thickness, radius)] ?? null;
  }
  setStrip(thickness: number, radius: number, strip: Strip | null) {
    const key = keyOf(plate.material, thickness, radius);
    if (strip) this.#s.strips[key] = strip;
    else delete this.#s.strips[key];
    this.#save();
  }

  /** The sheet laid flat with what is known now; null: it would overlap itself. */
  lay(cut: Cut, sheet: BentSheet): Cut | null {
    const mark = this.mark;
    const k: BentInfo['k'] = sheet.radii.map((r) => ({ r: r.r, ...this.factor(sheet.thickness, r) }));
    const from = JSON.stringify([mark, k]);
    const had = this.#flat.get(sheet);
    if (had?.from === from) return had.cut;
    let laid: Cut | null = null;
    try {
      const { shape, ...rest } = cam.unfold(sheet, k.map((x) => x.k), mark);
      laid = { ...cut, shape, bent: { ...rest, mark, k } };
    } catch (e) {
      if (!(e instanceof CamError)) throw e;
    }
    this.#flat.set(sheet, { from, cut: laid });
    return laid;
  }

  /** The width with one K set to another value, to say what a measurement changes. */
  wouldBe(sheet: BentSheet, radius: number, k: number): FlatSize | null {
    try {
      const all = sheet.radii.map((r) => (r.r === radius ? k : this.factor(sheet.thickness, r).k));
      const { shape } = cam.unfold(sheet, all, 'none');
      const [x, y] = [shape.outer.verts.map((v) => v.x), shape.outer.verts.map((v) => v.y)];
      return { w: Math.max(...x) - Math.min(...x), h: Math.max(...y) - Math.min(...y) };
    } catch {
      return null;
    }
  }
}
export interface FlatSize {
  w: number;
  h: number;
}

export const bending = new Bending();

/** The template for the sheet and the library. */
export const templateOf = (cut: Cut): Template => ({ kind: 'custom', shape: structuredClone(cut.shape), ...(cut.bent ? { bent: structuredClone(cut.bent) } : {}) });
