import { plate } from './cam/plate.svelte';
import { cutKey } from './cam/cut-overrides';
import { FEED_FULL, feedHint, feedStep, finishTitle, jobCut, overrideSteps, tableEntry, type CutRating, type FeedRecord } from './finish';
import { num } from './i18n/format';
import { dataName, m } from './i18n/i18n.svelte';
import { job } from './job/job.svelte';
import { holeSetup } from './hole-setup.svelte';
import { readProgram } from './job/program';
import { xyZeroAt } from './job/preflight';
import { sheetOrigin, sheetPlan, sheetTaken } from './job/take-sheet';
import { machine } from './machine.svelte';
import { nav } from './nav.svelte';
import { nextSheetDialog } from './next-sheet';
import { notice, undoAction } from './notice.svelte';
import { phase } from './phase-state.svelte';
import { setup } from './setup-state.svelte';
import { thc } from './thc.svelte';
import { thcFaults, thcPhase } from './thc-format';
import { zeroing } from './zeroing.svelte';

/** What "merken" changed, to take back: the cut data, and the job made again with them. */
interface Written {
  restore: () => void;
  /** The loaded job was made again from the sheet with the new feed, the override put to 100 %. */
  retaken: boolean;
}

/** `Baustahl 3 mm`. */
export function materialName(c: { material: string; thickness: number }): string {
  return `${dataName(c.material)} ${num(c.thickness, 3)} mm`;
}

/**
 * Frees every locked area of the sheet; the notice offers them back, and with them what `undo`
 * puts back (the way picked and the angle before a new sheet: the areas hold only with those).
 */
export function freeAllWithUndo(undo: () => void = () => {}) {
  const all = plate.freeAllUsed();
  if (!all.length) return;
  notice.show(
    m().cut.used.freedAll(all.length),
    undoAction(() => {
      undo();
      plate.restoreUsed(all);
    }),
  );
}

/** "Dieselben noch einmal" (S1): the parts cut last, arranged beside the locked areas. */
export function placeAgain() {
  const t = m().machine.finished;
  if (!plate.again.length) return;
  const left = plate.placeAgain();
  if (left) notice.show(t.againNotFit(left), null, 'warn');
  else notice.show(t.againDone);
}

/**
 * Locks the areas the job `text` cut on the sheet in Schneiden (S1), each part as its box with the
 * safety distance. `fromSheet`: the job is the sheet as it stands, so its parts leave the list; the
 * notice offers them once more, placed beside the cut ones (so does the part list while empty).
 */
export function lockCut(text: string, at: number, fromSheet: boolean) {
  const t = m().machine.finished;
  const { areas, removed } = plate.markCut(
    readProgram(text).contours.map((c) => c.bbox),
    at,
    fromSheet,
  );
  if (!areas) return;
  notice.show(t.locked(areas), removed.length ? { label: t.again, run: placeAgain } : null);
}

/** The override back to `pct` (an undo), one realtime step after the other. */
async function putOverride(pct: number) {
  for (const step of overrideSteps(pct)) await machine.realtime(step);
}

/**
 * The live state of Läuft, Pause and Fertig beyond the phase itself (Design-Konzept M7, M3, M8):
 * the feed override of the run and since which contour it stands, when the run started, the cut
 * rating, the feed kept for the material, and the start dialog of the next sheet. A new job run
 * starts all of it afresh.
 */
