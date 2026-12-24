/**
 * Parts from Onshape: the key as far as the UI knows it, the way from the documents to a Part
 * Studio, and what was fetched last. An account has a limited number of calls a year, so nothing
 * is asked for that nobody wants to see, and lists are kept until "Aktualisieren".
 */
import { drawing, openStudio } from '../cam/file.svelte';
import { plate } from '../cam/plate.svelte';
import { failureOf, onshapeBackend, type Answer, type Doc, type DocState, type Failure, type OnshapeBackend, type Tab } from './backend';
import { called, obj, parseLink, validOrigin, type Origin } from './link';

const KEY = 'kerf.onshape';
/** Calls a year with a free account (December 2026). */
export const FREE_CALLS = 2500;
const RECENT = 4;

interface Saved {
  used: { year: number; n: number };
  recent: Origin[];
}


/** What was saved, each part only if it is what it should be. */
export function readSaved(text: string | null): Saved {
  let o: Record<string, unknown> = {};
  try {
    o = obj(JSON.parse(text ?? 'null'));
  } catch {
    // Damaged: from the start again.
  }
  const used = obj(o.used);
  const ok = Number.isInteger(used.year) && Number.isInteger(used.n) && (used.n as number) >= 0;
  return {
    used: ok ? { year: used.year as number, n: used.n as number } : { year: 0, n: 0 },
    recent: Array.isArray(o.recent) ? o.recent.filter(validOrigin).slice(0, RECENT) : [],
  };
}

