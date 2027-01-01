/**
 * The places drawings and models come from: this computer, the folders of OneDrive and Google Drive
 * on it, and FTP servers. All are browsed the same way; what was opened last is remembered over all
 * of them. Onshape has its own lists (onshape.svelte.ts) in the same frame.
 */
import { m } from '../i18n/i18n.svelte';
import { nameOf } from '../models/from';
import { modelFile } from '../models/file.svelte';
import { model } from '../models/parts.svelte';
import { portrait } from '../models/portrait';
import { notice } from '../notice.svelte';
import { onshape } from '../onshape/onshape.svelte';
import { kept } from '../store/kept';
import { failureOf, placesBackend, type Failure, type FailureKind, type Found, type Item, type Listing, type Login, type PlacesBackend, type Spot } from './backend';
import { below, folderOf, join, nameIn, trail, type Crumb } from './path';
import { FilePictures } from './pictures.svelte';
import { sameFile, sameState, validFile, type Source } from './source';
import { take, type Fetched } from './take';

const KEY = 'kerf.places';
const RECENT = 12;
/** After the id of a server in `nav.interface`: straight to its password. */
export const PASSWORD = '#password';
/** Only what takes longer shows that it is waited for. */
export const PATIENCE = 400;

export interface Server {
  id: string;
  name: string;
  address: string;
  user: string;
  plain: boolean;
  /** Fingerprint of the certificate the operator took. */
  cert: string | null;
}
export interface Place {
  id: string;
  kind: 'pc' | 'onedrive' | 'google' | 'ftp';
  name: string;
  ftp: string | null;
  /** The folder it begins with; null of this computer (several), '' of a server never asked yet. */
  root: string | null;
}
export type Recent = Source & { opened: number };
export type Sort = 'new' | 'name';

interface Saved {
  servers: Server[];
  recent: Recent[];
  /** The folder seen last, by place. */
  last: Record<string, string>;
  /** Where a server starts, by place. */
  home: Record<string, string>;
  /** Clouds not wanted as a place. */
  hidden: string[];
  /** Google Drive as it was found last: Windows takes a moment to name its drive. */
  google: Spot | null;
  sort: Sort;
}

const obj = (x: unknown): Record<string, unknown> => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const str = (x: unknown): x is string => typeof x === 'string';
const texts = (x: unknown) => Object.fromEntries(Object.entries(obj(x)).filter((e): e is [string, string] => str(e[1])));
const list = (x: unknown) => (Array.isArray(x) ? (x as unknown[]) : []);

/** What was saved, each part only if it is what it should be. */
export function readPlaces(text: string | null): Saved {
  let o: Record<string, unknown> = {};
  try {
    o = obj(JSON.parse(text ?? 'null'));
  } catch {
    // Damaged: from the start again.
  }
  const g = obj(o.google);
  return {
    servers: list(o.servers).map(obj).filter((s) => str(s.id) && str(s.name) && str(s.address) && str(s.user)).map((s) => ({ id: s.id as string, name: s.name as string, address: s.address as string, user: s.user as string, plain: s.plain === true, cert: str(s.cert) ? s.cert : null })),
    recent: list(o.recent).filter((r): r is Recent => validFile(r) && typeof (r as Recent).opened === 'number').slice(0, RECENT),
    last: texts(o.last),
    home: texts(o.home),
    hidden: list(o.hidden).filter(str),
    google: str(g.path) && str(g.name) ? { kind: 'google', path: g.path, name: g.name } : null,
    sort: o.sort === 'name' ? 'name' : 'new',
  };
}

function stored(): string | null {
  try {
    return kept.getItem(KEY);
  } catch {
    return null;
  }
}

/** What did not work: a folder, or a file with the day of the copy Kerf has of it. */
export interface Trouble extends Failure {
  place: string;
  of: Place['kind'];
  /** The server, to look after it. */
  ftp: string | null;
  /** The server is not set up here (any more). */
  unset?: true;
  what: 'folder' | 'file';
  /** Of a drive that is not there. */
  drive?: string;
  file?: Recent;
}

