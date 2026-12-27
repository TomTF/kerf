/**
 * The second copy of what the operator made (Design-Konzept 21b): when it is made, what is told of
 * it, and what comes back from one.
 */
import { library, type LibraryItem } from '../cam/library.svelte';
import { history } from '../history/history.svelte';
import type { PastJob } from '../history/entry';
import { m } from '../i18n/i18n.svelte';
import { job } from '../job/job.svelte';
import { bending } from '../models/bending.svelte';
import { nav } from '../nav.svelte';
import { notice } from '../notice.svelte';
import { saveFile } from '../profile/file';
import { profiles } from '../profile/profile.svelte';
import { profileName } from '../profile/words';
import { kept } from '../store/kept';
import { shelves } from '../store/shelf';
import { backupBackend as backend, type Copy, type Folder, type Place } from './backend';
import { headOf, packed, readBody, unpacked, wanted, type Body, type Head } from './file';
import { dated, offerOf, type MachineOffer, type Offer, type PartOffer } from './plan';

/** When the missing folder was told last: once a day is enough. Of this window only. */
const TOLD_KEY = 'kerf.backup-told';
const HOUR = 3_600_000;
/** After a job, once its entry in the history is whole. */
const AFTER_JOB = 3000;

export interface Choice {
  parts: PartOffer[];
  jobs: PastJob[];
  machines: MachineOffer[];
}

class Backup {
  /** Einstellungen › Sicherung is open. */
  shown = false;
  /** Kerf saves by itself into a folder; without one (web demo) a file is saved by hand. */
  readonly byItself = backend !== null;
  folder = $state.raw<Folder | null>(null);
  busy = $state(false);
  /** Why the last one was not made; null when it was. */
  failed = $state<string | null>(null);
  shrunk = $state<[number, number] | null>(null);

  async look() {
    try {
      this.folder = (await backend?.state()) ?? null;
    } catch (e) {
      this.failed = String(e);
    }
  }

  /** `force`: also when nothing changed. Never while a job runs. */
  async make(force = false): Promise<boolean> {
    if (!backend || this.busy || job.busy) return false;
    this.busy = true;
    try {
      await history.settled();
      await kept.settled();
      const r = await backend.make(force);
      this.failed = null;
      if (r.written) this.shrunk = r.shrunk;
      return true;
    } catch (e) {
      this.failed = e instanceof Error ? e.message : String(e);
      return false;
    } finally {
      this.busy = false;
      await this.look();
      this.#tellMissing();
    }
  }

