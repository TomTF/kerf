/**
 * The ways on from Fertig (Design-Konzept section 3, M3 and M8): the next sheet at the same stop,
 * more parts from this sheet, or a new sheet. The way picked holds until the next cut ends; while
 * it holds, the machine view is back in Einrichten and the sheet counts as the way says:
 * - `next`: the new sheet lies at the stop of the last one, so the corner counts again. The height
 *   counts where every pierce probes; otherwise "Oberfläche antasten" comes first. Its start
 *   dialog (M8) says all of this in plain words and starts only after "Das neue Blech liegt am
 *   selben Anschlag" was ticked: a wrong tap never cuts into the old sheet.
 * - `more`: Schneiden, with the same sheet: the cut parts are locked there (S1). Its corner and
 *   surface stay, for a new job from Schneiden made around them; the job that was cut does not
 *   start again (see moreJob).
 * - `new`: corner and surface anew, as for any new sheet, without the amber "schon geschnitten".
 */
import { num } from './i18n/format';
import { m } from './i18n/i18n.svelte';
import { clockTime, durationText, type ZeroFacts } from './job/preflight';
import type { JobOrigin } from './job/sheet-job';
import { nextButton, type NextButton } from './next-state';
import { turnText, type StepId, type ThcStep } from './setup';
import { sameVolts } from './thc-format';

export type Way = 'next' | 'more' | 'new';

export interface SheetChoice {
  way: Way;
  /** The end of the cut it follows (machine.cutAt then). */
  after: number | null;
  /** When it was picked (ms). */
  at: number;
  /**
   * Picked, not yet taken: the start dialog of the next sheet is open over Fertig. Einrichten
   * counts the sheet as the way says (for the dialog's rows); the phase stays Fertig until
   * "Starten". Only for the job it was picked with (`text`, the loaded job's text then).
   */
  pending?: { text: string };
  /** `more`: the text of the job that was cut (the whole job after a rest job). */
  cut?: string;
  /** `more`: the X/Y zero time and the sheet angle the locked areas were cut with. */
  sheet?: SheetAt;
}

/** Where the sheet lies for the machine: when its X/Y zero was set (null: not known) and its angle. */
export interface SheetAt {
  x: number | null;
  y: number | null;
  rotation: number;
}

/**
 * The way picked, while it still follows the last cut; null once another cut ended (or none was
 * picked), and a pending one once another job (`text`) is loaded.
 */
export function choiceNow(c: SheetChoice | null, cutAt: number | null, text: string): SheetChoice | null {
  if (!c || c.after !== cutAt) return null;
  return c.pending && c.pending.text !== text ? null : c;
}

/**
 * Under "Weitere Teile aus diesem Blech", what the loaded job is to the sheet: `cut` the job that
 * was cut (from the top it cuts the same place again), `beside` a new job from Schneiden (made
 * around the locked areas), `file` one from elsewhere (Kerf cannot tell where it cuts: the corner
 * counts as used, as after any cut), `moved` any job once the X/Y zero or the angle is no longer
 * the one of the cut (the locked areas no longer lie where it cut: 1° is 17 mm at 1 m). Null under
 * any other way.
 */
export type MoreJob = 'cut' | 'beside' | 'file' | 'moved' | null;

export function moreJob(c: SheetChoice | null, origin: JobOrigin | null, text: string, now?: SheetAt): MoreJob {
  if (c?.way !== 'more' || c.cut === undefined) return null;
  if (now && c.sheet && (now.x !== c.sheet.x || now.y !== c.sheet.y || now.rotation !== c.sheet.rotation)) return 'moved';
  if (text === c.cut) return 'cut';
  return origin?.kind === 'sheet' ? 'beside' : 'file';
}

/** A zero time at `since` or later; null when older. */
const setSince = (at: number | null, since: number | null) => (at !== null && since !== null && at >= since ? at : null);

/**
 * The zero facts of Einrichten under the way picked (see the file comment). `probesAll`: every
 * pierce of the job probes first. `more`: what the loaded job is under "Weitere Teile" (moreJob).
 */
export function sheetZero(f: ZeroFacts, c: SheetChoice | null, probesAll: boolean, more: MoreJob = null): ZeroFacts {
  if (!c) return f;
  // The same sheet, still at its place: the corner holds for parts beside the cut ones.
  if (c.way === 'more') return more === 'cut' || more === 'beside' ? { ...f, cutAt: null } : f;
  if (c.way === 'next') {
    // The corner of the last sheet is this one's: no cut used it.
    if (probesAll) return { ...f, cutAt: null };
    return { ...f, cutAt: null, doneAt: null, restAfter: null, zero: { ...f.zero, z: setSince(f.zero.z, c.after) } };
  }
  // A new sheet: what was set before the choice belongs to the old one.
  return { ...f, cutAt: c.at, doneAt: null, restAfter: null, zero: { ...f.zero, z: setSince(f.zero.z, c.at) } };
}