class FinishState {
  /** The feed override of the job run under way, or of the last one at its end. */
  feed = $state<FeedRecord>(FEED_FULL);
  /** When the job run under way or last started (ms); null when Kerf did not see it start. */
  startedAt = $state<number | null>(null);
  /** The answer to "Wie war der Schnitt?"; null before one. */
  rating = $state<CutRating | null>(null);
  /** The feed of the last run was kept for the material ("merken"); null before. */
  written = $state<Written | null>(null);
  /**
   * The start dialog of the next sheet (M8). `for`: the job and angle it was ticked for; another
   * job or angle takes the tick back.
   */
  #dialog = $state<{ confirmed: boolean; for: string } | null>(null);
  /**
   * The dialog; null while closed, and once Fertig is over without "Starten" (a job loaded again,
   * even the same one): the way only looked at goes with it (phase.choice).
   */
  dialog = $derived(phase.current === 'finished' ? this.#dialog : null);

  constructor() {
    job.onJobStart(() => this.#started());
    // While a job runs: each change of the override starts its record anew in that contour.
    machine.onFeedOverride((pct) => {
      const r = job.progress;
      if (r) this.feed = feedStep(this.feed, pct, r.contour);
    });
  }

  #started() {
    this.startedAt = Date.now();
    this.feed = feedStep(FEED_FULL, machine.feedOverride, job.resumedAt || 1);
    this.rating = null;
    this.written = null;
    this.#dialog = null;
  }

  /** The cut data the job was made with (Kerf's own jobs), for "merken" and the cut help. */
  #cut = $derived(jobCut(job.full?.text ?? job.text));
  #entry = $derived(this.#cut ? tableEntry(plate.table, this.#cut) : null);

  /** `27 Konturen in 3:12`: the contours of the run and how long it took. */
  title = $derived.by(() => {
    const done = job.stamps.doneAt;
    return finishTitle(job.program?.contours.length ?? 0, done !== null && this.startedAt !== null ? done - this.startedAt : null, holeSetup.active);
  });

  /** "Vorschub lief zuletzt auf 90 %"; null at 100 %. */
  hint = $derived(feedHint({ feed: this.feed, written: this.written !== null, cut: this.#cut, table: plate.table }));

  /** The job and angle the dialog's tick holds for (a job made again counts as another). */
  #for = $derived(`${job.stamps.loadedAt}|${job.name}|${job.rotation}|${job.full?.text ?? job.text}`);

  /** The tick, while it still holds for the job and angle it was given for. */
  confirmed = $derived(!!this.dialog?.confirmed && this.dialog.for === this.#for);

  /** What the THC reports that the start confirmation would say in amber; null when all is well. */
  #thcState = $derived.by(() => {
    const s = thc.status;
    if (!job.program?.moves.some((mv) => mv.thc) || thc.link !== 'connected' || thc.stale || !s) return null;
    const t = m().jobPanel.thc;
    const faults = thcFaults(s);
    if (faults.length || (s.code === 0 && s.enable)) return t.reports(faults.join(' ') || thcPhase(s));
    return s.code !== 0 ? t.notOff(thcPhase(s)) : null;
  });

  /** The start dialog of the next sheet: its rows and "Starten"; null while closed or out of Fertig. */
  view = $derived.by(() => {
    if (!this.dialog || phase.current !== 'finished' || phase.choice?.way !== 'next') return null;
    const s = setup.current;
    const z = setup.zeroFacts;
    const corner = s.sheet.parts.find((p) => p.id === 'corner');
    const surface = s.sheet.parts.find((p) => p.id === 'surface');
    // After a rest job the next sheet gets the whole job ("Starten" loads it).
    const whole = job.fullProgram ?? job.program;
    return nextSheetDialog({
      name: job.name ?? '',
      contours: whole?.contours.length ?? 0,
      duration: whole?.duration ?? 0,
      cornerAt: corner?.set ? xyZeroAt(z.zero) : null,
      rotation: job.rotation,
      probesAll: setup.probesAll,
      probedAt: z.zero.z,
      probing: zeroing.probing,
      probeLock: surface?.reason ?? null,
      thc: s.thc,
      thcState: this.#thcState,
      feedPct: machine.feedOverride,
      machine: setup.startBlock,
      open: s.steps.filter((st) => !st.done).map((st) => st.id),
      confirmed: this.confirmed,
    });
  });

  /** "Nächstes Blech, gleicher Anschlag": its start dialog over Fertig, which stays until "Starten". */
  next() {
    phase.choose('next', true);
    this.#dialog = { confirmed: false, for: this.#for };
  }

  /**
   * "Weitere Teile aus diesem Blech": to Schneiden (`go`). The sheet stays with its corner and
   * surface; what the job cut is locked there (S1), so new parts go beside it.
   */
  more(go: () => void) {
    phase.choose('more');
    job.restoreFull();
    const origin = job.origin;
    lockCut(job.text, job.stamps.doneAt ?? Date.now(), origin?.kind === 'sheet' && origin.key === plate.fingerprint);
    go();
  }

  /**
   * "Neues Blech einrichten": back to Einrichten, corner and surface anew; nothing is cut on it yet,
   * so its locked areas go. The undo is whole: the old angle, the areas and Fertig come back.
   */
  fresh() {
    const before = { rotation: job.rotation, stamps: $state.snapshot(job.stamps) };
    phase.choose('new');
    job.restoreFull();
    job.newSheet();
    const back = plate.uncut();
    freeAllWithUndo(() => {
      back();
      job.restoreRotation(before.rotation, before.stamps);
      phase.restoreChoice(null);
    });
  }

  /**
   * "Nächstes Teil" for a hole pattern (6b): the same job, the step "Teil" with the reference open
   * (the old zero belongs to the part just done). Tour and align stay offered, not asked again.
   */
  nextPart() {
    phase.choose('new');
    job.restoreFull();
    job.newSheet();
    // The last part is done with: no "Fertig" in the status bar while the next one is set up.
    job.markEndSeen();
    holeSetup.alignCancel();
  }

  /** "Anderes Lochbild": as "Nächstes Teil", then to Schneiden (`go`) for another pattern. */
  otherPart(go: () => void) {
    this.nextPart();
    go();
  }

  /** "Das neue Blech liegt am selben Anschlag" ticked or not. */
  confirm(on: boolean) {
    if (this.dialog) this.#dialog = { confirmed: on, for: this.#for };
  }

  /** "Abbrechen": back to Fertig, as it was. */
  cancel() {
    this.#dialog = null;
    phase.unchoose();
  }

  /**
   * "Starten": only once everything is there and the same stop is ticked. After a rest job the
   * whole job is loaded first and checked again (the dialog checked the rest): when it cannot
   * start, Einrichten says why, with a notice.
   */
  start() {
    if (this.view?.start.state !== 'ready') return;
    this.#dialog = null;
    phase.take();
    // A new sheet at the stop: the areas cut on the old one are not on it.
    plate.freeAllUsed();
    plate.uncut();
    if (job.full) {
      job.restoreFull();
      if (setup.startBlock !== null || !setup.current.ready) {
        notice.show(m().machine.nextSheet.wholeNotReady, null, 'warn');
        return;
      }
    }
    void job.start();
  }

  /**
   * "Wie war der Schnitt?": "Gut" is noted; every other answer opens the cut data of the material
   * in Schneiden (`go`), with what was seen. Only when Schneiden has that material chosen: Kerf
   * does not switch it there unasked, a notice says what to choose instead.
   */
  rate(r: CutRating, go: () => void) {
    this.rating = r;
    if (r === 'good') return;
    const t = m().machine.finished;
    const c = this.#cut;
    if (!c) {
      notice.show(t.noCutData);
      return;
    }
    const e = this.#entry;
    const chosen = plate.tableCut;
    if (!e || !chosen || cutKey(e) !== cutKey(chosen)) {
      notice.show(t.otherMaterial(materialName(c), materialName(plate)));
      return;
    }
    nav.cutHelp = { rating: r, entry: { torch: e.torch, cartridge: e.cartridge, material: e.material, thickness: e.thickness } };
    go();
  }

  /**
   * "Vorschub 90 % für Baustahl 3 mm merken": the feed the run cut with becomes the material's
   * feed. A job loaded from the sheet as it is now is made again with it and the override goes
   * back to 100 %, so the next sheet runs at the same speed. "Rückgängig" (`undo`) takes back all
   * of it.
   */
  writeFeed() {
    const h = this.hint;
    if (!h?.entry || h.feed === null || this.written) return;
    const entry = h.entry;
    const pct = h.pct;
    // The loaded job is the sheet as it stands, cut with this entry: it can be made again.
    const origin = job.origin;
    const fromSheet =
      origin?.kind === 'sheet' && origin.key === plate.fingerprint && plate.tableCut !== null && cutKey(plate.tableCut) === cutKey(entry);
    const oldText = job.full?.text ?? job.text;
    const before = plate.setCutValueOf(entry, 'feed', h.feed);
    let retaken = false;
    if (fromSheet) {
      const p = sheetPlan();
      retaken = !!p && job.retake(p.gcode, sheetOrigin());
      if (retaken) {
        sheetTaken(p!);
        void machine.realtime('feedReset');
      }
    }
    const newText = job.full?.text ?? job.text;
    this.written = {
      retaken,
      restore: () => {
        plate.restoreCut(before);
        // The job back as the run had it, unless another one was loaded meanwhile. The old feed
        // only with the override back at the run's value: without a live link (or while a job
        // runs) the job keeps the new feed at 100 %, and the notice says so.
        if (retaken && origin && (job.full?.text ?? job.text) === newText) {
          const live = machine.link === 'connected' && !machine.stale;
          if (live && job.retake(oldText, origin)) void putOverride(pct);
          else notice.show(m().machine.finished.undoKeptJob, null, 'warn');
        }
        this.written = null;
      },
    };
  }

  /** "Rückgängig" beside "Gespeichert ✓". */
  undo() {
    this.written?.restore();
  }
}

export const finish = new FinishState();