const PC = 'pc';
const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, '0')).join('');

export class Places {
  readonly #core: PlacesBackend | null;
  readonly available: boolean;
  #s = $state<Saved>(readPlaces(null));
  spots = $state.raw<Spot[]>([]);
  /** Null as long as Windows was not asked. */
  drives = $state.raw<Spot[] | null>(null);
  #looking: Promise<void> | null = null;
  readonly pictures: FilePictures;

  /** What Zeichnen › Datei shows of it; null: what is open. */
  view = $state<'start' | 'folder' | null>(null);
  place = $state.raw<Place | null>(null);
  /** The folder; null: the folders of this computer to begin with. */
  path = $state<string | null>(null);
  listing = $state.raw<Listing | null>(null);
  busy = $state(false);
  /** The file on its way. */
  fetching = $state<{ name: string; got: number; total: number } | null>(null);
  /** It takes longer than a moment. */
  slow = $state(false);
  trouble = $state.raw<Trouble | null>(null);
  find = $state('');
  /** Hits below all folders of the place, for the words asked. */
  everywhere = $state.raw<{ words: string; hits: Found[] } | null>(null);
  searching = $state(false);
  /** All folders show, not only the first rows. */
  wide = $state(false);
  /** Servers that did not take the password. */
  refused = $state.raw<string[]>([]);
  #seen = new Map<string, Listing>();
  /** Counts the questions: the answer to one called off is not shown. */
  #asked = 0;
  #task: string | null = null;
  #again: (() => Promise<void>) | null = null;
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(core: PlacesBackend | null = placesBackend) {
    this.#core = core;
    this.available = core !== null;
    this.pictures = new FilePictures(core);
    if (core) this.#s = readPlaces(stored() ?? core.seed ?? null);
  }

  get servers(): Server[] {
    return this.#s.servers;
  }
  get recent(): Recent[] {
    return this.#s.recent;
  }
  get sort(): Sort {
    return this.#s.sort;
  }
  set sort(s: Sort) {
    this.#s.sort = s;
    this.#save();
  }

