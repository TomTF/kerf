/**
 * Parts from Onshape: the key as far as the UI knows it, the way from the documents to a Part
 * Studio, and what was fetched last. An account has a limited number of calls a year, so nothing
 * is asked for that nobody wants to see, and lists are kept until "Aktualisieren".
 */
import { openDrawing } from '../cam/file.svelte';
import { plate } from '../cam/plate.svelte';
import { failureOf, onshapeBackend, type Answer, type Doc, type DocState, type Failure, type OnshapeBackend, type Tab } from './backend';
import { m } from '../i18n/i18n.svelte';
import { model, ModelParts, pageOf, type Fetched, type Item, type Page, type Wanted } from '../models/parts.svelte';
import { obj, parseLink, samePlace, validOrigin, type Origin } from './link';
import { Pictures } from './pictures.svelte';
import { kept } from '../store/kept';

const KEY = 'kerf.onshape';
/** Calls a year with a free account (December 2026). */
export const FREE_CALLS = 2500;
const RECENT = 8;

/** A Part Studio fetched before, and where its picture is. */
export type Recent = Origin & { picture?: string | null; /** When (ms); 0: before that was kept. */ opened: number };

interface Saved {
  used: { year: number; n: number };
  recent: Recent[];
  /** Load the pictures of documents and Part Studios. */
  pictures: boolean;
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
    recent: Array.isArray(o.recent) ? o.recent.filter(validOrigin).slice(0, RECENT).map((r: Origin & Partial<Recent>) => ({ ...r, picture: typeof r.picture === 'string' ? r.picture : null, opened: typeof r.opened === 'number' ? r.opened : 0 })) : [],
    pictures: o.pictures !== false,
  };
}

function storage(): string | null {
  try {
    return kept.getItem(KEY);
  } catch {
    return null;
  }
}

/** Why it did not work, in the UI language. */
export const failureText = (f: Failure): string => m().onshape.failure[f.kind];

/** What is being waited for. */
export type Busy = 'connect' | 'documents' | 'more' | 'tabs' | 'studio';

export class OnshapeParts {
  readonly available: boolean;
  #core: OnshapeBackend | null;
  #s = $state<Saved>(readSaved(null));
  /** Last characters of the stored key; null without one, undefined until the credential store answered. */
  hint = $state<string | null | undefined>(undefined);
  /** Zeichnen › Datei shows the lists to choose from, or before them the parts of the model that is open. */
  open = $state(false);
  readonly studio: ModelParts;
  /** The sketch of it that was opened as a drawing. */
  mending = $state.raw<string | null>(null);
  readonly pictures: Pictures;
  /** Where the picture of a tab is, as far as it was listed. */
  #tabPictures = new Map<string, string | null>();
  busy = $state<Busy | null>(null);
  failure = $state<Failure | null>(null);
  /** Onshape turned the stored key down: Einstellungen ask for a new one. */
  refused = $state<'key' | 'access' | null>(null);
  /** A link led to a tab that is no Part Studio. */
  otherTab = $state(false);
  found = $state<{ find: string; documents: Doc[]; more: boolean } | null>(null);
  /** The document whose Part Studios are to choose from. */
  document = $state<{ id: string; name: string; at: DocState; tabs: Tab[] } | null>(null);
  /** The last question, to ask it again. */
  #last: (() => Promise<void>) | null = null;
  /** Counts the questions: the answer to one called off is not shown. */
  #asked = 0;

  constructor(core: OnshapeBackend | null = onshapeBackend, studio = new ModelParts()) {
    this.#core = core;
    this.studio = studio;
    studio.interrupts.push(() => {
      this.stop();
      this.clear();
    });
    this.available = core !== null;
    if (core) this.#s = readSaved(storage());
    this.pictures = new Pictures(
      (address) => (core ? core.picture(address) : Promise.resolve({ calls: 0, value: null })),
      (calls) => this.#count(calls),
    );
  }

  /** The Part Studio that is open; null also while a model from a file is. */
  get origin(): Origin | null {
    return this.studio.from?.kind === 'onshape' ? this.studio.from.origin : null;
  }
  get recent(): Recent[] {
    return this.#s.recent;
  }
  get withPictures(): boolean {
    return this.#s.pictures;
  }
  set withPictures(on: boolean) {
    this.#s.pictures = on;
    this.#save();
  }
  /** Calls this year, as far as this device made them. */
  used(now = new Date()): number {
    return this.#s.used.year === now.getFullYear() ? this.#s.used.n : 0;
  }

