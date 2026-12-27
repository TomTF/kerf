/**
 * "Teil abfotografieren" (Design-Konzept 20a): from a photo of a flat part on the printed sheet to a
 * sketch in true size. Nothing leaves this computer and no AI is asked. The operator's sketch
 * changes only with "In die Skizze".
 */
import { draw, origin, sketchOut } from '../cam/draw.svelte';
import { m } from '../i18n/i18n.svelte';
import { nav } from '../nav.svelte';
import { notice, undoAction } from '../notice.svelte';
import { solve } from '../sketch/solve';
import type { Sketch } from '../sketch/model';
import { sketch } from '../sketch/sketch.svelte';
import { pictureOf, readPixels, type Pixels } from './read';
import { beside, type Ask, type Found, type Reader } from './reader';
import { guided, smoothed, stepped } from './smooth';
import { boxOf, extent, FINE, groups, HALF, planOf, reading, sketchOf, type Edge, type Look, type Part } from './shapes';
import { kept } from '../store/kept';

/** The printed sheet across, outside at its marks (mm). */
export const SHEET_W = 263;
export const SHEET_H = 194;
/** A sheet measured outside of this was not printed from our page. */
export const SHEET_RANGE = [180, 300] as const;
const KEY = 'kerf.photosheet';

/** Half the line of each pen (mm): so far its middle lies from the part. */
export const PENS = { pencil: 0.4, ballpoint: 0.6, felt: 1.2 } as const;
export type Pen = keyof typeof PENS;
/** What the photo shows: a part, the line of a pen round one, or something drawn. */
export type Kind = 'part' | 'round' | 'drawing';

/** Most places shown as unsure at once. */
const MOST = 8;
/** Of the edge guessed: beside a shadow, not only at a few places. */
const SHADOW = 0.12;
/** Marks lie this far off (mm): the sheet is not flat. */
const WAVY = 0.8;
/** Room round the part in the picture (mm), and its longest side (px). */
const ROOM = 30;
const LONG = 1400;

export interface Unsure {
  /** Its place in `Part.shapes`. */
  shape: number;
  /** At the outline, or at a cutout. */
  hole: boolean;
  /** Where in the part: left −1, right 1; below −1, above 1. */
  x: -1 | 0 | 1;
  y: -1 | 0 | 1;
  /** Place in the photo (mm). */
  at: [number, number];
  size: number;
}
const keyOf = (u: Unsure) => `${u.hole} ${u.x} ${u.y}`;
const placeOf = (u: Unsure) => `${u.at}`;

export interface Flat {
  url: string;
  /** Lower left, width and height (mm). */
  x: number;
  y: number;
  w: number;
  h: number;
}

const third = (v: number): -1 | 0 | 1 => (v < 1 / 3 ? -1 : v > 2 / 3 ? 1 : 0);
const mid = (e: Edge) => {
  const b = boxOf(e);
  return { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2, w: b.maxX - b.minX, h: b.maxY - b.minY };
};

/** Cutouts nearly round that are no circle: most likely a hole seen badly. */
export function odd(part: Part, found: readonly { of: number; look: Look }[]): number[] {
  return found.slice(1).flatMap((f) => {
    const e = part.shapes[f.of]!.edge;
    if (f.look !== 'free' || e.kind !== 'path' || !e.segs.some((s) => s.kind === 'arc')) return [];
    const x = extent(e);
    return (4 * Math.PI * x.area) / x.round ** 2 > 0.8 ? [f.of] : [];
  });
}