  #save() {
    try {
      kept.setItem(KEY, JSON.stringify(this.#s));
    } catch {
      // Only the way there is lost.
    }
  }

  /** The clouds with a folder on this computer, wanted as a place or not. */
  readonly clouds = $derived.by((): Place[] => {
    const google = [...this.spots, ...(this.drives ?? [])].find((s) => s.kind === 'google') ?? (this.drives === null ? this.#s.google : null);
    const found = [...this.spots.filter((s) => s.kind === 'onedrive'), ...(google ? [google] : [])];
    return found.map((s) => ({ id: s.kind === 'google' ? 'google' : `${s.kind}:${s.name}`, kind: s.kind as 'onedrive' | 'google', name: s.kind === 'google' ? 'Google Drive' : s.name, ftp: null, root: s.path }));
  });
  readonly all = $derived.by((): Place[] => {
    if (!this.available) return [];
    const pc: Place = { id: PC, kind: 'pc', name: m().places.pc, ftp: null, root: null };
    const ftp = this.servers.map((s): Place => ({ id: s.id, kind: 'ftp', name: s.name, ftp: s.id, root: this.#s.home[s.id] ?? '' }));
    return [pc, ...this.clouds.filter((c) => !this.isHidden(c.id)), ...ftp];
  });
  isHidden(id: string): boolean {
    return this.#s.hidden.includes(id);
  }
  hide(id: string, away: boolean) {
    this.#s.hidden = [...this.#s.hidden.filter((h) => h !== id), ...(away ? [id] : [])];
    this.#save();
  }

  /** The folders and drives this computer begins with. */
  readonly tops = $derived([...this.spots.filter((s) => ['downloads', 'desktop', 'documents'].includes(s.kind)), ...(this.drives ?? []).filter((s) => s.kind !== 'google')]);
  topName(s: Spot): string {
    const t = m().places.tops;
    return s.kind === 'downloads' || s.kind === 'desktop' || s.kind === 'documents' ? t[s.kind] : s.name || `${t[s.kind === 'stick' ? 'stick' : 'drive']} ${s.path.slice(0, 2)}`;
  }

  /** The folders above the open one, the place first, then it. */
  readonly crumbs = $derived.by((): (Crumb & { start?: true })[] => {
    const p = this.place;
    if (!p) return [];
    if (p.root !== null) return trail({ name: p.name, path: p.root }, this.path ?? p.root);
    const first = { name: p.name, path: '', start: true as const };
    const at = this.path;
    if (at === null) return [first];
    // The nearest one: Downloads, not the drive it is on.
    const [top] = this.tops.filter((s) => below(s.path, at)).sort((a, b) => b.path.length - a.path.length);
    return [first, ...trail(top ? { name: this.topName(top), path: top.path } : { name: at.slice(0, 2), path: at.slice(0, 3) }, at)];
  });
  /** What the open folder is called. */
  readonly here = $derived(this.crumbs[this.crumbs.length - 1]?.name ?? '');

  /** Asks this computer for its folders, once, or anew. */
  look(anew = false): Promise<void> {
    const core = this.#core;
    if (!core) return Promise.resolve();
    if (anew) this.#looking = null;
    this.#looking ??= (async () => {
      void this.#lookDrives(core);
      this.spots = await core.spots().catch(() => []);
    })();
    return this.#looking;
  }

  /** Windows takes a moment for these: nobody waits for them. */
  async #lookDrives(core: PlacesBackend) {
    const drives = await core.drives().catch(() => []);
    await this.#looking;
    this.drives = drives;
    const google = this.clouds.find((c) => c.kind === 'google');
    const now: Spot | null = google ? { kind: 'google', path: google.root!, name: google.name } : null;
    if (now?.path !== this.#s.google?.path) {
      this.#s.google = now;
      this.#save();
    }
  }

  /** The folder seen last there, by its name; null where nobody was yet. */
  lastFolder(p: Place): string | null {
    const last = this.#s.last[p.id];
    if (!last || (p.root && !below(p.root, last)?.length)) return null;
    const top = this.tops.find((s) => s.path === last);
    return top ? this.topName(top) : nameIn(last) || null;
  }

  stop() {
    this.#asked++;
    if (this.#task) this.#core?.stop(this.#task);
    this.#task = null;
    clearTimeout(this.#timer);
    this.busy = this.slow = this.searching = false;
    this.fetching = null;
  }

  /** The places to choose from. */
  start() {
    this.stop();
    this.#clear();
    this.pictures.leave();
    this.#front('start');
    void this.look();
  }

  /** Shows; a model or drawing that is open stays behind it. */
  #front(view: 'start' | 'folder') {
    onshape.stop();
    onshape.open = model.open = false;
    this.view = view;
  }
  #clear() {
    this.trouble = null;
    modelFile.trouble = null;
  }

  /** Into a place: where it was left. */
  async enter(p: Place) {
    const last = this.#s.last[p.id] ?? null;
    const fits = last !== null && (p.root === null || p.root === '' || below(p.root, last) !== null);
    if (!(await this.#open(p, fits ? last : p.root)) && fits && this.trouble && ['gone', 'away'].includes(this.trouble.kind)) await this.#open(p, p.root);
  }
  go(path: string | null) {
    return this.place ? this.#open(this.place, path) : Promise.resolve(false);
  }
  into(name: string) {
    return this.go(join(this.path ?? '', name));
  }
  refresh() {
    return this.go(this.path);
  }

  /** Exactly one step to the left in the path; a search is emptied first. */
  back() {
    if (this.find || this.everywhere) {
      this.stop();
      this.find = '';
      this.everywhere = null;
      return;
    }
    const up = this.crumbs[this.crumbs.length - 2];
    if (!up) return this.start();
    void this.go(up.start ? null : up.path);
  }

  /** Beginning something new: what was asked before does not matter any more. */
  #begin(): { mine: number; task: string } {
    this.stop();
    this.#clear();
    const task = newId();
    this.#task = task;
    const mine = this.#asked;
    this.#timer = setTimeout(() => (this.slow = mine === this.#asked), PATIENCE);
    return { mine, task };
  }
  #end(mine: number): boolean {
    if (mine !== this.#asked) return false;
    clearTimeout(this.#timer);
    this.#task = null;
    this.slow = this.busy = false;
    this.fetching = null;
    return true;
  }

  async #open(p: Place, path: string | null): Promise<boolean> {
    const key = `${p.id}|${path}`;
    const same = this.place?.id === p.id && this.path === path;
    const { mine } = this.#begin();
    this.#again = async () => void (await this.#open(p, path));
    this.#front('folder');
    this.place = p;
    this.path = path;
    if (!same) {
      this.find = '';
      this.everywhere = null;
      this.wide = false;
    }
    this.pictures.leave();
    this.listing = this.#seen.get(key) ?? null;
    if (path === null) {
      // A stick may have come since.
      void this.look(true);
      this.#end(mine);
      return true;
    }
    this.busy = true;
    try {
      const l = await this.#core!.list({ ftp: p.ftp, path });
      if (!this.#end(mine)) return true;
      this.#letIn(p.ftp);
      if (path === '') {
        this.#s.home[p.id] = l.path;
        this.place = { ...p, root: l.path };
      }
      this.path = l.path;
      this.listing = l;
      this.#seen.set(`${p.id}|${l.path}`, l);
      this.#s.last[p.id] = l.path;
      this.#save();
      return true;
    } catch (e) {
      if (!this.#end(mine)) return true;
      this.listing = null;
      this.trouble = this.#troubleOf(e, { name: p.name, kind: p.kind, ftp: p.ftp, path }, 'folder');
      return false;
    }
  }

  #troubleOf(e: unknown, { name, kind, ftp, path }: { name: string; kind: Place['kind']; ftp: string | null; path: string }, what: Trouble['what']): Trouble {
    const f = failureOf(e);
    if (f.kind === 'login' && ftp && !this.refused.includes(ftp)) this.refused = [...this.refused, ftp];
    const drive = this.drives?.find((d) => below(d.path, path));
    return { ...f, place: name, of: kind, ftp, what, ...(f.kind === 'away' ? { drive: drive?.name || path.slice(0, 2) } : {}) };
  }

  #letIn(ftp: string | null) {
    if (ftp && this.refused.includes(ftp)) this.refused = this.refused.filter((r) => r !== ftp);
  }

  async everywhereSearch() {
    const top = this.crumbs.find((c) => !c.start);
    const words = this.find.trim();
    if (!top || !words || this.place?.ftp) return;
    const { mine, task } = this.#begin();
    this.searching = true;
    try {
      const hits = await this.#core!.find(top.path, words, task);
      if (!this.#end(mine)) return;
      this.everywhere = { words, hits };
    } catch (e) {
      if (this.#end(mine)) {
        const p = this.place!;
        this.trouble = this.#troubleOf(e, { ...p, path: top.path }, 'folder');
      }
    } finally {
      if (mine === this.#asked) this.searching = false;
    }
  }

  sourceOf(folder: string, i: Item): Source {
    const p = this.place!;
    return { place: p.id, label: p.root === null ? this.#labelOf(folder) : p.name, ftp: p.ftp, path: join(folder, i.name), modified: i.modified, size: i.size };
  }
  /** On a stick its name says more than "Dieser PC". */
  #labelOf(folder: string): string {
    const stick = this.drives?.find((d) => d.kind === 'stick' && below(d.path, folder));
    return stick ? this.topName(stick) : m().places.pc;
  }

  /** A file of the list, as it is there now. */
  openItem(folder: string, i: Item) {
    return this.#fetch(this.sourceOf(folder, i), false);
  }

  /**
   * A file opened before, as it is now. Does its place not answer, the copy Kerf has opens, and says
   * so. `anew`: the operator wants it fetched, so a failure is told instead.
   */
  openAgain(at: Source, anew = false) {
    return this.#fetch(at, true, anew);
  }

  /** The place a file is from; null once it is not set up any more. */
  placeOf(at: Source): Place | null {
    return this.all.find((p) => (at.ftp ? p.ftp === at.ftp : p.id === at.place)) ?? null;
  }

  async #fetch(at: Source, look: boolean, anew = false): Promise<void> {
    const core = this.#core;
    if (!core) return;
    const { mine, task } = this.#begin();
    this.#again = () => this.#fetch(at, look, anew);
    const name = nameIn(at.path);
    const from = { name: at.label, kind: (at.ftp ? 'ftp' : at.place.split(':')[0]) as Place['kind'], ftp: at.ftp, path: at.path };
    if (at.ftp && !this.servers.some((s) => s.id === at.ftp)) {
      this.#end(mine);
      this.trouble = { ...this.#troubleOf({ kind: 'store' }, from, 'file'), unset: true };
      return;
    }
    this.fetching = { name, got: 0, total: at.size };
    try {
      let now = at;
      if (look) {
        const item = (await core.list({ ftp: at.ftp, path: folderOf(at.path) })).files.find((f) => f.name === name);
        if (mine !== this.#asked) return;
        if (!item) throw { kind: 'gone', detail: '' };
        now = { ...at, modified: item.modified, size: item.size };
      }
      if (this.#stillOpen(now)) {
        this.#end(mine);
        if (anew) notice.show(m().places.unchanged(nameOf(model.from!)));
        return this.#shown(now);
      }
      this.fetching = { name, got: 0, total: now.size };
      const bytes = await core.read({ ftp: now.ftp, path: now.path }, task, true, (got) => {
        if (mine === this.#asked && this.fetching) this.fetching.got = got;
      });
      if (!this.#end(mine)) return;
      await this.#take(bytes, { at: now, when: Date.now(), old: null });
    } catch (e) {
      if (!this.#end(mine)) return;
      const trouble = this.#troubleOf(e, from, 'file');
      const copy = this.recent.find((r) => sameFile(r, at));
      // Not there any more is something else than out of reach: the operator decides.
      if (copy && !anew && trouble.kind !== 'gone') {
        if (await this.openCopy(copy, trouble)) return;
      }
      this.trouble = { ...trouble, ...(copy ? { file: copy } : {}) };
    }
  }

  /** The state Kerf kept; `why` its place gave nothing newer stays beside it. */
  async openCopy(r: Recent, why: Trouble): Promise<boolean> {
    if (!this.#core) return false;
    try {
      const { opened, ...at } = r;
      await this.#take(await this.#core.kept({ ftp: at.ftp, path: at.path }), { at, when: opened, old: troubleText(why) });
      this.trouble = { ...why, what: 'file', file: r };
      this.#again = () => this.#fetch(at, true, true);
      return true;
    } catch {
      return false;
    }
  }

  /** A model stays as it is, with what was ticked, when nothing was written since. */
  #stillOpen(at: Source): boolean {
    const f = model.from;
    return f?.kind === 'file' && !!f.from && !f.from.old && sameState(f.from.at, at);
  }
  #shown(at: Source) {
    model.open = true;
    this.view = null;
    this.#remember(at);
  }

  async #take(bytes: ArrayBuffer, from: Fetched) {
    const was = this.view;
    // Reading a large model has a page of its own.
    const what = await take(new File([bytes], nameIn(from.at.path)), from);
    if (!what) {
      this.view = was;
      return;
    }
    this.view = null;
    this.trouble = null;
    if (from.old) return;
    this.#remember(from.at);
    if (what === 'model') {
      const url = portrait(model.parts ?? []);
      if (url) this.pictures.put({ ftp: from.at.ftp, path: from.at.path }, from.at, url);
    }
  }

  #remember(at: Source) {
    this.#s.recent = [{ ...at, opened: Date.now() }, ...this.recent.filter((r) => !sameFile(r, at))].slice(0, RECENT);
    this.#save();
  }

  /** What the folder of a file is called: the place itself where it begins. */
  folderName(at: Source): string {
    const dir = folderOf(at.path);
    const is = (path: string | null) => !!path && below(path, dir)?.length === 0;
    const p = this.placeOf(at);
    if (p && is(p.root)) return p.name;
    const top = p?.root === null ? this.tops.find((s) => is(s.path)) : null;
    return top ? this.topName(top) : nameIn(dir) || at.label;
  }

  /** Back from an opened file to its folder. */
  async folderOf(at: Source) {
    await this.look();
    const p = this.placeOf(at);
    if (!p) return this.start();
    const dir = folderOf(at.path);
    if (this.place?.id === p.id && this.path === dir && this.listing && !this.trouble) {
      this.#front('folder');
      return;
    }
    await this.#open(p, dir);
  }

  /** Once more what did not work. */
  retry() {
    return this.#again?.() ?? Promise.resolve();
  }

  /**
   * Tries a server and keeps it once it lets Kerf in; the failure if not. `id`: one that is there
   * already.
   */
  async connect(login: Login & { name: string }, id: string = newId()): Promise<Failure | null> {
    if (!this.#core) return { kind: 'server', detail: '' };
    const { name, ...server } = login;
    try {
      await this.#core.connect(id, server);
    } catch (e) {
      return failureOf(e);
    }
    const now: Server = { id, name: name.trim() || hostOf(login.address), address: login.address.trim(), user: login.user.trim(), plain: login.plain, cert: login.cert };
    const old = this.servers.find((s) => s.id === id);
    if (old && old.address !== now.address) this.#leaveServer(id);
    this.#s.servers = old ? this.servers.map((s) => (s.id === id ? now : s)) : [...this.servers, now];
    if (old && old.name !== now.name) this.#s.recent = this.recent.map((r) => (r.ftp === id ? { ...r, label: now.name } : r));
    this.#letIn(id);
    this.#save();
    return null;
  }

  /** Another name here; nothing changes at the server. */
  rename(id: string, name: string) {
    const to = name.trim();
    if (!to) return;
    this.#s.servers = this.servers.map((s) => (s.id === id ? { ...s, name: to } : s));
    this.#s.recent = this.recent.map((r) => (r.ftp === id ? { ...r, label: to } : r));
    if (this.place?.id === id) this.place = { ...this.place, name: to };
    this.#save();
  }

  #leaveServer(id: string) {
    delete this.#s.last[id];
    delete this.#s.home[id];
    for (const k of this.#seen.keys()) if (k.startsWith(`${id}|`)) this.#seen.delete(k);
    if (this.place?.id === id) {
      this.place = this.listing = null;
      if (this.view === 'folder') this.view = 'start';
    }
  }

  /** Removes a server, and with it what Kerf kept of it. */
  async forget(id: string): Promise<Failure | null> {
    try {
      await this.#core?.forget(id);
    } catch (e) {
      return failureOf(e);
    }
    this.stop();
    this.#leaveServer(id);
    this.#s.servers = this.servers.filter((s) => s.id !== id);
    this.#s.recent = this.recent.filter((r) => r.ftp !== id);
    this.#save();
    return null;
  }
}

/** The name of a server in its address. */
export const hostOf = (address: string) => address.trim().replace(/^\w+:\/\//, '').replace(/^[^@/]*@/, '').replace(/[/].*$/, '').replace(/:\d+$/, '');

/** Why it did not work, in the UI language. */
export function troubleText(f: Trouble): string {
  const t = m().places.trouble;
  if (f.unset) return t.unset(f.place);
  if (f.kind === 'gone') return f.what === 'file' ? t.fileGone : t.folderGone;
  if (f.kind === 'away') return t.away(f.drive ?? f.place);
  if (f.kind === 'offline' && f.of !== 'ftp') return f.of === 'pc' ? t.windows : t.cloud(f.place);
  return t.of[f.kind as Exclude<FailureKind, 'gone' | 'away'>](f.place);
}

export const places = new Places(placesBackend);
