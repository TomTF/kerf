/**
 * Saved parts: a template with its numbers, or an imported shape, under a name. Kept in
 * localStorage for now (later a file in the app's data folder).
 */
import type { Sketch } from '../sketch/model';
import type { Template, TextOptions } from './types';

/** Text part as typed: the options and the font, by file key and by the name stored in it. */
export type TextSource = TextOptions & { font: string | null; fontName?: string };

/**
 * Where a drawn part came from, so it can be opened again in "Zeichnen". Entries saved before
 * this existed have none and stay as they are.
 */
export type PartSource = { kind: 'sketch'; sketch: Sketch } | { kind: 'text'; text: TextSource } | { kind: 'dxf'; file?: string };

export interface LibraryItem {
  id: number;
  name: string;
  template: Template;
  /** ISO date of the last save. */
  saved: string;
  source?: PartSource;
}

/** A template, or a sketch or text whose input was saved with it, can be opened in "Zeichnen". */
export function editable(i: LibraryItem): boolean {
  return i.template.kind !== 'custom' || i.source?.kind === 'sketch' || i.source?.kind === 'text';
}

const KEY = 'kerf.library';

function read(): LibraryItem[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown;
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((i): i is LibraryItem => !!i && typeof i.name === 'string' && typeof i.template === 'object' && i.template !== null)
      .map((i, k) => ({ ...i, id: k + 1, saved: String(i.saved ?? ''), source: validSource(i.source) }));
  } catch {
    return [];
  }
}

/** A stored source without the expected shape is dropped; the part itself stays. */
function validSource(s: unknown): PartSource | undefined {
  if (!s || typeof s !== 'object') return undefined;
  const p = s as PartSource;
  if (p.kind === 'sketch') return p.sketch && Array.isArray(p.sketch.pts) && Array.isArray(p.sketch.ents) && Array.isArray(p.sketch.cons) ? p : undefined;
  if (p.kind === 'text') return p.text && typeof p.text.text === 'string' ? p : undefined;
  return p.kind === 'dxf' ? p : undefined;
}

class Library {
  items = $state<LibraryItem[]>(read());
  #nextId = this.items.length + 1;

  #store() {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.items));
    } catch {
      // Private mode or full: the library is just not kept.
    }
  }

  #sort() {
    this.items.sort((a, b) => a.name.localeCompare(b.name, 'de'));
  }

  /** Saves under `name`; an item with the same name is replaced. Returns true if it replaced one. */
  save(name: string, template: Template, source?: PartSource): boolean {
    const saved = new Date().toISOString();
    const old = this.items.find((i) => i.name.toLowerCase() === name.toLowerCase());
    if (old) {
      old.template = template;
      old.source = source;
      old.saved = saved;
    } else {
      this.items.push({ id: this.#nextId++, name, template, saved, source });
      this.#sort();
    }
    this.#store();
    return !!old;
  }

  /** Saves as a new item, numbering the name if it is taken ("Halter 2"). */
  add(name: string, template: Template, source?: PartSource): LibraryItem {
    const free = this.freeName(name);
    this.save(free, template, source);
    return this.items.find((i) => i.name === free)!;
  }

  /**
   * Overwrites item `id`; it may get a new name, and another item already under that name goes.
   * Saves by name when the item was deleted meanwhile.
   */
  replace(id: number, name: string, template: Template, source?: PartSource) {
    if (!this.get(id)) {
      this.save(name, template, source);
      return;
    }
    this.items = this.items.filter((i) => i.id === id || i.name.toLowerCase() !== name.toLowerCase());
    const it = this.get(id)!;
    it.name = name;
    it.template = template;
    it.source = source;
    it.saved = new Date().toISOString();
    this.#sort();
    this.#store();
  }

  /** `name`, or with the first free number appended. */
  freeName(name: string): string {
    if (!this.has(name)) return name;
    for (let k = 2; ; k++) if (!this.has(`${name} ${k}`)) return `${name} ${k}`;
  }

  get(id: number): LibraryItem | undefined {
    return this.items.find((i) => i.id === id);
  }

  has(name: string): boolean {
    return this.items.some((i) => i.name.toLowerCase() === name.toLowerCase());
  }

  /** Removes the item; returns it with its place, for undo. */
  remove(id: number): { item: LibraryItem; index: number } | null {
    const index = this.items.findIndex((i) => i.id === id);
    if (index < 0) return null;
    const item = $state.snapshot(this.items[index]!);
    this.items.splice(index, 1);
    this.#store();
    return { item, index };
  }

  restore(r: { item: LibraryItem; index: number }) {
    if (this.items.some((i) => i.id === r.item.id)) return;
    this.items.splice(Math.min(r.index, this.items.length), 0, r.item);
    this.#store();
  }
}

export const library = new Library();
