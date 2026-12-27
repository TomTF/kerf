/**
 * What the operator made and set, by its key. In the app it lies in files (src-tauri/src/store.rs)
 * and is read once before anything else loads (`hydrate`, main.ts), so the stores read it at once as
 * they do from the storage of a browser, which is all there is in the web demo.
 *
 * In the app every change also goes to the browser storage, with a mark until its file is written:
 * should Kerf be stopped before that, the next start takes it from there.
 */
import { invoke } from '@tauri-apps/api/core';
import { isTauri } from '../in-app';

interface Loaded {
  items: Record<string, string>;
  /** Damaged, and nothing to go back to. */
  broken: string[];
  /** Damaged: the state before was taken. */
  older: string[];
  /** The files hold everything already. */
  moved: boolean;
}

/** What went wrong with the files at the start, told once the app stands (backup.svelte.ts). */
export interface Trouble {
  /** The files cannot be used: Kerf goes on with the storage of the window. */
  failed: string | null;
  broken: string[];
  older: string[];
}

/** The keys changed since their file was written. */
const MARK = 'kerf.unwritten';
/** Changes in a row (dragging a part) become one write. */
const WAIT_MS = 400;

const local = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  /** False when it did not fit. */
  set(key: string, value: string | null): boolean {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
      return true;
    } catch {
      return false;
    }
  },
};

/** `send` calls the app core; another one in tests. */
export class Kept {
  /** Null: the storage of the browser is all there is. */
  #files: Map<string, string> | null = null;
  #unwritten = new Set<string>();
  #timer: ReturnType<typeof setTimeout> | undefined;
  #writing: Promise<void> | null = null;
  #send: typeof invoke;
  trouble: Trouble = { failed: null, broken: [], older: [] };
  /** Called when a file could not be written; the change waits for the next one. */
  onfail: (why: string) => void = () => {};

  constructor(send: typeof invoke = invoke) {
    this.#send = send;
  }

  /** Reads the files; the first time what lies in the storage of the window goes there. */
  async hydrate() {
    const marked = new Set((local.get(MARK) ?? '').split(' ').filter(Boolean));
    try {
      const l = await this.#send<Loaded>('store_load', { shelf: 'data' });
      const items = new Map(Object.entries(l.items));
      if (!l.moved) {
        const here = Object.fromEntries(this.#local().map((k) => [k, local.get(k)!]));
        await this.#send('store_adopt', { items: here });
        for (const [k, v] of Object.entries(here)) items.set(k, v);
        marked.clear();
      }
      const lost = (k: string) => {
        const v = local.get(k);
        if (v !== null) items.set(k, v);
        return v === null;
      };
      this.trouble = { failed: null, broken: l.broken.filter(lost), older: l.older.filter(lost) };
      // A damaged one that was still in the window is written again.
      for (const k of [...l.broken, ...l.older]) if (items.has(k)) this.#unwritten.add(k);
      for (const k of marked) {
        const v = local.get(k);
        if (v === null) items.delete(k);
        else items.set(k, v);
        this.#unwritten.add(k);
      }
      this.#files = items;
      this.#mark();
      if (this.#unwritten.size) void this.settled();
    } catch (e) {
      // Everything goes on in the window, marked, so the files get it once they can be used.
      this.trouble = { failed: String(e), broken: [], older: [] };
      this.#unwritten = marked;
    }
  }

  getItem(key: string): string | null {
    return this.#files ? (this.#files.get(key) ?? null) : localStorage.getItem(key);
  }

  /** Throws only without files, when the storage of the browser is full. */
  setItem(key: string, value: string) {
    this.#put(key, value);
  }

  removeItem(key: string) {
    this.#put(key, null);
  }

  /** All keys there are, of Kerf. */
  keys(): string[] {
    return (this.#files ? [...this.#files.keys()] : this.#local()).filter((k) => k !== MARK);
  }

  #local(): string[] {
    try {
      return Object.keys(localStorage).filter((k) => k.startsWith('kerf.') && k !== MARK);
    } catch {
      return [];
    }
  }

  #put(key: string, value: string | null) {
    if (!this.#files) {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
      if (this.trouble.failed !== null) this.#note(key);
      return;
    }
    if ((this.#files.get(key) ?? null) === value) return;
    if (value === null) this.#files.delete(key);
    else this.#files.set(key, value);
    // Marked first: stopped in between, the old value there is only written once more.
    this.#note(key);
    if (!local.set(key, value)) {
      // Too much for the window: no old value may stand there either. The file alone counts.
      local.set(key, null);
      this.#mark((k) => k !== key);
    }
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => void this.settled(), WAIT_MS);
  }

  #note(key: string) {
    if (this.#unwritten.has(key)) return;
    this.#unwritten.add(key);
    this.#mark();
  }

  #mark(which: (key: string) => boolean = () => true) {
    const keys = [...this.#unwritten].filter(which);
    local.set(MARK, keys.length ? keys.join(' ') : null);
  }

  /** Writes what is not in the files yet; done when it is. */
  settled(): Promise<void> {
    clearTimeout(this.#timer);
    this.#writing ??= this.#write().finally(() => (this.#writing = null));
    return this.#writing;
  }

  async #write() {
    const files = this.#files;
    if (!files) return;
    for (let key; (key = [...this.#unwritten][0]) !== undefined; ) {
      const value = files.get(key) ?? null;
      try {
        if (value === null) await this.#send('store_remove', { shelf: 'data', name: key });
        else await this.#send('store_write', { shelf: 'data', name: key, value });
      } catch (e) {
        this.onfail(String(e));
        return;
      }
      // Changed again meanwhile: once more.
      if ((files.get(key) ?? null) !== value) continue;
      this.#unwritten.delete(key);
      this.#mark();
    }
  }
}

export const kept = new Kept();

/** Before the stores load. In a browser there is nothing to do. */
export const hydrate = () => (isTauri ? kept.hydrate() : Promise.resolve());
