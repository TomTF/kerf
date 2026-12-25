/**
 * The 3D model that is open, wherever it came from (from.ts): its parts and sketches, what of each is cut, which are ticked and
 * how many of them. Kept when it is fetched again, as far as it is still there.
 */
import type { Cut, StudioPart, StudioSketch } from '../cam/types';
import { m } from '../i18n/i18n.svelte';
import { notice } from '../notice.svelte';
import { bending } from './bending.svelte';
import { nameOf, sameModel, type From } from './from';
import { onceEach, sameSheet } from './names';

export type Page = 'parts' | 'sketches';

/** The parts or the sketches of a model. A STEP file has no sketches. */
export interface Fetched {
  parts?: StudioPart[];
  sketches?: StudioSketch[];
}

/** A part or a sketch. */
export interface Item {
  /** The one its source gave it; `sketch:` before that of a sketch, so it is never the one of a part. */
  id: string;
  name: string;
  part: StudioPart | null;
  sketch: StudioSketch | null;
  /** What of it is cut; empty: nothing can be. */
  cuts: Cut[];
}

/** What a library entry wants from it. */
export interface Wanted {
  id: string;
  cut: string;
  name: string;
}

/** The part of a library entry, or what was cut of a part, is not there any more. */
export interface Lost {
  name: string;
  what: 'part' | 'cut';
}

const SKETCH = 'sketch:';
export const pageOf = (id: string): Page => (id.startsWith(SKETCH) ? 'sketches' : 'parts');
export const isFace = (c: Cut) => c.key.startsWith('face:');
export const isView = (c: Cut) => c.key.startsWith('view:');
export const isUnfold = (c: Cut) => c.key === 'unfold';

const shapesOf = (s: StudioSketch): Cut[] => (s.unread ? [] : s.parts.map((p, i) => ({ key: `${SKETCH}${i}`, side: null, shape: p.shape, thickness: null, depth: null })));

/** A bent sheet as it is laid flat now; with the estimate where that does not go. */
export const laid = (p: StudioPart, c: Cut): Cut => (isUnfold(c) && p.bent ? (bending.lay(c, p.bent) ?? c) : c);

export class ModelParts {
  from = $state.raw<From | null>(null);
  /** Zeichnen › Datei shows it. */
  open = $state(false);
  /** Whoever is still fetching something else stops when an earlier model comes back. */
  readonly interrupts: (() => void)[] = [];
  /** Null as long as they were not asked for. */
  parts = $state.raw<StudioPart[] | null>(null);
  sketches = $state.raw<StudioSketch[] | null>(null);
  page = $state<Page>('parts');
  /** How many of each; not in it: not ticked. */
  counts = $state<Record<string, number>>({});
  /** The keys of the cuts where the operator chose them. */
  #chosen = $state<Record<string, string[]>>({});
  #shown = $state<Record<Page, string | null>>({ parts: null, sketches: null });
  lost = $state<Lost | null>(null);
  /** The operator ticked or chose something that is neither on the sheet nor in the library yet. */
  touched = false;