  #save() {
    try {
      kept.setItem(KEY, JSON.stringify(this.#s));
    } catch {
      // Only the count and the last ones are lost.
    }
  }

  #count(calls: number) {
    if (!calls) return;
    this.#s.used = { year: new Date().getFullYear(), n: this.used() + calls };
    this.#save();
  }

  async #run<T>(what: Busy, call: (core: OnshapeBackend) => Promise<Answer<T>>): Promise<T | null> {
    if (!this.#core) return null;
    const mine = ++this.#asked;
    this.busy = what;
    this.clear();
    try {
      const a = await call(this.#core);
      // Counted there even if nobody waits for it any more.
      this.#count(a.calls);
      this.pictures.resume();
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
    this.otherTab = false;
    this.studio.lost = null;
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

  /** Shows Onshape as it was left; the documents are asked for the first time only. */
  show() {
    this.clear();
    this.#last = null;
    this.open = true;
    this.studio.open = this.origin !== null;
    if (this.studio.open) return;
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
      if (this.origin) this.studio.close();
      this.mending = null;
      this.pictures.clear();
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
    for (const t of r.tabs) this.#tabPictures.set(`${id}/${t.id}`, t.picture);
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

  /** The lists, not the parts. */
  choose() {
    this.open = true;
    this.studio.open = false;
  }

  /** From the lists: fetches the parts of a Part Studio and shows them. */
  async get(from: Origin) {
    this.choose();
    await this.#fetch('parts', plain(from));
  }

  /** From the library: only that part, as it is now. */
  async getAgain(from: Origin, wanted: Wanted) {
    this.choose();
    await this.#fetch(pageOf(wanted.id), plain(from), wanted);
  }

  /** The open Part Studio as it is now, as far as it was fetched. */
  async refresh() {
    const { parts, sketches, page } = this.studio;
    const from = this.origin;
    if (!from) return;
    const other: Page = page === 'parts' ? 'sketches' : 'parts';
    if (!(await this.#fetch(page, from))) return;
    const lost = this.studio.lost;
    if ((other === 'parts' ? parts : sketches) && (await this.#fetch(other, from))) {
      this.studio.page = page;
      this.studio.lost ??= lost;
    }
  }

  /** Parts or sketches of the open Part Studio; asked for when they are wanted first. */
  async turn(page: Page) {
    this.stop();
    this.clear();
    this.studio.page = page;
    if (this.origin && this.studio[page] === null) await this.#fetch(page, this.origin);
  }

  async #fetch(page: Page, from: Origin, wanted?: Wanted): Promise<boolean> {
    this.#last = async () => void (await this.#fetch(page, from, wanted));
    await this.look();
    if (!this.hint) {
      this.choose();
      return false;
    }
    const at = [from.document, from.at, from.tab] as const;
    const fetched = await this.#run<Fetched>('studio', async (c) => {
      if (page === 'sketches') return named('sketches', await c.sketches(...at));
      return named('parts', await c.studio(...at));
    });
    if (!fetched) return false;
    this.studio.present({ kind: 'onshape', origin: from }, fetched, plate.thickness, wanted);
    const known = this.recent.find((r) => samePlace(r, from));
    const picture = this.#tabPictures.get(`${from.document}/${from.tab}`) ?? known?.picture ?? null;
    this.#s.recent = [{ ...from, picture, opened: Date.now() }, ...this.recent.filter((r) => !samePlace(r, from))].slice(0, RECENT);
    this.#save();
    return true;
  }

  /** An open sketch goes the way of any drawing with gaps: the places are marked, and closed on request. */
  repair(item: Item) {
    if (!item.sketch?.dxf) return;
    this.mending = item.sketch.dxf;
    openDrawing(`${item.name}.dxf`, item.sketch.dxf);
    this.open = this.studio.open = false;
  }
}

const named = <K extends string, T>(k: K, { calls, value }: Answer<T>) => ({ calls, value: { [k]: value } as Record<K, T> });

/** Without what a list knows besides. */
const plain = ({ document, at, tab, name, title }: Origin): Origin => ({ document, at: { kind: at.kind, id: at.id }, tab, name, title });

export const onshape = new OnshapeParts(onshapeBackend, model);