/** The places to look at, those with the longest guess first, one for each name; `also`: whole cutouts. */
export function unsure(part: Part, off: ReadonlySet<number>, also: readonly number[] = []): Unsure[] {
  const box = boxOf(part.shapes[0]!.edge);
  const out: Unsure[] = [];
  const whole = also.filter((i) => !part.spots.some((s) => s.shape === i)).map((shape) => {
    const c = mid(part.shapes[shape]!.edge);
    return { shape, at: [c.x, c.y] as [number, number], len: Math.max(c.w, c.h) };
  });
  for (const s of [...part.spots, ...whole].sort((a, b) => b.len - a.len)) {
    if (off.has(s.shape) || !part.shapes[s.shape]) continue;
    const hole = s.shape > 0;
    const c = hole ? mid(part.shapes[s.shape]!.edge) : { x: s.at[0], y: s.at[1] };
    const [u, v] = [(c.x - box.minX) / (box.maxX - box.minX), (c.y - box.minY) / (box.maxY - box.minY)];
    // At the outline the side it is nearest to says enough.
    const side = Math.min(u, 1 - u) * (box.maxX - box.minX) < Math.min(v, 1 - v) * (box.maxY - box.minY);
    const one: Unsure = { shape: s.shape, hole, at: s.at, size: s.len, x: hole ? third(u) : side ? (u < 0.5 ? -1 : 1) : 0, y: hole ? third(v) : side ? 0 : v < 0.5 ? -1 : 1 };
    if (!out.some((o) => keyOf(o) === keyOf(one))) out.push(one);
  }
  return out.slice(0, MOST);
}

/** The places where a line of a drawing was open, all of them: each is one of its own. */
export function gaps(part: Part, off: ReadonlySet<number>): Unsure[] {
  const box = boxOf(part.shapes[0]!.edge);
  return part.spots.filter((s) => !off.has(s.shape)).map((s) => {
    const [u, v] = [(s.at[0] - box.minX) / (box.maxX - box.minX), (s.at[1] - box.minY) / (box.maxY - box.minY)];
    return { shape: s.shape, hole: s.shape > 0, x: third(u), y: third(v), at: s.at, size: s.len };
  });
}

/** Nothing narrower than this on average is a part to be cut (mm): it is a line drawn round one. */
const LINE = 3;
export function drawn(part: Part): boolean {
  const own = part.shapes.filter((s, i) => i === 0 || s.hole).map((s) => extent(s.edge));
  const area = own.reduce((n, e, i) => n + (i ? -e.area : e.area), 0);
  return (2 * area) / own.reduce((n, e) => n + e.round, 0) < LINE;
}

function measured(): number | null {
  const v = Number(kept.getItem(KEY));
  return v >= SHEET_RANGE[0] && v <= SHEET_RANGE[1] ? v : null;
}

/** Whether a photo sheet is in the picture: then it goes to "Foto", not to "Teil beschreiben". */
export async function marked(file: Blob): Promise<boolean> {
  const reader = beside();
  try {
    return (await reader.open(await readPixels(file), 1)).ok;
  } catch {
    return false;
  } finally {
    reader.close();
  }
}

export class PhotoPart {
  phase = $state<'start' | 'reading' | 'failed' | 'part'>('start');
  /** No sheet in the photo, nothing on it, or no picture that can be opened. */
  why = $state<'sheet' | 'part' | 'file' | null>(null);
  /** The page about parts larger than a sheet. */
  large = $state(false);
  /** The sheet across as measured (mm); null: not yet. */
  sheet = $state<number | null>(null);
  /** The photo as it came, while there is no part to show. */
  raw = $state.raw<string | null>(null);
  found = $state.raw<Found | null>(null);
  /** As the reader traced it. */
  traced = $state.raw<Part | null>(null);
  /** What the photo shows; null: a line, and only the operator knows whether a part lay there. */
  kind = $state<Kind | null>('part');
  flat = $state.raw<Flat | null>(null);
  /** Traced anew after a change. */
  busy = $state(false);
  thick = $state<number | null>(null);
  wider = $state(0);
  /** Drawn round the part with it. */
  pen = $state<Pen>('ballpoint');
  /** Cutouts left out. */
  off = $state.raw<ReadonlySet<number>>(new Set());
  /** "Auf halbe mm runden", of a drawing "Glätten". */
  half = $state(true);
  /** All sizes times this: one was measured on the part, and is another. */
  factor = $state(1);
  /** The overall width was measured on the part. */
  firm = $state(false);
  /** "Umriss stimmt nicht": the places to look at. */
  mending = $state(false);
  #passed = $state.raw<ReadonlySet<string>>(new Set());

