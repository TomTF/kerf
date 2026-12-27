/**
 * Which sheet lies on the table, as far as Kerf can tell (Design-Konzept 21a, points 10 and 11).
 * While parts that were cut are still in Schneiden, or areas are locked there, whatever puts new
 * parts on the sheet asks first (`start`): the answer does what the ways on from Fertig do. An
 * empty sheet then takes the material the parts were cut from before.
 */
import { applyOverride, cutKey } from '../cam/cut-overrides';
import { stableText } from '../cam/fingerprint';
import { plate, type Part } from '../cam/plate.svelte';
import { materialName } from '../finish-state.svelte';
import { num } from '../i18n/format';
import { dataName, m } from '../i18n/i18n.svelte';
import { job } from '../job/job.svelte';
import { machine } from '../machine.svelte';
import { phase } from '../phase-state.svelte';
import { kindOf, type PastCut, type PastJob, type PastPart } from './entry';
import { history } from './history.svelte';

export type Material = Omit<PastCut, 'feed'>;

interface Asked {
  go: () => void;
  want: Material | null;
  /** The history asks in its own column, the other views in a dialog. */
  inline: boolean;
  again: Again | null;
}

/** Parts of a job again, all or one of its shapes. */
export interface Again {
  job: PastJob;
  shape?: number;
}

/** The parts of a job still in Schneiden as they were cut: moved or changed since, it is a new part. */
interface Lying {
  job: PastJob;
  parts: { part: Part; was: PastPart }[];
}

const same = (a: Material, b: Material) => a.material === b.material && a.thickness === b.thickness && a.torch === b.torch && a.cartridge === b.cartridge;
const place = (p: { x: number; y: number; rot: number }, template: unknown) => `${p.x}|${p.y}|${p.rot}|${stableText(template)}`;

class OnTable {
  asked = $state.raw<Asked | null>(null);
  /** Locked areas the operator knows of: they said that this sheet still lies there. */
  #known = $state.raw<ReadonlySet<number>>(new Set());
  /** What was set for the parts just put on the sheet, for the notice (`takeSaid`). */
  #said: string | null = null;

  /** What a job cut and lies in Schneiden still; a run in the simulator counts only there. */
  lying = $derived.by((): Lying | null => {
    const j = history.get(plate.cutJob);
    if (!j || j.end === 'running' || plate.holes || kindOf(j) !== 'sheet' || j.sim !== (machine.target?.kind === 'simulator')) return null;
    const cut = new Map(j.parts.map((p) => [place(p, j.shapes[p.s]!.template), p]));
    const parts = plate.parts.flatMap((part) => {
      const was = cut.get(place(part, part.template));
      // Not seen to the end: any of them may be cut.
      return was && (was.done || was.begun || j.end === 'unseen') ? [{ part, was }] : [];
    });
    return parts.length ? { job: j, parts } : null;
  });
  #locked = $derived(plate.used.some((a) => !a.probe && !this.#known.has(a.at)));
  /** While a job runs it is plain which sheet lies there. */
  asks = $derived(!job.busy && (this.lying !== null || (this.#locked && phase.choice?.way !== 'more')));

  /** Nothing lies in Schneiden that the material belongs to. */
  #empty = $derived(!plate.parts.length && !plate.holes && !plate.used.length);
  /** Only what is cut lies there: with a new sheet nothing does. */
  #free = $derived(this.#empty || (this.asks && !plate.holes && plate.parts.length === (this.lying?.parts.filter((p) => p.was.done).length ?? 0)));

  /** Why `want` does not go with what is set in Schneiden; null when it does, or Kerf can set it. */
  differs(want: Material | null): string | null {
    if (!want || !plate.ready || same(want, plate) || (this.#free && plate.rowFor(want))) return null;
    const t = m().history;
    if (want.material !== plate.material || want.thickness !== plate.thickness) return t.isSet(materialName(plate));
    return t.isSet(dataName(want.torch === plate.torch ? plate.cartridge : plate.torch));
  }

  /** Today's feed for the sheet it was cut from, where it is another one. */
  feedNote(cut: PastCut | null): string | null {
    const row = cut && plate.rowFor(cut);
    if (!cut || !row) return null;
    const now = applyOverride(row, plate.overrides[cutKey(row)]).feed;
    return Math.abs(now - cut.feed) < 1 ? null : m().history.feedNow(num(cut.thickness, 3), num(now, 0), num(cut.feed, 0));
  }

  /** Runs `go`, after the question when there is one. `want`: what the parts were cut from. */
  start(go: () => void, want: Material | null = null, inline = false, again: Again | null = null) {
    const a = { go, want, inline, again };
    if (this.asks) this.asked = a;
    else this.#go(a, this.#left(again));
  }

  /** What that very job left uncut in Schneiden: chosen again now, it must not lie there twice. */
  #left(again: Again | null): number[] {
    if (!again || plate.cutJob !== again.job.id) return [];
    const { job: j, shape } = again;
    const uncut = new Set(j.parts.filter((p) => !p.done && (shape === undefined || p.s === shape)).map((p) => place(p, j.shapes[p.s]!.template)));
    return plate.parts.filter((p) => uncut.has(place(p, p.template))).map((p) => p.id);
  }

  #go(a: Asked, left: number[]) {
    this.asked = null;
    for (const id of left) plate.remove(id);
    this.set(a.want);
    a.go();
    this.#said = null;
  }

  /** An empty sheet takes the material, only when the table has exactly that. */
  set(want: Material | null) {
    if (!want || !this.#empty || same(want, plate) || !plate.rowFor(want)) return;
    plate.setCut(want.torch, want.material, want.thickness, want.cartridge);
    this.#said = m().history.nowSet(materialName(plate));
  }
  takeSaid(): string | null {
    const s = this.#said;
    this.#said = null;
    return s;
  }

  /** The machine goes on with another sheet, its corner to be set; returns the undo. */
  newSheet(): () => void {
    const before = { rotation: job.rotation, stamps: $state.snapshot(job.stamps) };
    if (phase.current === 'finished') {
      phase.choose('new');
      job.restoreFull();
      job.newSheet();
      return () => {
        job.restoreRotation(before.rotation, before.stamps);
        phase.restoreChoice(null);
      };
    }
    const choice = phase.sheetChanged();
    return () => {
      if (choice) phase.restoreChoice(choice);
    };
  }

  /** "Ein neues Blech": what was cut goes, with the locked areas; what was not stays to be cut. */
  another() {
    const a = this.asked;
    const left = this.#left(a?.again ?? null);
    const done = this.lying?.parts.filter((p) => p.was.done).map((p) => p.part.id) ?? [];
    this.newSheet();
    for (const id of done) plate.remove(id);
    plate.uncut();
    plate.freeAllUsed();
    if (a) this.#go(a, left);
  }

  /** "Dasselbe Blech": what was cut is locked, a part that was only begun too. */
  stays() {
    const a = this.asked;
    const l = this.lying;
    const left = this.#left(a?.again ?? null);
    if (phase.current === 'finished') {
      phase.choose('more');
      job.restoreFull();
    }
    if (l) {
      const boxes = l.parts.flatMap((p) => plate.boxes.get(p.part.id) ?? []);
      plate.markCut(boxes, l.job.at + (l.job.ms ?? 0), false);
    }
    this.#known = new Set([...this.#known, ...plate.used.map((u) => u.at)]);
    if (a) this.#go(a, left);
  }

  back() {
    this.asked = null;
  }
}

export const onTable = new OnTable();
