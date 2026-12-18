/**
 * The card "Ablauf": every step from the homing to Start, in one list. Which step is done, which
 * is next, which is locked and why. Homing and zero count as "Vor dem Start" counts them
 * (zeroState): a zero counts when it was set after the homing and no run used it since; a change
 * of target clears it. Preview, outline and THC come from the same list (preflight), so the card
 * and the start confirmation never disagree.
 */
import { m } from './i18n/i18n.svelte';
import { probeZeroBlock } from './jog';
import { clockTime, FRAME_REQUIRED, xyZeroAt, type PreflightItem, type ZeroTimes } from './job/preflight';

/** The steps in their order. home, zero, zeroZ and frame are also SpotTarget ids. */
export type StepId = 'home' | 'job' | 'zero' | 'zeroZ' | 'preview' | 'frame' | 'thc';

export { FRAME_REQUIRED };

export interface SetupFacts {
  connected: boolean;
  /** A job (or outline run, probe) is running on the controller. */
  busy: boolean;
  /** What jogBlock says: also locks zeroing. */
  jog: string | null;
  /** The controller is in alarm (start lock). */
  alarm: boolean;
  /** Limit switches that report "triggered", e.g. `X, Y`; empty when none. */
  limits: string;
  homed: boolean;
  /** The controller reports a work offset: an X/Y zero Kerf did not set after the homing is one from before. */
  wcoKnown: boolean;
  /** As "Vor dem Start" counts them (zeroState); `used`: a run used the X/Y zero. */
  xyOk: boolean;
  zOk: boolean;
  used: boolean;
  zero: ZeroTimes;
  /** The X/Y zero there was set before the homing (zeroUnhomed). */
  unhomed: boolean;
  /** Why the work zero may not change (phase.zeroLock: an interrupted job or its rest job); null when it may. */
  zeroLock: string | null;
  /** The sheet-edge flow is open: X/Y is not done until its second point is taken. */
  aligning: boolean;
  /** "Z antasten" runs. */
  probing: boolean;
  /** No room below Z for "Z antasten" (probeZero), or for the probe test (probeTest). */
  noRoomProbe: boolean;
  noRoomTest: boolean;
}

/** The job and its points of "Vor dem Start". */
export interface JobFacts {
  /** The loaded job's name; null without a job. */
  name: string | null;
  /** The list "Vor dem Start" of the loaded job (preflight); null without a job. */
  items: PreflightItem[] | null;
  /** Errors and hints of the job's check (job.errors, job.hints). */
  errors: number;
  hints: number;
  /** Why "Umriss abfahren" is locked (frameBlock); null when it can run. */
  frame: string | null;
}

export const NO_JOB: JobFacts = { name: null, items: null, errors: 0, hints: 0, frame: null };

export interface SetupStep {
  id: StepId;
  done: boolean;
  /** Why its button is locked; null when it can run. */
  reason: string | null;
  /** The step to do now (the first one not done), also when locked: it is the open one. */
  next: boolean;
  /** Next and free to run: its button is the one accent button. */
  primary: boolean;
  /** The state in a few words: "erledigt", "gesetzt 10:42", "jetzt dran", the lock reason. */
  state: string;
  /** The state on a folded later line: amber zeros say only "alt" there (the open step says why). */
  brief: string;
  /** Amber: a zero from before, set before the homing or already cut; hints of the check; triggered limit switches. */
  warn: boolean;
  /** Red: the job's check found errors. */
  bad: boolean;
  /** Its action runs ("Z antasten"): the button waits, the state says so. */
  busy: boolean;
  /**
   * Offered, never waited for ("Umriss abfahren", see FRAME_REQUIRED): never next, never the
   * accent; its line has its own quiet button.
   */
  optional: boolean;
  /** A fault to fix first, in amber in place of what the step does (triggered limit switches). */
  note: string | null;
}

export interface Setup {
  steps: SetupStep[];
  /** "Nur entsperren": hidden unless locked; then whether it can be tapped. */
  unlock: 'hidden' | 'on' | 'off';
  /** Why "Schwimmer prüfen" is locked; null when it can run. */
  test: string | null;
  /** Every step is done: Start is the accent. */
  ready: boolean;
  /** Names of the steps still open, for the line under Start. */
  open: string[];
}

interface Base {
  id: StepId;
  done: boolean;
  reason: string | null;
  warn?: boolean;
  bad?: boolean;
  busy?: boolean;
  note?: string | null;
  /** The state once done, and while open (when not next, locked or amber). */
  done$?: string;
  open$?: string;
}

/**
 * Homing, job, X/Y, Z, preview, outline, THC: the order "Vor dem Start" counts in, with the job
 * after the homing (a zero counts from connecting, so loading before or after zeroing works).
 * The first step not done is next; it is primary unless it is locked or has a fault to fix first.
 */
