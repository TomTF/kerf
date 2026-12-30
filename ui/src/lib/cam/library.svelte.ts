/**
 * Saved parts: a template with its numbers, or an imported shape, under a name.
 */
import { validContour, type Sketch } from '../sketch/model';
import { onshapeBackend } from '../onshape/backend';
import { validOrigin, type Origin } from '../onshape/link';
import { placesBackend } from '../places/backend';
import { validFile, type Source } from '../places/source';
import { validBent } from '../models/bent-info';
import type { Template, TextOptions } from './types';
import { kept } from '../store/kept';
import { hashText } from './fingerprint';

/** Text part as typed: the options and the font, by file key and by the name stored in it. */
export type TextSource = TextOptions & { font: string | null; fontName?: string };

/**
 * Where a drawn part came from, so it can be opened again in "Zeichnen". Entries saved before
 * this existed have none and stay as they are.
 */
/** `dxf`: from a file, DXF, SVG or STEP (the name is from when there was only the one); `thickness` (mm, null: unknown) says the last only; `at`: where that file lies. */
export type PartSource = { kind: 'sketch'; sketch: Sketch } | { kind: 'text'; text: TextSource } | { kind: 'dxf'; file?: string; thickness?: number | null; at?: Source } | OnshapeSource;

/** `cut`: which face or outline of the part, or which shape of the sketch (Cut in types.ts). */
export interface OnshapeSource {
  kind: 'onshape';
  from: Origin;
  part: string;
  cut: string;
  /** Of the sheet it is for (mm), null if unknown. */
  thickness: number | null;
}

export interface LibraryItem {
  id: number;
  /** Stays the same for good, also in a backup: tells whether a part there is one of these. */
  uid: string;
  name: string;
  template: Template;
  /** ISO date of the last save. */
  saved: string;
  source?: PartSource;
}

/** A template, or a sketch or text whose input was saved with it, can be opened in "Zeichnen"; a part from Onshape is fetched again, unless from a version, which never changes, and a file from its place. */
export function editable(i: Pick<LibraryItem, 'template' | 'source'>): boolean {
  return i.template.kind !== 'custom' || i.source?.kind === 'sketch' || i.source?.kind === 'text' || (i.source?.kind === 'onshape' && onshapeBackend !== null && i.source.from.at.kind === 'w') || (i.source?.kind === 'dxf' && !!i.source.at && placesBackend !== null);
}

const KEY = 'kerf.library';
/** The `uid` of parts deleted here: a backup does not bring them back unasked. */
const GONE_KEY = 'kerf.gone';
const GONE_MAX = 500;

/** The parts in a stored library, here or in a backup. */
export function readItems(text: string | null | undefined): LibraryItem[] {
  try {
    const raw = JSON.parse(text ?? '[]') as unknown;
    if (!Array.isArray(raw)) return [];
    const uids = new Set<string>();
    return raw
      .filter((i): i is LibraryItem => !!i && typeof i.name === 'string' && typeof i.template === 'object' && i.template !== null)
      .map((i, k) => {
        const saved = String(i.saved ?? '');
        // Saved before there was one: the same each time it is read, until it is written.
        let uid = typeof i.uid === 'string' && i.uid ? i.uid : hashText(`${i.name}|${saved}`);
        while (uids.has(uid)) uid += '+';
        uids.add(uid);
        return { ...i, id: k + 1, uid, saved, template: validTemplate(i.template), source: validSource(i.source) };
      });
  } catch {
    return [];
  }
}

export function readGone(text: string | null | undefined): string[] {
  try {
    const raw = JSON.parse(text ?? '[]') as unknown;
    return Array.isArray(raw) ? raw.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** What cannot be read is put aside: the next save must not write over it. */
function whole(): string | null {
  const text = read(KEY);
  try {
    if (text !== null && !Array.isArray(JSON.parse(text))) throw new Error();
  } catch {
    try {
      kept.setItem(`${KEY}-broken`, text!);
    } catch {
      // Full: nothing more can be done for it.
    }
  }
  return text;
}

function read(key: string): string | null {
  try {
    return kept.getItem(key);
  } catch {
    return null;
  }
}

export const newUid = () => Array.from(crypto.getRandomValues(new Uint8Array(9)), (b) => b.toString(36).padStart(2, '0')).join('');

/** Bends that cannot be drawn and points that are none are dropped, the shape stays. */
export function validTemplate(t: Template): Template {
  if (t.kind !== 'custom') return t;
  const { bent, marks, ...plain } = t;
  const points = Array.isArray(marks) && marks.every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite));
  return { ...plain, ...(bent !== undefined && validBent(bent) ? { bent } : {}), ...(points && marks.length ? { marks } : {}) };
}

/** A stored source without the expected shape is dropped; the part itself stays. */
export function validSource(s: unknown): PartSource | undefined {
  if (!s || typeof s !== 'object') return undefined;
  const p = s as PartSource;
  if (p.kind === 'sketch') return validSketch(p.sketch) ? p : undefined;
  if (p.kind === 'text') return validText(p.text) ? p : undefined;
  if (p.kind === 'onshape') return validOrigin(p.from) && typeof p.part === 'string' && typeof p.cut === 'string' && (p.thickness === null || num(p.thickness)) ? p : undefined;
  if (p.kind !== 'dxf' || (p.thickness != null && !num(p.thickness))) return undefined;
  // Without its place it is still a part from a file.
  return p.at === undefined || validFile(p.at) ? p : { ...p, at: undefined };
}

const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const obj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object';