function storage(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

/** What is being waited for. */
export type Busy = 'connect' | 'documents' | 'more' | 'tabs' | 'studio';

/** The one part wanted from a Part Studio, by a library entry. */
export interface Wanted {
  id: string;
  name: string;
}

export class OnshapeParts {
  readonly available: boolean;
  #core: OnshapeBackend | null;
  #s = $state<Saved>(readSaved(null));
  /** Last characters of the stored key; null without one, undefined until the credential store answered. */
  hint = $state<string | null | undefined>(undefined);
  /** Zeichnen › Datei shows the way to Onshape instead of the open drawing. */
  open = $state(false);
  busy = $state<Busy | null>(null);
  failure = $state<Failure | null>(null);
  /** Onshape turned the stored key down: Einstellungen ask for a new one. */
  refused = $state<'key' | 'access' | null>(null);
  /** The part from the library is not in the Part Studio any more. */
  lost = $state<string | null>(null);
  /** A Part Studio without a flat part: its name, and why each is none. */
  nothing = $state<{ name: string; why: string[] } | null>(null);
  /** A link led to a tab that is no Part Studio. */
  otherTab = $state(false);
  found = $state<{ find: string; documents: Doc[]; more: boolean } | null>(null);
  /** The document whose Part Studios are to choose from. */
  document = $state<{ id: string; name: string; at: DocState; tabs: Tab[] } | null>(null);
  /** The last question, to ask it again. */
  #last: (() => Promise<void>) | null = null;
  /** Counts the questions: the answer to one called off is not shown. */
  #asked = 0;

  constructor(core: OnshapeBackend | null = onshapeBackend) {
    this.#core = core;
    this.available = core !== null;
    if (core) this.#s = readSaved(storage());
  }

  get recent(): Origin[] {
    return this.#s.recent;
  }
  /** Calls this year, as far as this device made them. */
  used(now = new Date()): number {
    return this.#s.used.year === now.getFullYear() ? this.#s.used.n : 0;
  }

  #save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.#s));
    } catch {
      // Only the count and the last ones are lost.
    }
  }

  async #run<T>(what: Busy, call: (core: OnshapeBackend) => Promise<Answer<T>>): Promise<T | null> {
    if (!this.#core) return null;
    const mine = ++this.#asked;
    this.busy = what;
    this.clear();
    try {
      const a = await call(this.#core);
      // Counted there even if nobody waits for it any more.
      this.#s.used = { year: new Date().getFullYear(), n: this.used() + a.calls };
      this.#save();
      if (mine !== this.#asked) return null;
      this.refused = null;
      return a.value;
    } catch (e) {
      if (mine !== this.#asked) return null;
      const f = failureOf(e);
      this.failure = f;
      if (what !== 'connect' && (f.kind === 'key' || f.kind === 'access')) this.refused = f.kind;
      return null;
    } finally {
      if (mine === this.#asked) this.busy = null;
    }
  }

  /** Takes back what the last question had to say. */
  clear() {
    this.failure = null;
    this.nothing = null;
    this.otherTab = false;
    this.lost = null;
  }

  /** Asks the last question again, or starts with the documents. */
  async retry() {
    this.clear();
    await this.look();
    if (this.hint) await (this.#last ?? (() => this.documents('')))();
  }

  stop() {
    this.#asked++;
    this.busy = null;
  }

  /** Shows the way to Onshape; the documents are asked for the first time only. */
  show() {
    this.clear();
    this.#last = null;
    this.open = true;
    void this.look().then(() => {
      if (this.hint && !this.found && !this.document && !this.busy) void this.documents('');
    });
  }

  /** Is there a key? Asks this computer only. */
  async look() {
    if (!this.#core || this.hint !== undefined) return;
    try {
      this.hint = await this.#core.key();
    } catch (e) {
      // Not the same as no key: asked again next time.
      this.failure = failureOf(e);
    }
  }

  /** With a new key: on with what the old one, or none, could not fetch. */
  goOn() {
    if (!this.#last) return this.show();
    this.open = true;
    void this.retry();
  }

  async connect(access: string, secret: string): Promise<boolean> {
    const page = await this.#run('connect', (c) => c.connect(access, secret));
    if (!page) return false;
    this.found = { find: '', ...page };
    this.document = null;
    this.hint = access.trim().slice(-4);
    return true;
  }

  /** Removes the key, and with it the names of what was fetched. */
  async forget() {
    this.stop();
    this.clear();
    try {
      await this.#core?.forget();
      this.hint = this.refused = this.#last = null;
      this.found = this.document = null;
      this.#s.recent = [];
      this.#save();
    } catch (e) {
      this.failure = failureOf(e);
    }
  }

  async documents(find: string) {
    this.#last = () => this.documents(find);
    this.document = null;
    const page = await this.#run('documents', (c) => c.documents(find, 0));
    if (page) this.found = { find: find.trim(), ...page };
  }

  async more() {
    const f = this.found;
    if (!f) return;
    this.#last = () => this.more();
    const from = f.documents.length;
    const page = await this.#run('more', (c) => c.documents(f.find, from));
    if (!page) return;
    // Changed meanwhile, a document can come twice.
    const fresh = page.documents.filter((d) => !f.documents.some((x) => x.id === d.id));
    this.found = { find: f.find, documents: [...f.documents, ...fresh], more: page.more && fresh.length > 0 };
  }

  /** What stands in the field: a link, or a name to look for. */
  async search(text: string) {
    const link = parseLink(text);
    if (!link) return this.documents(text);
    const known = this.found?.documents.find((d) => d.id === link.document);
    await this.#tabs(link.document, known?.name ?? '', link.at, link.tab);
  }

  openDocument(d: Doc) {
    return this.#tabs(d.id, d.name, { kind: 'w', id: d.workspace }, null);
  }

  async #tabs(id: string, name: string, at: DocState | null, tab: string | null) {
    this.#last = () => this.#tabs(id, name, at, tab);
    const r = await this.#run('tabs', (c) => c.tabs(id, at));
    if (!r) return;
    const title = r.document ?? name;
    const wanted = tab === null ? (r.tabs.length === 1 ? r.tabs[0] : undefined) : r.tabs.find((t) => t.id === tab);
    // With only one there is nothing to choose, so the way back leads to the documents.
    this.document = r.tabs.length === 1 ? null : { id, name: title, at: r.at, tabs: r.tabs };
    if (wanted) await this.get({ document: id, at: r.at, tab: wanted.id, name: wanted.name, title });
    else if (tab !== null) {
      this.document = { id, name: title, at: r.at, tabs: r.tabs };
      this.otherTab = true;
    }
  }

  openTab(t: Tab) {
    const d = this.document;
    return d ? this.get({ document: d.id, at: d.at, tab: t.id, name: t.name, title: d.name }) : Promise.resolve();
  }

  /** Fetches a Part Studio and opens its flat parts; `part`: ticks only this one (from the library). */
  async get(from: Origin, part?: Wanted) {
    const o = $state.snapshot(from) as Origin;
    this.#last = () => this.get(o, part);
    await this.look();
    if (!this.hint) {
      this.open = true;
      return;
    }
    const raw = await this.#run('studio', (c) => c.studio(o.document, o.at, o.tab));
    if (raw === null) return;
    let why: string[] | null;
    try {
      why = openStudio(JSON.stringify(raw), o, plate.thickness, part?.id);
    } catch (e) {
      this.failure = { kind: 'server', detail: e instanceof Error ? e.message : '' };
      return;
    }
    if (why) {
      this.nothing = { name: called(o), why };
      this.open = true;
      return;
    }
    if (part && !drawing.result?.parts.some((p) => p.id === part.id)) this.lost = part.name;
    this.open = false;
    this.#s.recent = [o, ...this.#s.recent.filter((r) => r.document !== o.document || r.tab !== o.tab || r.at.id !== o.at.id)].slice(0, RECENT);
    this.#save();
  }
}

export const onshape = new OnshapeParts();