export function setupSteps(f: SetupFacts, j: JobFacts = NO_JOB): Setup {
  const t = m().machine;
  const s = t.setup;
  const offline = !f.connected ? t.block.notConnected : f.busy ? t.block.job : null;
  // Locked by an alarm: step 1 offers both ways out (homing, or unlocking only).
  const jog = f.alarm && f.jog !== null ? t.block.homeFirst : f.jog;
  const zeroReason = jog ?? f.zeroLock;
  const probeReason =
    probeZeroBlock({ jog, homed: f.homed, noRoom: f.noRoomProbe, zeroLock: f.zeroLock }) ?? (f.aligning ? t.block.aligning : null);
  // Homing cannot pass a switch that already reports "triggered": the wiring comes first.
  const limitNote = f.alarm && f.limits ? s.limits(f.limits) : null;
  const item = (id: PreflightItem['id']) => j.items?.find((i) => i.id === id) ?? null;
  const needJob = j.name === null ? s.needJob : null;
  const preview = item('preview');
  const frame = item('frame');
  const thc = item('thc');
  const facts = m().jobPanel.facts;
  const checked = j.errors ? facts.errors(j.errors) : j.hints ? facts.hints(j.hints) : null;
  const at = (ms: number | null) => (ms !== null ? s.setAt(clockTime(ms)) : s.done);
  // A zero there, but from before, set before the homing or already cut: set it again (amber, as in the list).
  const zeroOld = !f.xyOk && (f.used || f.wcoKnown || f.unhomed);
  const zeroWhy = f.unhomed ? s.unhomed : f.used ? s.cut : s.old;
  const base: Base[] = [
    { id: 'home', done: f.homed, reason: offline, warn: !!limitNote, note: limitNote, done$: s.done },
    { id: 'job', done: j.name !== null, reason: f.busy ? t.block.job : null, done$: j.name ?? '' },
    // The sheet-edge flow stamps X/Y at its first point: the step stays open for the second.
    { id: 'zero', done: f.xyOk && !f.aligning, reason: zeroReason, warn: zeroOld && !f.aligning, done$: at(xyZeroAt(f.zero)), open$: zeroOld ? zeroWhy : undefined },
    { id: 'zeroZ', done: f.zOk, reason: f.probing ? null : probeReason, busy: f.probing, done$: at(f.zero.z) },
    {
      id: 'preview',
      // Errors keep it open: the preview shows where they are.
      done: !!preview?.ok && !j.errors,
      reason: needJob,
      warn: !j.errors && j.hints > 0,
      bad: j.errors > 0,
      done$: checked ? `${s.seen} · ${checked}` : s.seen,
      open$: checked ?? undefined,
    },
    // Traced before the last zero or cut: it says so in place of "offen".
    { id: 'frame', done: !!frame?.ok, reason: needJob ?? j.frame, done$: frame?.state, open$: frame && frame.state !== m().preflight.frame.notYet ? frame.state : undefined },
  ];
  // Only when the job has a THC set point and a THC is connected (see preflight).
  if (thc) base.push({ id: 'thc', done: thc.ok, reason: null, warn: thc.warn, done$: thc.state, open$: thc.state });
  const required = (b: Base) => FRAME_REQUIRED || b.id !== 'frame';
  const next = base.find((st) => !st.done && required(st));
  const steps = base.map((b): SetupStep => {
    const note = b.note ?? null;
    // A lock says its reason: no amber then.
    const warn = !!b.warn && (b.reason === null || !!note);
    const busy = !!b.busy;
    const bad = !!b.bad;
    const isNext = b === next;
    const primary = isNext && b.reason === null && !busy && !note;
    const optional = !required(b);
    const state = b.done
      ? (b.done$ ?? s.done)
      : optional
        ? (b.reason ?? s.optional)
        : busy
        ? s.probing
        : note
          ? s.check
          : bad || warn
            ? (b.open$ ?? s.open)
            : (b.reason ?? b.open$ ?? (primary ? s.next : s.open));
    const brief = !b.done && !isNext && warn && b.id === 'zero' ? s.oldShort : state;
    return { id: b.id, done: b.done, reason: b.reason, next: isNext, primary, state, brief, warn, bad, busy, note, optional };
  });
  return {
    steps,
    unlock: !f.alarm ? 'hidden' : offline ? 'off' : 'on',
    test: jog ?? (f.noRoomTest ? t.block.zBottom : null),
    ready: !next,
    open: base.filter((b) => !b.done && required(b)).map((b) => s.steps[b.id]),
  };
}

/** The step that is done next, or null when all are done. */
export function nextStep(s: Setup): SetupStep | null {
  return s.steps.find((st) => st.next) ?? null;
}