  #tellMissing() {
    const f = this.folder;
    if (!f?.instead && !this.failed) return;
    const today = new Date().toDateString();
    try {
      if (localStorage.getItem(TOLD_KEY) === today) return;
      localStorage.setItem(TOLD_KEY, today);
    } catch {
      return;
    }
    const t = m().backup;
    this.#tell(f?.instead ? t.missingNotice(f.dir) : t.failedNotice);
  }

  #tell(text: string) {
    // It stands there.
    if (this.shown) return;
    notice.show(text, { label: m().backup.look, run: () => (nav.settings = 'backup') }, 'warn');
  }

  /** What went wrong with the files at the start is told once the app stands. From App, once. */
  follow() {
    const t = m().backup;
    const { failed, broken, older } = kept.trouble;
    if (failed !== null) this.#tell(t.noFiles);
    else if (broken.length) this.#tell(t.lost);
    else if (older.length) this.#tell(t.older);
    let told = false;
    kept.onfail = () => {
      if (!told) this.#tell(m().backup.notWritten);
      told = true;
    };
    if (!backend) return;
    void this.look().then(() => this.#tellMissing());
    $effect(() => {
      if (!job.outcome) return;
      const timer = setTimeout(() => void this.make(), AFTER_JOB);
      return () => clearTimeout(timer);
    });
    $effect(() => {
      const timer = setInterval(() => void this.make(), HOUR);
      return () => clearInterval(timer);
    });
  }

  places = (): Promise<Place[]> => backend!.places();
  list = (): Promise<Copy[]> => backend!.list();

  /** Another folder; false when it cannot be used. */
  async move(dir: string): Promise<boolean> {
    try {
      await history.settled();
      await kept.settled();
      await backend!.move(dir);
      this.failed = null;
      return true;
    } catch {
      return false;
    } finally {
      await this.look();
    }
  }

  /** Everything here, as it goes into a file. */
  async #body(): Promise<Body> {
    await history.settled();
    const data = Object.fromEntries(kept.keys().flatMap((k) => (wanted(k) ? [[k, kept.getItem(k) ?? '']] : [])));
    const [past, programs] = await Promise.all([shelves.history.all(), shelves.programs.all()]);
    return { data, history: past, programs };
  }
  /** "Als Datei speichern"; returns its name. */
  async save(): Promise<string> {
    const body = await this.#body();
    const now = new Date();
    const two = (n: number) => String(n).padStart(2, '0');
    const name = `Kerf ${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}-${two(now.getMinutes())}.kerf`;
    saveFile(name, await packed(headOf(now.getTime(), '', body), body));
    return name;
  }

  /** How much is here now. */
  get counts(): { parts: number; jobs: number; machines: number } {
    return { parts: library.items.length, jobs: history.jobs.filter((j) => !j.sim).length, machines: profiles.list.length };
  }

  async #offer(head: Head, body: Body): Promise<Offer> {
    await history.load();
    return offerOf(head, body, {
      items: library.items,
      gone: library.gone,
      jobs: history.jobs,
      goneJobs: history.gone(),
      profiles: profiles.list,
      keys: kept.keys(),
      data: (k) => kept.getItem(k),
    });
  }
  async open(c: Copy): Promise<Offer> {
    return this.#offer(c, readBody(await backend!.read(c.path)));
  }
  async openFile(f: Blob): Promise<Offer> {
    const { head, body } = await unpacked(f);
    return this.#offer(head, body);
  }

  /** Adds what was chosen; returns what is said of it and the undo, or null when there was no room. */
  bring(o: Offer, c: Choice): { text: string; undo: () => void } | null {
    const t = m().backup;
    const gone = [...library.gone];
    const items = c.parts.map((p) => p.item) as Omit<LibraryItem, 'id'>[];
    if (items.length && !library.bring(items)) return null;
    const undo: (() => void)[] = [];
    if (items.length) undo.push(() => library.unbring(items.map((i) => i.uid), gone));
    if (c.jobs.length) undo.push(history.bring(c.jobs, o.texts));
    const names: string[] = [];
    for (const x of c.machines) {
      const taken = profiles.list.some((p) => profileName(p) === profileName(x.profile));
      const p = profiles.add({ ...x.profile, name: taken ? dated(profileName(x.profile), o.head.at, 80) : x.profile.name });
      names.push(profileName(p));
      // `kerf.cuts@source` of the machine `id` is `kerf.cuts.id@source`.
      for (const [k, v] of Object.entries(x.own)) {
        const [base, source] = k.split('@') as [string, string?];
        kept.setItem(`${base}.${p.id}${source === undefined ? '' : `@${source}`}`, v);
      }
      undo.push(() => profiles.remove(p.id));
    }
    if (c.machines.length) undo.push(bending.bring(o.bending));
    const what = t.brought(items.length, c.jobs.length);
    return { text: [what, names.length ? t.machineBack : ''].filter(Boolean).join(' '), undo: () => undo.forEach((u) => u()) };
  }

  /** Nothing was made here yet: a backup that is found is taken whole (`takeAll`). */
  async found(): Promise<Copy | null> {
    if (!backend || profiles.chosen || library.items.length) return null;
    try {
      await history.load();
      if (history.jobs.length) return null;
      return (await backend.list()).find((c) => c.parts > 0 || c.jobs > 0) ?? null;
    } catch {
      return null;
    }
  }

  /** The state of the backup becomes the one here, with the sheet and the settings; Kerf starts anew. */
  async takeAll(c: Copy) {
    const body = readBody(await backend!.read(c.path));
    for (const [k, v] of Object.entries(body.data)) kept.setItem(k, v);
    for (const shelf of ['programs', 'history'] as const) for (const [k, v] of Object.entries(body[shelf])) await shelves[shelf].write(k, v);
    await kept.settled();
    location.reload();
  }
}

export const backup = new Backup();