function validSketch(k: unknown): boolean {
  if (!obj(k) || !num(k.next) || !Array.isArray(k.pts) || !Array.isArray(k.ents) || !Array.isArray(k.cons)) return false;
  const pts = k.pts.every((p) => obj(p) && num(p.id) && num(p.x) && num(p.y));
  const ents = k.ents.every(
    (e) =>
      obj(e) &&
      num(e.id) &&
      ((e.kind === 'line' && num(e.a) && num(e.b)) || (e.kind === 'arc' && num(e.c) && num(e.a) && num(e.b)) || (e.kind === 'circle' && num(e.c) && num(e.r)) || (e.kind === 'path' && validContour(e))),
  );
  const cons = k.cons.every((c) => obj(c) && num(c.id) && typeof c.kind === 'string' && num(c.e) && (c.f === undefined || num(c.f)) && (c.value === undefined || num(c.value)));
  return pts && ents && cons;
}

function validText(t: unknown): boolean {
  if (!obj(t) || typeof t.text !== 'string' || (t.mode !== 'letters' && t.mode !== 'plate')) return false;
  if (!['height', 'spacing', 'margin', 'radius', 'bridge'].every((k) => num(t[k]))) return false;
  return (t.font === null || typeof t.font === 'string') && (t.fontName === undefined || typeof t.fontName === 'string');
}

/** What a save did; `failed`: storage is full (or blocked), nothing was changed. */
export type Saved = 'saved' | 'replaced' | 'failed';

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

class Library {
  items = $state<LibraryItem[]>(readItems(whole()));
  gone = readGone(read(GONE_KEY));
  #nextId = this.items.length + 1;

  /** Writes the library; false if storage refused (full, private mode). */
  #store(): boolean {
    try {
      kept.setItem(KEY, JSON.stringify(this.items));
      return true;
    } catch {
      return false;
    }
  }

  /** Applies `change` and stores; if storage refuses, the change is taken back. */
  #commit(change: () => void): boolean {
    const before = $state.snapshot(this.items) as LibraryItem[];
    change();
    this.items.sort((a, b) => a.name.localeCompare(b.name, 'de'));
    if (this.#store()) return true;
    this.items = before;
    return false;
  }

  /** Saves under `name`; an item with the same name is replaced (ask first: see `taken`). */
  save(name: string, template: Template, source?: PartSource): Saved {
    const saved = new Date().toISOString();
    const old = this.taken(name);
    const ok = this.#commit(() => {
      if (old) Object.assign(old, { name, template, source, saved });
      else this.items.push({ id: this.#nextId++, uid: newUid(), name, template, saved, source });
    });
    return !ok ? 'failed' : old ? 'replaced' : 'saved';
  }

  /** Saves as a new item, numbering the name if it is taken ("Halter 2"); null if storage refused. */
  add(name: string, template: Template, source?: PartSource): LibraryItem | null {
    const free = this.freeName(name);
    return this.save(free, template, source) === 'failed' ? null : (this.taken(free) ?? null);
  }

  /**
   * Overwrites item `id`, which may get a new name; `taken` if another item has that name (it
   * is never removed without asking). Saves by name when the item was deleted meanwhile.
   */
  replace(id: number, name: string, template: Template, source?: PartSource): Saved | 'taken' {
    const it = this.get(id);
    if (!it) return this.save(name, template, source);
    if (this.taken(name, id)) return 'taken';
    return this.#commit(() => Object.assign(it, { name, template, source, saved: new Date().toISOString() })) ? 'replaced' : 'failed';
  }

  /** The item a save under `name` would overwrite, other than item `except`. */
  taken(name: string, except?: number): LibraryItem | undefined {
    return this.items.find((i) => i.id !== except && same(i.name, name));
  }

  /** `name`, or the next free number: "Halter" → "Halter 2", "Halter 2" → "Halter 3". */
  freeName(name: string): string {
    if (!this.has(name)) return name;
    const m = /^(.*\S)\s+(\d+)$/.exec(name);
    const base = m ? m[1]! : name;
    for (let k = m ? Number(m[2]) + 1 : 2; ; k++) if (!this.has(`${base} ${k}`)) return `${base} ${k}`;
  }

  get(id: number): LibraryItem | undefined {
    return this.items.find((i) => i.id === id);
  }

  has(name: string): boolean {
    return !!this.taken(name);
  }

  /** Removes the item; returns it with its place, for undo. */
  remove(id: number): { item: LibraryItem; index: number } | null {
    const index = this.items.findIndex((i) => i.id === id);
    if (index < 0) return null;
    const item = $state.snapshot(this.items[index]!);
    this.items.splice(index, 1);
    this.#store();
    this.#setGone([...this.gone, item.uid]);
    return { item, index };
  }

  #setGone(uids: string[]) {
    this.gone = uids.slice(-GONE_MAX);
    try {
      kept.setItem(GONE_KEY, JSON.stringify(this.gone));
    } catch {
      // Full: a backup offers it as missing then, which does no harm.
    }
  }

  /** Parts from a backup, each as it was there; false if they did not fit. A taken name gets a number. */
  bring(items: Omit<LibraryItem, 'id'>[]): boolean {
    const ok = this.#commit(() => {
      for (const i of items) this.items.push({ ...i, name: this.freeName(i.name), id: this.#nextId++ });
    });
    if (ok) this.#setGone(this.gone.filter((u) => !items.some((i) => i.uid === u)));
    return ok;
  }

  /** Undo of `bring`: they go again, and those deleted before stay deleted. */
  unbring(uids: string[], gone: string[]) {
    this.#commit(() => (this.items = this.items.filter((i) => !uids.includes(i.uid))));
    this.#setGone(gone);
  }

  restore(r: { item: LibraryItem; index: number }) {
    if (this.items.some((i) => i.id === r.item.id)) return;
    this.items.splice(Math.min(r.index, this.items.length), 0, r.item);
    this.#store();
    this.#setGone(this.gone.filter((u) => u !== r.item.uid));
  }
}

export const library = new Library();