  /** The width asked for a drawing is finer than half a mm: then all of it is. */
  #odd = $state(false);
  /** A line taken in its middle: a drawing, or not yet said what. */
  line = $derived(this.kind === 'drawing' || this.kind === null);
  step = $derived(this.half && !(this.line && this.#odd) ? HALF : FINE);
  #meant = $derived(this.traced && this.line && this.half ? smoothed(this.traced) : this.traced);
  part = $derived(this.#meant && this.line && this.half ? stepped(this.#meant, this.factor, this.step) : this.#meant);
  read = $derived(this.part ? reading(this.part, this.factor, this.step) : null);
  /** As measured, for "gemessen 160,1 × 109,9". */
  fine = $derived(this.part ? reading(this.part, this.factor, FINE) : null);
  groups = $derived(this.read ? groups(this.read.found) : []);
  spots = $derived(!this.part || this.kind === null ? [] : this.line ? gaps(this.part, this.off) : unsure(this.part, this.off, odd(this.part, this.read!.found)));
  left = $derived(this.spots.filter((s) => !this.passed(s)));
  /** Lines of a drawing that go round nothing: not in the sketch. */
  loose = $derived(this.kind === 'drawing' ? (this.part?.open ?? []) : []);
  /** What the picture has to show: the outline, and every line that goes round nothing. */
  around = $derived.by(() => {
    const b = boxOf(this.traced!.shapes[0]!.edge);
    for (const [x, y] of this.line ? (this.traced!.open ?? []).flat() : []) {
      [b.minX, b.maxX] = [Math.min(b.minX, x), Math.max(b.maxX, x)];
      [b.minY, b.maxY] = [Math.min(b.minY, y), Math.max(b.maxY, y)];
    }
    return b;
  });
  shadow = $derived((this.part?.guessed ?? 0) > SHADOW);
  wavy = $derived((this.found?.uneven ?? 0) > WAVY);
  /** What is still to do before the sketch. */
  open = $derived<'kind' | 'thick' | 'spots' | null>(this.kind === null ? 'kind' : this.thick === null && this.kind === 'part' ? 'thick' : this.left.length ? 'spots' : null);

  /** Zeichnen › Foto is on the screen. */
  #watched = false;
  /** A photo from the phone that would take the place of the one worked on. */
  waiting = $state.raw<Blob | null>(null);
  /** A photo from the phone is here and nobody has looked at it yet. */
  news = $state(false);

  #run = 0;
  readonly #reader: Reader;
  readonly #pixels: (f: Blob) => Promise<Pixels>;
  readonly #picture: typeof pictureOf;

  constructor(reader: Reader = beside(), pixels = readPixels, picture = pictureOf) {
    this.#reader = reader;
    this.#pixels = pixels;
    this.#picture = picture;
    this.sheet = typeof localStorage === 'undefined' ? null : measured();
  }

  /** The sheet measured only now, with a photo open: what was read from it, times this. */
  #late = 1;

  setSheet(mm: number) {
    if (this.part && !this.firm) {
      const more = mm / (this.sheet ?? SHEET_W);
      this.#late *= more;
      this.factor *= more;
    }
    this.sheet = mm;
    try {
      kept.setItem(KEY, String(mm));
    } catch {
      // Not kept: fine.
    }
  }

  get watched(): boolean {
    return this.#watched;
  }
  watch(on: boolean) {
    this.#watched = on;
    if (on) this.news = false;
  }

  /** No picture among the files. */
  refuse() {
    this.reset();
    this.phase = 'failed';
    this.why = 'file';
  }

  /** From the phone: looked at at once, or offered while there is work on another one. */
  accept(file: Blob) {
    if (this.phase === 'part') this.waiting = file;
    else void this.take(file);
    if (this.#watched) return;
    this.news = true;
    notice.show(m().photo.came, { label: m().assist.look, run: () => this.look() });
  }
  useWaiting() {
    if (this.waiting) void this.take(this.waiting);
  }
  look() {
    draw.mode = 'photo';
    nav.sketch = true;
  }

  passed(s: Unsure): boolean {
    return this.#passed.has(this.#name(s));
  }
  pass(s: Unsure) {
    this.#passed = new Set([...this.#passed, this.#name(s)]);
  }
  #name(s: Unsure): string {
    return this.kind === 'drawing' ? placeOf(s) : keyOf(s);
  }

  /** Looks for sheet and part in a photo; the part before goes. */
  async take(file: Blob) {
    // "Rückgängig" there was about the photo before.
    notice.dismiss();
    this.reset();
    const run = this.#run;
    const still = () => run === this.#run;
    this.phase = 'reading';
    const fail = (why: typeof this.why) => {
      this.phase = 'failed';
      this.why = why;
    };
    let pixels: Pixels;
    try {
      pixels = await this.#pixels(file);
    } catch {
      if (still()) fail('file');
      return;
    }
    if (!still()) return;
    this.raw = this.#picture(pixels.rgba, pixels.width, pixels.height, LONG);
    try {
      const found = await this.#reader.open(pixels, (this.sheet ?? SHEET_W) / SHEET_W);
      if (!still()) return;
      this.found = found;
      if (!found.ok) return fail('sheet');
      let part = await this.#reader.trace(this.#ask());
      if (!still()) return;
      if (!part || drawn(part)) {
        const line = await this.#reader.trace({ ...this.#ask(), drawing: true });
        if (!still()) return;
        // What the reader holds is what it traced last.
        if (line?.shapes.length) [part, this.kind] = [line, guided(line) ? null : 'drawing'];
        else if (part) part = await this.#reader.trace(this.#ask());
        if (!still()) return;
      }
      if (!part?.shapes.length) return fail('part');
      this.traced = part;
      await this.#look(still);
      if (still()) this.phase = 'part';
    } catch {
      if (still()) fail('part');
    }
  }

  #ask(): Ask {
    return { thick: this.kind === 'part' ? (this.thick ?? 0) / this.#late : 0, wider: this.wider, pen: this.kind === 'round' ? PENS[this.pen] / this.#late : null, drawing: this.line };
  }

  /** The picture from straight above, around the part. */
  async #look(still: () => boolean) {
    const b = this.around;
    let [w, h] = [b.maxX - b.minX + 2 * ROOM, b.maxY - b.minY + 2 * ROOM];
    // As wide as the place it is shown in, so it fills it.
    [w, h] = [Math.max(w, h * 1.4), Math.max(h, w / 1.4)];
    const [x, y] = [(b.minX + b.maxX - w) / 2, (b.minY + b.maxY - h) / 2];
    const step = Math.max(w, h) / LONG;
    const [px, py] = [Math.round(w / step), Math.round(h / step)];
    const rgba = await this.#reader.flat(x, y + h, step, px, py);
    if (still()) this.flat = { url: this.#picture(rgba, px, py), x, y, w, h };
  }

  /** Traces it anew after a change of what to look for. False: nothing found that way, all stays. */
  async #again(change: () => void): Promise<boolean> {
    const before = { thick: this.thick, wider: this.wider, pen: this.pen, kind: this.kind };
    const old = this.part;
    if (!old) return false;
    change();
    const run = ++this.#run;
    const still = () => run === this.#run;
    this.busy = true;
    try {
      const part = await this.#reader.trace(this.#ask());
      if (!still()) return true;
      if (!part?.shapes.length) throw new Error('nothing');
      // What was left out stays so, wherever it stands in the list now.
      const gone = [...this.off].map((i) => mid(old.shapes[i]!.edge));
      this.off = new Set(part.shapes.flatMap((s, i) => (i > 0 && gone.some((g) => Math.hypot(g.x - mid(s.edge).x, g.y - mid(s.edge).y) < 4) ? [i] : [])));
      this.traced = part;
      await this.#look(still);
      return true;
    } catch {
      if (!still()) return true;
      Object.assign(this, before);
      // The reader has to stand where the picture does.
      await this.#reader.trace(this.#ask()).catch(() => null);
      return false;
    } finally {
      if (still()) this.busy = false;
    }
  }

  /** After "Ist anders" the same size measured counts for the new outline as well. */
  #refit(across: number | null) {
    if (across !== null) this.measure(across);
  }

  async setThick(mm: number) {
    const across = this.firm ? this.width : null;
    if (await this.#again(() => (this.thick = mm))) this.#refit(across);
  }
  async widen(by: 1 | -1) {
    const across = this.firm ? this.width : null;
    if (!(await this.#again(() => (this.wider += by)))) return;
    this.#passed = new Set();
    this.#refit(across);
  }
  async setPen(pen: Pen) {
    if (pen !== this.pen) await this.#again(() => (this.pen = pen));
  }
  async setKind(kind: Kind) {
    if (kind === this.kind) return;
    // Told what it is, it stays as traced.
    if (kind === 'drawing' && this.line) {
      this.kind = kind;
      return;
    }
    // A size measured on a part is none asked for, and the other way round.
    const line = this.line;
    if (!(await this.#again(() => ([this.kind, this.wider] = [kind, 0])))) {
      notice.show(kind === 'part' ? m().photo.noPart : m().photo.noLine, null, 'warn');
      return;
    }
    this.#passed = new Set();
    if (line === this.line) return;
    [this.firm, this.factor, this.half, this.#odd] = [false, this.#late, true, false];
  }

  /** Overall width as it goes into the sketch (mm); of a round part its diameter. */
  get width(): number {
    return this.read?.found[0]?.w ?? 0;
  }

  /** "160 stimmt". */
  confirm() {
    this.firm = true;
  }
  /** "Ist anders": every size in the same ratio. */
  measure(mm: number) {
    if (!this.part) return;
    const b = boxOf(this.#meant!.shapes[0]!.edge);
    this.factor = mm / (b.maxX - b.minX);
    this.firm = true;
    // Rounded to half mm it would no longer be the size measured.
    const odd = Math.abs(mm / HALF - Math.round(mm / HALF)) > 1e-6;
    if (this.line) this.#odd = odd;
    else if (odd) this.half = false;
  }

  toggle(of: number[]) {
    const all = of.every((i) => !this.off.has(i));
    this.off = new Set([...this.off].filter((i) => !of.includes(i)).concat(all ? of : []));
  }

  /** Back to the start, for another photo. */
  reset() {
    this.#run++;
    this.waiting = null;
    this.#reader.close();
    this.phase = 'start';
    this.why = this.raw = this.found = this.traced = this.flat = this.thick = null;
    this.kind = 'part';
    this.pen = 'ballpoint';
    this.large = this.busy = this.firm = this.mending = this.#odd = false;
    this.wider = 0;
    this.factor = this.#late = 1;
    this.half = true;
    this.off = new Set();
    this.#passed = new Set();
  }

  /** The sketch as it would be taken; null if its sizes do not go together. */
  make(): Sketch | null {
    if (!this.read) return null;
    for (const step of [this.step, FINE]) {
      const r = step === this.step ? this.read : this.fine!;
      try {
        const s = sketchOf(planOf(r.found, this.off, step), this.kind === 'drawing' ? 'all' : this.firm ? 'w' : null);
        if (solve(s).ok) return s;
      } catch {
        // Tried finer, then given up.
      }
    }
    return null;
  }

  /** "In die Skizze": undo brings the old sketch back with its name. */
  use(): boolean {
    const made = this.make();
    if (!made || this.open) return false;
    const { flat, factor, read } = this;
    const before = { origin: origin.sketch, name: sketchOut.name, count: sketchOut.count };
    const after = { origin: null, name: '', count: 1 };
    const apply = (x: typeof before) => {
      origin.sketch = x.origin;
      sketchOut.name = x.name;
      sketchOut.count = x.count;
    };
    const behind = flat && { url: flat.url, x: flat.x * factor + read!.shift.x, y: flat.y * factor + read!.shift.y, w: flat.w * factor, h: flat.h * factor };
    sketch.load(made, { back: () => apply(before), again: () => apply(after) }, behind);
    apply(after);
    sketch.tool = 'select';
    this.reset();
    draw.mode = 'sketch';
    notice.show(m().photo.taken, undoAction(() => sketch.undo()));
    return true;
  }
}

export const photo = new PhotoPart();
