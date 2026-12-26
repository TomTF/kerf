/**
 * Going through sizes one after the other: the drawing shows which one is meant, the keypad
 * stands open beside it. "Prüfen" takes those that came from a photo.
 */
import { sketch } from './sketch.svelte';
import { unchecked, type Size } from './sizes';

export class Walk {
  #on = $state(false);
  #total = $state(0);
  #skipped = $state<string[]>([]);
  /** What is still to come, the size asked for first. */
  rest = $derived<Size[]>(this.#on ? unchecked(sketch.s).filter((z) => !this.#skipped.includes(z.key)) : []);
  at = $derived<Size | null>(this.rest[0] ?? null);
  total = $derived(Math.max(this.#total, this.rest.length));
  number = $derived(this.total - this.rest.length + 1);

  start() {
    this.#skipped = [];
    this.#on = true;
    this.#total = this.rest.length;
  }

  stop() {
    this.#on = false;
    sketch.pick([]);
  }

  /** The operator went elsewhere: what they chose stays chosen. */
  leave() {
    this.#on = false;
  }

  /** Lights up the elements the size belongs to. */
  show() {
    if (!this.at) return;
    sketch.tool = 'select';
    sketch.pick([]);
    sketch.sel = [...this.at.ids];
  }

  skip() {
    if (this.at) this.#skipped = [...this.#skipped, this.at.key];
    this.#end();
  }

  /** "14 stimmt". */
  confirm() {
    if (this.at) sketch.confirm(this.at.key);
    this.#end();
  }

  /** The size as typed; false when it contradicts another one. */
  enter(v: number): boolean {
    const z = this.at;
    if (!z || !put(z, v)) return false;
    this.#end();
    return true;
  }

  #end() {
    if (!this.rest.length) this.stop();
  }
}

/** Gives a size of the sketch the value `v`. */
export function put(z: Size, v: number): boolean {
  const [e, f] = z.ids as [number, number];
  const pat = z.pat ?? 0;
  switch (z.field) {
    case 'length':
      return sketch.setSize(e, 'length', v);
    case 'diameter':
      return sketch.setSize(e, 'radius', v / 2);
    case 'radius':
      return sketch.setSize(e, 'radius', v);
    case 'slope':
    case 'sweep':
      return sketch.setAngle(e, undefined, v);
    case 'between':
      return sketch.setAngle(e, f, v);
    case 'distance':
      return sketch.setDistance(e, f, v);
    case 'd':
      return sketch.setCircle(pat, { d: v });
    case 'step':
    case 'dx':
    case 'dy':
      return sketch.setPattern(pat, { [z.field]: v });
    default:
      sketch.setExtent({ w: v });
      return true;
  }
}

export const walk = new Walk();
