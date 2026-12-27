/** The jobs that were cut (see entry.ts), newest first; each one is an item on the shelf `history`. */
import { newUid } from '../cam/library.svelte';
import { shelves } from '../store/shelf';
import type { CutRating } from '../finish';
import { readJob, type PastJob } from './entry';
import { kept } from '../store/kept';

/** Jobs on a machine, and runs in the simulator. */
const REAL_MAX = 1000;
const SIM_MAX = 20;
/** G-code of files: of one, and of all (characters). */
export const FILE_MAX = 2_000_000;
const FILES_MAX = 50_000_000;

const GONE_KEY = 'kerf.gone.jobs';
const GONE_MAX = 500;

const newestFirst = (a: PastJob, b: PastJob) => b.at - a.at;

class History {
  jobs = $state.raw<readonly PastJob[]>([]);
  /** False until they were read. */
  ready = $state(false);
  /** The entry of the job under way or cut last here; null before one. */
  now = $state<string | null>(null);
  #loading: Promise<void> | null = null;
  /** Writes one after the other, so an older state never comes last. */
  #tail: Promise<unknown> = Promise.resolve();

  load(): Promise<void> {
    return (this.#loading ??= this.#load());
  }
  async #load() {
    try {
      const read = Object.values(await shelves.history.all()).flatMap((t) => readJob(t) ?? []);
      const known = new Set(this.jobs.map((j) => j.id));
      this.jobs = [...this.jobs, ...read.filter((j) => !known.has(j.id))].sort(newestFirst);
      // Kerf was closed while it ran: nobody saw the end.
      for (const j of read) if (j.end === 'running' && j.id !== this.now) this.put({ ...j, end: 'unseen' });
    } catch {
      // No shelf: the jobs of this visit are all there is.
    }
    this.ready = true;
  }

  get(id: string | null): PastJob | undefined {
    return id === null ? undefined : this.jobs.find((j) => j.id === id);
  }

  /** Done when everything is on the shelf. */
  settled = () => this.#tail.then(() => {});

  #do(what: () => Promise<unknown>) {
    this.#tail = this.#tail.then(what).catch(() => {});
  }

  newId = (at: number) => `${at.toString(36)}-${newUid()}`;

  /** Adds the entry or changes it. */
  put(j: PastJob) {
    this.jobs = [j, ...this.jobs.filter((x) => x.id !== j.id)].sort(newestFirst);
    this.#do(() => shelves.history.write(j.id, JSON.stringify(j)));
    this.#trim();
  }

  change(id: string | null, change: Partial<PastJob>) {
    const j = this.get(id);
    if (j) this.put({ ...j, ...change });
  }

  rate(rating: CutRating) {
    const j = this.get(this.now);
    if (j && j.rating !== rating) this.put({ ...j, rating });
  }

  #trim() {
    const over = [...this.jobs.filter((j) => !j.sim).slice(REAL_MAX), ...this.jobs.filter((j) => j.sim).slice(SIM_MAX)];
    for (const j of over) this.drop(j);
  }
  /** Off the list without a trace, unlike `remove`. */
  drop(j: PastJob) {
    this.jobs = this.jobs.filter((x) => x.id !== j.id);
    this.#do(() => shelves.history.remove(j.id));
    if (j.file) this.#do(() => shelves.programs.remove(j.id));
  }

  /** Keeps the text of a file with its entry; the oldest ones make room. */
  keepText(id: string, text: string) {
    if (text.length > FILE_MAX) return;
    this.#do(async () => {
      if (!this.get(id)) return;
      await shelves.programs.write(id, text);
      const j = this.get(id);
      if (j?.file) this.put({ ...j, file: { ...j.file, kept: true } });
      let room = FILES_MAX;
      for (const f of this.jobs.filter((x) => x.file?.kept)) {
        room -= (await shelves.programs.read(f.id))?.length ?? 0;
        if (room >= 0) continue;
        await shelves.programs.remove(f.id);
        this.put({ ...f, file: { ...f.file!, kept: false } });
      }
    });
  }
  textOf = (id: string) => shelves.programs.read(id).catch(() => null);

  gone(): string[] {
    try {
      const raw = JSON.parse(kept.getItem(GONE_KEY) ?? '[]') as unknown;
      return Array.isArray(raw) ? raw.filter((x) => typeof x === 'string') : [];
    } catch {
      return [];
    }
  }
  setGone(ids: string[]) {
    try {
      kept.setItem(GONE_KEY, JSON.stringify(ids.slice(-GONE_MAX)));
    } catch {
      // Full: a backup offers it as missing then, which does no harm.
    }
  }

  /** "Eintrag löschen"; what it returns puts it back. */
  async remove(id: string): Promise<() => void> {
    const j = this.get(id);
    if (!j) return () => {};
    const text = j.file?.kept ? await this.textOf(id) : null;
    this.drop(j);
    this.setGone([...this.gone(), id]);
    return () => {
      this.put(j);
      if (text !== null) this.#do(() => shelves.programs.write(id, text));
      this.setGone(this.gone().filter((x) => x !== id));
    };
  }

  /** Entries from a backup, with the texts of files; what it returns takes them away again. */
  bring(jobs: PastJob[], texts: Record<string, string>): () => void {
    const before = this.gone();
    const ids = new Set(jobs.map((j) => j.id));
    this.jobs = [...jobs, ...this.jobs.filter((x) => !ids.has(x.id))].sort(newestFirst);
    for (const j of jobs) {
      this.#do(() => shelves.history.write(j.id, JSON.stringify(j)));
      const text = texts[j.id];
      if (text !== undefined) this.#do(() => shelves.programs.write(j.id, text));
    }
    this.#trim();
    this.setGone(before.filter((x) => !ids.has(x)));
    return () => {
      for (const j of jobs) this.drop(j);
      this.setGone(before);
    };
  }
}

export const history = new History();
