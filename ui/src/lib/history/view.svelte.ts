/** What the history shows and what is chosen in it, kept while other views are open. */
import { hashText } from '../cam/fingerprint';
import { job } from '../job/job.svelte';
import { countOf, type PastJob } from './entry';
import { history } from './history.svelte';
import { byDay, otherJobs, partRows, sheetKey, sheetsOf } from './list';

class PastView {
  tab = $state<'saved' | 'past'>('saved');
  find = $state('');
  /** `sheetKey` of the only sheets to show; empty: all. */
  sheet = $state('');
  /** The job or, while searching, the part row chosen; the first one when it is not in the list. */
  jobId = $state<string | null>(null);
  rowId = $state<string | null>(null);
  /** The part of the job looked at: which of its shapes. */
  shape = $state<number | null>(null);
  /** How many of each, where the operator changed it: by job, or by part row. */
  #counts = $state<Record<string, number[]>>({});

  sheets = $derived(sheetsOf(history.jobs));
  #shown = $derived(this.sheet && this.sheets.some((c) => sheetKey(c) === this.sheet) ? history.jobs.filter((j) => j.cut && sheetKey(j.cut) === this.sheet) : history.jobs);
  searching = $derived(this.find.trim() !== '');
  days = $derived(this.searching ? [] : byDay(this.#shown));
  rows = $derived(this.searching ? partRows(this.#shown, this.find) : []);
  /** Files and hole patterns found. */
  others = $derived(this.searching ? otherJobs(this.#shown, this.find) : []);

  row = $derived(this.rows.find((r) => r.id === this.rowId) ?? (this.others.some((j) => j.id === this.jobId) && this.rowId === null ? null : (this.rows[0] ?? null)));
  job = $derived.by((): PastJob | null => {
    if (this.row) return null;
    const list = this.searching ? this.others : this.#shown;
    return list.find((j) => j.id === this.jobId) ?? list[0] ?? null;
  });

  pick(j: PastJob) {
    this.jobId = j.id;
    this.rowId = null;
    this.shape = null;
  }
  pickRow(id: string) {
    this.rowId = id;
    this.shape = null;
  }

  /** What is missing of a stopped job, else all of it. */
  first = (j: PastJob): number[] => countOf(j).map((c) => (j.end === 'stopped' ? c.all - c.done : c.all));
  asThen = (j: PastJob): number[] => countOf(j).map((c) => c.all);
  counts = (j: PastJob): number[] => this.#counts[j.id] ?? this.first(j);
  setCounts(j: PastJob, counts: number[]) {
    this.#counts[j.id] = counts;
  }
  setCount(j: PastJob, s: number, n: number) {
    this.setCounts(j, this.counts(j).map((c, i) => (i === s ? n : c)));
  }

  /** The entry of the job that waits at the machine to go on; null when none does. */
  waiting = $derived.by((): PastJob | null => {
    if (!job.stopPoint) return null;
    const now = history.get(history.now);
    if (now) return now.end === 'stopped' || now.end === 'unseen' ? now : null;
    // Kerf was started again since.
    const key = job.origin?.kind === 'sheet' ? job.origin.key : hashText(job.full?.text ?? job.text);
    const last = history.jobs.find((j) => j.key === key);
    return last && (last.end === 'stopped' || last.end === 'unseen') ? last : null;
  });
}

export const pastView = new PastView();