/** What the start dialog of the next sheet (M8) shows and checks. */
export interface DialogFacts {
  name: string;
  contours: number;
  /** Estimated duration (s). */
  duration: number;
  /** When the corner (X/Y zero) was set; null when Kerf did not set it or it moved since. */
  cornerAt: number | null;
  /** Sheet rotation (degrees). */
  rotation: number;
  /** Every pierce of the job probes first. */
  probesAll: boolean;
  /** When the surface was probed since the last cut; null when not. Only asked for when `probesAll` is false. */
  probedAt: number | null;
  /** "Oberfläche antasten" runs. */
  probing: boolean;
  /** Why "Oberfläche antasten" cannot run; null when it can. */
  probeLock: string | null;
  /** The step "Schneidspannung"; null without one. */
  thc: ThcStep | null;
  /**
   * What the THC reports that is not as it should be before a start (a fault, the enable still on,
   * not off), in its words as the start confirmation says it; null when all is well or unknown.
   */
  thcState: string | null;
  /** The feed override now (%): off 100 % it is said, with "Auf 100 %". */
  feedPct: number;
  /** Why the machine takes no job now (as Start, see setup.startBlock); null when it does. */
  machine: string | null;
  /** Steps of Einrichten still open, with the same stop counted. */
  open: StepId[];
  /** "Das neue Blech liegt am selben Anschlag" is ticked. */
  confirmed: boolean;
}

export type RowId = 'job' | 'sheet' | 'height' | 'thc' | 'thcState' | 'feed';

/**
 * What a row offers to do itself (rule 3): probe the surface, set the job's cut voltage, or put
 * the feed override back to 100 %.
 */
export interface RowAction {
  kind: 'probe' | 'thc' | 'feed';
  text: string;
  /** Why it cannot run now; null when it can. */
  lock: string | null;
  busy: boolean;
}

export interface DialogRow {
  id: RowId;
  text: string;
  /** Amber: it holds the start back, or is to be seen before it. */
  warn: boolean;
  action: RowAction | null;
}

export interface NextSheetDialog {
  rows: DialogRow[];
  /** "Starten" in the three looks of rule 1; locked until everything is there and ticked. */
  start: NextButton;
  /** The surface has to be probed first (the job does not probe before every pierce). */
  probeFirst: boolean;
}

const volts = (v: number) => num(v, 1);

export function nextSheetDialog(f: DialogFacts): NextSheetDialog {
  const t = m().machine.nextSheet;
  const s = m().machine.setup;
  const probeFirst = !f.probesAll && f.probedAt === null;
  const rows: DialogRow[] = [
    { id: 'job', text: t.job(f.name, f.contours, durationText(f.duration)), warn: false, action: null },
    {
      id: 'sheet',
      text: f.cornerAt !== null ? t.sheet(clockTime(f.cornerAt), turnText(f.rotation)) : t.noCorner,
      warn: f.cornerAt === null,
      action: null,
    },
    {
      id: 'height',
      text: f.probesAll ? t.probesAll : f.probedAt !== null ? s.setAt(clockTime(f.probedAt)) : f.probing ? s.probing : t.probeFirst,
      warn: probeFirst,
      action: probeFirst ? { kind: 'probe', text: s.parts.surface, lock: f.probing ? null : f.probeLock, busy: f.probing } : null,
    },
  ];
  const thc = thcRow(f.thc);
  if (thc) rows.push(thc);
  // As in the start confirmation: said in amber, the start is not held back by it.
  if (f.thcState) rows.push({ id: 'thcState', text: f.thcState, warn: true, action: null });
  if (f.feedPct !== 100) {
    rows.push({ id: 'feed', text: t.feedOffRow(f.feedPct), warn: true, action: { kind: 'feed', text: t.feedReset, lock: f.machine, busy: false } });
  }

  const step = (id: StepId) => t.first(s.steps[id]);
  const firstOpen = f.open.find((id) => id !== 'home');
  const lock =
    f.machine ??
    (f.open.includes('home') ? step('home') : null) ??
    (probeFirst ? t.first(s.parts.surface) : null) ??
    (firstOpen ? step(firstOpen) : null) ??
    (f.confirmed ? null : t.confirmFirst);
  return { rows, start: nextButton({ lock, open: 0 }), probeFirst };
}

/** The cut voltage in plain words, with "Auf 127 V" when the THC has another one; null without the step. */
function thcRow(v: ThcStep | null): DialogRow | null {
  if (!v) return null;
  const t = m().machine.nextSheet;
  const s = m().machine.setup;
  if (v.set === null) return { id: 'thc', text: v.without ? s.thcWithout : t.thcOff, warn: !v.without, action: null };
  if (v.job !== null && !sameVolts(v.job, v.set)) {
    return {
      id: 'thc',
      text: t.thcDiffers(volts(v.set), volts(v.job)),
      warn: true,
      action: { kind: 'thc', text: s.thcSet(volts(v.job)), lock: v.lock, busy: false },
    };
  }
  return { id: 'thc', text: v.job !== null ? t.thcSame(volts(v.job)) : s.thcNow(volts(v.set)), warn: false, action: null };
}
