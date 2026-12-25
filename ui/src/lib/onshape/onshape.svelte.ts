/**
 * Parts from Onshape: the key as far as the UI knows it, the way from the documents to a Part
 * Studio, and what was fetched last. An account has a limited number of calls a year, so nothing
 * is asked for that nobody wants to see, and lists are kept until "Aktualisieren".
 */
import { openDrawing } from '../cam/file.svelte';
import { plate } from '../cam/plate.svelte';
import { failureOf, onshapeBackend, type Answer, type Doc, type DocState, type Failure, type OnshapeBackend, type Tab } from './backend';
import { m } from '../i18n/i18n.svelte';
import { notice } from '../notice.svelte';
import { called, obj, parseLink, samePlace, validOrigin, type Origin } from './link';
import { Pictures } from './pictures.svelte';
import { pageOf, Studio, type Fetched, type Item, type Page as StudioPage, type Wanted } from './studio.svelte';

const KEY = 'kerf.onshape';
/** Calls a year with a free account (December 2026). */
export const FREE_CALLS = 2500;
const RECENT = 4;

/** A Part Studio fetched before, and where its picture is. */
export type Recent = Origin & { picture?: string | null };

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
    recent: Array.isArray(o.recent) ? o.recent.filter(validOrigin).slice(0, RECENT).map((r: Recent) => ({ ...r, picture: typeof r.picture === 'string' ? r.picture : null })) : [],
    pictures: o.pictures !== false,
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

export class OnshapeParts {
  readonly available: boolean;
  #core: OnshapeBackend | null;
  #s = $state<Saved>(readSaved(null));
  /** Last characters of the stored key; null without one, undefined until the credential store answered. */
  hint = $state<string | null | undefined>(undefined);
  /** Zeichnen › Datei shows Onshape instead of the open drawing. */
  open = $state(false);
  /** There the lists to choose from, or the parts of the open Part Studio. */
  view = $state<'choose' | 'parts'>('choose');
  readonly studio = new Studio();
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

  constructor(core: OnshapeBackend | null = onshapeBackend) {
    this.#core = core;
    this.available = core !== null;
    if (core) this.#s = readSaved(storage());
    this.pictures = new Pictures(
      (address) => (core ? core.picture(address) : Promise.resolve({ calls: 0, value: null })),
      (calls) => this.#count(calls),
    );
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
      localStorage.setItem(KEY, JSON.stringify(this.#s));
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
    if (this.studio.from) return;
    this.view = 'choose';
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
      this.studio.close();
      this.mending = null;
      this.view = 'choose';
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

  /** From the lists: fetches the parts of a Part Studio and shows them. */
  async get(from: Origin) {
    this.view = 'choose';
    await this.#fetch('parts', plain(from));
  }

  /** From the library: only that part, as it is now. */
  async getAgain(from: Origin, wanted: Wanted) {
    this.open = true;
    this.view = 'choose';
    await this.#fetch(pageOf(wanted.id), plain(from), wanted);
  }

  /** The open Part Studio as it is now, as far as it was fetched. */
  async refresh() {
    const { from, parts, sketches, page } = this.studio;
    if (!from) return;
    const other: StudioPage = page === 'parts' ? 'sketches' : 'parts';
    if (!(await this.#fetch(page, from))) return;
    const lost = this.studio.lost;
    if ((other === 'parts' ? parts : sketches) && (await this.#fetch(other, from))) {
      this.studio.page = page;
      this.studio.lost ??= lost;
    }
  }

  /** Parts or sketches of the open Part Studio; asked for when they are wanted first. */
  async turn(page: StudioPage) {
    this.stop();
    this.clear();
    this.studio.page = page;
    if (this.studio.from && this.studio[page] === null) await this.#fetch(page, this.studio.from);
  }

  async #fetch(page: StudioPage, from: Origin, wanted?: Wanted): Promise<boolean> {
    this.#last = async () => void (await this.#fetch(page, from, wanted));
    await this.look();
    if (!this.hint) {
      this.open = true;
      return false;
    }
    const at = [from.document, from.at, from.tab] as const;
    const fetched = await this.#run<Fetched>('studio', async (c) => {
      if (page === 'sketches') return named('sketches', await c.sketches(...at));
      return named('parts', await c.studio(...at));
    });
    if (!fetched) return false;
    const { studio } = this;
    // Another one takes its place: what was ticked there can come back.
    const left = studio.from && studio.touched && studio.pieces && !samePlace(from, studio.from) ? { text: m().onshape.left(studio.pieces, called(studio.from)), back: studio.keep() } : null;
    studio.take(from, fetched, plate.thickness, wanted);
    this.view = 'parts';
    if (left) {
      const run = () => {
        this.stop();
        this.clear();
        left.back();
        this.open = true;
        this.view = 'parts';
      };
      notice.show(left.text, { label: m().onshape.getBack, run });
    }
    const known = this.recent.find((r) => samePlace(r, from));
    const picture = this.#tabPictures.get(`${from.document}/${from.tab}`) ?? known?.picture ?? null;
    this.#s.recent = [{ ...from, picture }, ...this.recent.filter((r) => !samePlace(r, from))].slice(0, RECENT);
    this.#save();
    return true;
  }

  /** An open sketch goes the way of any drawing with gaps: the places are marked, and closed on request. */
  repair(item: Item) {
    if (!item.sketch?.dxf) return;
    this.mending = item.sketch.dxf;
    openDrawing(`${item.name}.dxf`, item.sketch.dxf);
    this.open = false;
  }
}

const named = <K extends string, T>(k: K, { calls, value }: Answer<T>) => ({ calls, value: { [k]: value } as Record<K, T> });

/** Without what a list knows besides. */
const plain = ({ document, at, tab, name, title }: Origin): Origin => ({ document, at: { kind: at.kind, id: at.id }, tab, name, title });

export const onshape = new OnshapeParts();