  readonly items = $derived.by((): Item[] => {
    const parts = this.parts ?? [];
    const sketches = this.sketches ?? [];
    const names = onceEach([...parts, ...sketches].map((x) => x.name));
    return [
      ...parts.map((part, i) => ({ id: part.id, name: names[i]!, part, sketch: null, cuts: this.#cutsOf(part) })),
      ...sketches.map((sketch, i) => ({ id: SKETCH + sketch.id, name: names[parts.length + i]!, part: null, sketch, cuts: shapesOf(sketch) })),
    ];
  });
  readonly flat = $derived(this.items.filter((i) => i.part && i.part.kind !== 'solid'));
  readonly solid = $derived(this.items.filter((i) => i.part?.kind === 'solid'));
  readonly drawn = $derived(this.items.filter((i) => i.sketch));
  readonly ticked = $derived(this.items.filter((i) => this.counts[i.id] && i.cuts.length));
  /** How many parts that makes on the sheet. */
  readonly pieces = $derived(this.ticked.reduce((n, i) => n + this.counts[i.id]! * i.cuts.length, 0));
  /** The one seen at the right. */
  readonly shown = $derived.by((): Item | null => {
    const list = this.page === 'parts' ? [...this.flat, ...this.solid] : this.drawn;
    return list.find((i) => i.id === this.#shown[this.page]) ?? list.find((i) => i.cuts.length) ?? list[0] ?? null;
  });

  #cutsOf(p: StudioPart): Cut[] {
    const keys = this.#chosen[p.id] ?? (p.proposed ? [p.proposed] : []);
    return p.cuts.filter((c) => keys.includes(c.key)).map((c) => laid(p, c));
  }

  show(id: string) {
    this.#shown[pageOf(id)] = id;
  }
  /** `n` pieces of it, 0: none. */
  count(id: string, n: number) {
    this.touched = true;
    if (n > 0) this.counts[id] = n;
    else delete this.counts[id];
  }
  choose(id: string, keys: string[]) {
    this.touched = true;
    this.#chosen[id] = keys;
  }

  /** All of it as it is now; calling the answer brings it back. */
  #keep(): () => void {
    const { from, parts, sketches, page } = this;
    const [counts, chosen, shown] = [$state.snapshot(this.counts), $state.snapshot(this.#chosen), $state.snapshot(this.#shown)];
    return () => {
      [this.from, this.parts, this.sketches, this.page, this.counts, this.#chosen, this.#shown, this.lost, this.touched] = [from, parts, sketches, page, counts, chosen, shown, null, true];
    };
  }

  /**
   * Takes what was fetched and shows it. Another model that was open is gone then, but what was
   * ticked in it can come back.
   */
  present(from: From, fetched: Fetched, sheet: number, wanted?: Wanted) {
    const left = this.from && !sameModel(from, this.from) ? this.#leave() : null;
    this.take(from, fetched, sheet, wanted);
    this.open = true;
    left?.();
  }

  /** A drawing takes the place of a model from a file. */
  leave() {
    const left = this.#leave();
    this.close();
    left?.();
  }

  /** Says, once it is called, what is not ticked any more; null if nothing the operator ticked. */
  #leave(): (() => void) | null {
    if (!this.from || !this.touched || !this.pieces) return null;
    const text = m().models.left(this.pieces, nameOf(this.from));
    const back = this.#keep();
    const run = () => {
      for (const stop of this.interrupts) stop();
      back();
      this.open = true;
    };
    return () => notice.show(text, { label: m().models.getBack, run });
  }

  close() {
    this.open = false;
    this.from = this.parts = this.sketches = this.lost = null;
    this.counts = {};
    this.#chosen = {};
    this.#shown = { parts: null, sketches: null };
    this.page = 'parts';
    this.touched = false;
  }

  /**
   * Takes what was fetched. Ticked are at first the flat parts for the sheet `sheet` mm thick,
   * or only `wanted`. Of one that was open already all stays that is still there.
   */
  take(from: From, { parts, sketches }: Fetched, sheet: number, wanted?: Wanted) {
    const page: Page = parts ? 'parts' : 'sketches';
    if (!this.from || !sameModel(from, this.from)) this.close();
    const before = new Map(this.items.map((i) => [i.id, i]));
    this.from = from;
    this.page = page;
    this.lost = null;
    if (parts) this.parts = parts;
    if (sketches) this.sketches = sketches;
    if (wanted) return this.#only(wanted);
    for (const p of parts ?? []) {
      const thick = p.cuts[0]?.thickness;
      if (!before.has(p.id) && p.kind !== 'solid' && thick != null && sameSheet(thick, sheet)) this.counts[p.id] = 1;
    }
    for (const was of before.values()) {
      if (pageOf(was.id) !== page) continue;
      const now = this.items.find((i) => i.id === was.id);
      // Something else in its place would be cut unseen: ticked anew by the operator.
      const same = now && was.cuts.every((c) => now.cuts.some((x) => x.key === c.key));
      if (same) continue;
      if (this.counts[was.id]) this.lost = { name: was.name, what: now ? 'cut' : 'part' };
      delete this.counts[was.id];
      delete this.#chosen[was.id];
    }
  }

  #only({ id, cut, name }: Wanted) {
    this.counts = {};
    const item = this.items.find((i) => i.id === id);
    if (item?.part?.cuts.some((c) => c.key === cut)) this.#chosen[id] = [cut];
    if (item) this.show(id);
    if (item && this.items.find((i) => i.id === id)!.cuts.some((c) => c.key === cut)) this.counts[id] = 1;
    else this.lost = { name, what: item ? 'cut' : 'part' };
  }
}

export const model = new ModelParts();
