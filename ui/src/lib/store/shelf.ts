/**
 * Many items of one kind that are not needed all the time: the jobs that were cut (`history`) and
 * the G-code of those from a file (`programs`). Files in the app, the database of the browser
 * otherwise, and only for this visit where there is neither.
 */
import { invoke } from '@tauri-apps/api/core';
import { isTauri } from '../in-app';

export type ShelfName = 'history' | 'programs';

export interface Shelf {
  all(): Promise<Record<string, string>>;
  read(name: string): Promise<string | null>;
  write(name: string, value: string): Promise<void>;
  remove(name: string): Promise<void>;
}

const files = (shelf: ShelfName): Shelf => ({
  all: async () => (await invoke<{ items: Record<string, string> }>('store_load', { shelf })).items,
  read: (name) => invoke('store_read', { shelf, name }),
  write: (name, value) => invoke('store_write', { shelf, name, value }),
  remove: (name) => invoke('store_remove', { shelf, name }),
});

const done = <T>(r: IDBRequest<T>) =>
  new Promise<T>((ok, no) => {
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error ?? new Error('IndexedDB'));
  });

let opened: Promise<IDBDatabase> | null = null;
function database(): Promise<IDBDatabase> {
  if (opened) return opened;
  const r = indexedDB.open('kerf', 1);
  r.onupgradeneeded = () => {
    for (const s of ['history', 'programs']) r.result.createObjectStore(s);
  };
  return (opened = done(r));
}

const browser = (shelf: ShelfName): Shelf => {
  const store = async (mode: IDBTransactionMode) => (await database()).transaction(shelf, mode).objectStore(shelf);
  return {
    async all() {
      const s = await store('readonly');
      const [keys, values] = await Promise.all([done(s.getAllKeys()), done(s.getAll() as IDBRequest<string[]>)]);
      return Object.fromEntries(keys.map((k, i) => [String(k), values[i]!]));
    },
    read: async (name) => (await done((await store('readonly')).get(name) as IDBRequest<string | undefined>)) ?? null,
    write: async (name, value) => void (await done((await store('readwrite')).put(value, name))),
    remove: async (name) => void (await done((await store('readwrite')).delete(name))),
  };
};

export function memory(): Shelf {
  const items = new Map<string, string>();
  return {
    all: async () => Object.fromEntries(items),
    read: async (name) => items.get(name) ?? null,
    write: async (name, value) => void items.set(name, value),
    remove: async (name) => void items.delete(name),
  };
}

const make = (shelf: ShelfName) => (isTauri ? files(shelf) : typeof indexedDB === 'undefined' ? memory() : browser(shelf));
export const shelves: Record<ShelfName, Shelf> = { history: make('history'), programs: make('programs') };
