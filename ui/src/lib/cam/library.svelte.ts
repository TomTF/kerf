/**
 * Saved parts: a template with its numbers, or an imported shape, under a name. Kept in
 * localStorage for now (later a file in the app's data folder).
 */
import type { Template } from './types';

export interface LibraryItem {
  id: number;
  name: string;
  template: Template;
  /** ISO date of the last save. */
  saved: string;
}

const KEY = 'kerf.library';

function read(): LibraryItem[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown;
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((i): i is LibraryItem => !!i && typeof i.name === 'string' && typeof i.template === 'object' && i.template !== null)
      .map((i, k) => ({ ...i, id: k + 1, saved: String(i.saved ?? '') }));
  } catch {
    return [];
  }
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

  /** Saves under `name`; an item with the same name is replaced. Returns true if it replaced one. */
  save(name: string, template: Template): boolean {
    const saved = new Date().toISOString();
    const old = this.items.find((i) => i.name.toLowerCase() === name.toLowerCase());
    if (old) {
      old.template = template;
      old.saved = saved;
    } else {
      this.items.push({ id: this.#nextId++, name, template, saved });
      this.items.sort((a, b) => a.name.localeCompare(b.name, 'de'));
    }
    this.#store();
    return !!old;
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
