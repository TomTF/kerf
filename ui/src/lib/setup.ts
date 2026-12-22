/**
 * The phase Einrichten (Design-Konzept section 3): four steps from the homing to Start, which is
 * done, which is next, which is locked and why.
 * 1. Referenzfahrt: done after the homing, until an alarm or a new connection.
 * 2. Job: loaded, the file without errors, the preview seen. It belongs to the job, not to the
 *    sheet: a new sheet keeps the preview.
 * 3. Blech: the front left corner and the surface set after the homing and not used by a cut yet,
 *    every part inside the travel. The travel check belongs here and runs by itself once the
 *    corner is set. Tracing the outline is offered, never waited for (FRAME_REQUIRED).
 *    For a hole pattern (6b, M10, M10b) the step is "Teil": the reference point set with the laser
 *    crosshair stands for the corner, the tour of the holes ("Löcher abfahren") for the outline:
 *    offered and recommended, never waited for; it comes before the surface.
 * 4. Schneidspannung: with a THC connected, or a job that uses one. Done when the THC has the
 *    job's set point (or the job names none), or when the operator chose to cut without height
 *    control while the THC is away.
 * Zeros count as "Vor dem Start" counts them (zeroState); preview and outline come from the same
 * list (preflight), so the steps and the start confirmation never disagree.
 */
import { m } from './i18n/i18n.svelte';
import { num } from './i18n/format';
import { probeZeroBlock } from './jog';
import { clockTime, FRAME_REQUIRED, xyZeroAt, type PreflightItem, type ZeroTimes } from './job/preflight';
import { nextButton, type NextButton } from './next-state';
import { tourMissing, type Tour } from './holes-setup';
import { partText } from './profile/words';
import { sameVolts } from './thc-format';

export type StepId = 'home' | 'job' | 'sheet' | 'thc';

/** The loaded job and the sheet's locked areas (S1), see SetupFacts.onUsed. */
export type OnUsed = 'into' | 'moved' | null;

/** The points of the step "Blech", in their order. */
export type SheetPartId = 'corner' | 'surface' | 'outline';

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
  /** When the homing ended (ms); null when not homed. */
  homedAt: number | null;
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
  /** Why the corner (X/Y zero) may not change while Z may (phase.cornerLock); absent: as zeroLock. */
  cornerLock?: string | null;
  /** The sheet-edge flow is open: the corner is not done until its answer is in. */
  aligning: boolean;
  /** Optionen: "Umriss abfahren" takes the laser crosshair round the outline. */
  traceLaser?: boolean;
  /** The edge measured steeper than usual and waits for "Übernehmen" (degrees); null otherwise. */
  tilt: number | null;
  /** Sheet rotation now (degrees). */
  rotation: number;
  /** "Oberfläche antasten" runs. */
  probing: boolean;
  /** No room below Z for the probe (probeZero), or for the probe test (probeTest). */
  noRoomProbe: boolean;
  noRoomTest: boolean;
  /**
   * The way picked after the last cut (next-sheet.ts): `next` the new sheet lies at the same stop
   * (the corner says so), `more` more parts beside the cut ones on the same sheet, `new` a new
   * sheet (its corner is open, not amber "schon geschnitten"); null when none.
   */
  way?: 'next' | 'more' | 'new' | null;
  /** "Weitere Teile aus diesem Blech" and the job loaded is still the one that was cut. */
  cutAgain?: boolean;
  /**
   * Why the loaded job may not run for the sheet's locked areas: `into` it cuts into one, `moved`
   * the corner or angle is new since they were cut; null when it may.
   */
  onUsed?: OnUsed;
  /** The free sheet shape (Design-Konzept 4a), when the step "Blech" is set to it; null: Rechteck. */
  form?: FormFacts | null;
  /** The loaded job is a hole pattern (6b): the step is "Teil"; null otherwise. */
  holes?: HoleFacts | null;
}

/** A hole pattern at the machine (holes-setup.ts). */
export interface HoleFacts {
  tour: Tour;
  /** When the tour ended; null when not toured for this reference. */
  tourAt: number | null;
}

/** The free sheet shape as the step "Blech" needs it (sheet-form.svelte.ts). */
export interface FormFacts {
  points: number;
  closed: boolean;
  /** Two lines cross (M9c). */
  crossing: boolean;
  /** "Form übernehmen" done: the X/Y zero lies on the shape. */
  taken: boolean;
  /** Taken before the last homing or reused: point 1 waits to be checked. */
  check: boolean;
  /** The margin (mm). */
  margin: number;
  /** Parts of the job over the margin (0: none, or not known yet). */
  outside: number;
  /** The surface was probed inside the shape and its margin. */
  probeInside: boolean;
}

/** The cut voltage: the job's and the THC's set point. */
export interface ThcFacts {
  /** The job's set point (its line `THC-Soll`); null when it names none or no job is loaded. */
  job: number | null;
  /** The THC's set point; null while the THC is not connected. */
  set: number | null;
  /** Why the THC takes no set point now; null when it does. */
  lock: string | null;
  /** The operator chose to cut while Kerf has no link to the THC. */
  without: boolean;
}

/** The job and what its check found. */
export interface JobFacts {
  /** The loaded job's name; null without a job. */
  name: string | null;
  /** The list "Vor dem Start" of the loaded job (preflight); null without a job. */
  items: PreflightItem[] | null;
  /** Errors of the file itself apart from missing probes: another file fixes them. */
  errors: number;
  /** Pierces with no probe before them ("Antasten einfügen" fixes them, see add-probes). */
  unprobed: number;
  hints: number;
  /** What the travel check says about the corner (X/Y) and the surface (Z); null when fine. */
  travelXY: string | null;
  travelZ: string | null;
  /** A line of the job that cannot be turned with the sheet; null when all can. */
  turn: string | null;
  /** Why "Umriss abfahren" is locked (frameBlock); null when it can run. */
  frame: string | null;
  /** The step "Schneidspannung"; null without one (no THC connected, and the job uses none). */
  thc: ThcFacts | null;
}

export const NO_JOB: JobFacts = {
  name: null,
  items: null,
  errors: 0,
  unprobed: 0,
  hints: 0,
  travelXY: null,
  travelZ: null,
  turn: null,
  frame: null,
  thc: null,
};

export interface SetupStep {
  id: StepId;
  done: boolean;
  /** Why its button is locked; null when it can run. */
  reason: string | null;
  /** The step to do now (the first one not done), also when locked: it is the open one. */
  next: boolean;
  /** Next and free to run: its button is the one accent button (the sheet's sits on its point to do now). */
  primary: boolean;
  /** The state in a few words: "erledigt 12:05", "jetzt dran", the lock reason. */
  state: string;
  /** Amber: hints of the check, pierces without probing, triggered limit switches, no THC. */
  warn: boolean;
  /** Red: the file has errors. */
  bad: boolean;
  /** A fault to fix first, in amber in place of what the step does (triggered limit switches). */
  note: string | null;
}

export interface SheetPart {
  id: SheetPartId;
  done: boolean;
  /** Set, also while the step still waits for it (the corner while the edge flow asks). */
  set: boolean;
  /** The point to do now: its button shows (the accent when the step is next). */
  now: boolean;
  primary: boolean;
  reason: string | null;
  /** Its state beside the name: "12:17 · liegt gerade", "danach", why it is amber. */
  state: string;
  warn: boolean;
  /** Its action runs ("Oberfläche antasten"). */
  busy: boolean;
  /** Offered, never waited for ("Umriss abfahren"). */
  optional: boolean;
  /** Offered and worth doing: the sheet lies turned. */
  recommended: boolean;
}

export interface SheetStep {
  parts: SheetPart[];
  /** In full, why the corner or surface is not done (travel, a line that cannot turn); null when fine. */
  note: string | null;
}

/** The cut voltage line: its values, and which of its buttons it offers. */
export interface ThcStep extends ThcFacts {
  /** "Auf 127 V": the THC is there and has another set point than the job. */
  offerSet: boolean;
  /** "Ohne Verbindung schneiden": the job uses the THC, Kerf has no link to it. */
  offerWithout: boolean;
}

export interface Setup {
  steps: SetupStep[];
  /**
   * The loaded job's name (null: none), how often it ignites without probing, and whether it is
   * the job just cut under "Weitere Teile aus diesem Blech".
   */
  job: { name: string | null; unprobed: number; cutAgain: boolean; onUsed: OnUsed };
  sheet: SheetStep;
  thc: ThcStep | null;
  /** "Nur entsperren": hidden unless locked; then whether it can be tapped. */
  unlock: 'hidden' | 'on' | 'off';
  /** Why "Schwimmer prüfen" is locked; null when it can run. */
  test: string | null;
  /** Every step is done. */
  ready: boolean;
  /** Names of the steps still open. */
  open: string[];
  /** Steps done, for "2 von 4 erledigt". */
  done: number;
}

/** Volts as the step names them: `127`, `127,5`. */
const volts = (v: number) => num(v, 1);

interface Base {
  id: StepId;
  done: boolean;
  reason: string | null;
  warn?: boolean;
  bad?: boolean;
  note?: string | null;
  done$: string;
  /** Its state while open (unless locked). */
  open$?: string | null;
  /** Its state while a step before it is open. */
  wait$?: string | null;
  /** The reason stands under the step's button (the cut voltage), so the state stays what it is now. */
  reasonBelow?: boolean;
}

export function setupSteps(f: SetupFacts, j: JobFacts = NO_JOB): Setup {
  const t = m().machine;
  const s = t.setup;
  const offline = !f.connected ? t.block.notConnected : f.busy ? t.block.job : null;
  const jog = f.alarm && f.jog !== null ? t.block.homeFirst : f.jog;

  // 1. Homing. A switch that reports "triggered" stops it: the wiring comes first.
  const limitNote = f.alarm && f.limits ? s.limits(f.limits) : null;

  // 2. Job: loaded, the file fine, the preview seen. Missing probes are amber: Kerf can add them.
  const loaded = j.name !== null;
  const fileBad = j.errors > 0 || j.unprobed > 0;
  const seen = !!j.items?.find((i) => i.id === 'preview')?.ok;
  // Under "Weitere Teile" the job that was cut would cut the same place again: a new one first.
  const jobDone = loaded && !fileBad && seen && !f.cutAgain && !f.onUsed;
  const hints = j.hints ? m().jobPanel.facts.hints(j.hints) : null;
  const jobState = !loaded
    ? null
    : f.cutAgain
      ? s.cutAgain
      : f.onUsed
      ? (f.onUsed === 'moved' ? s.usedMoved : s.onUsed)
      : j.errors
      ? m().jobPanel.facts.errors(j.errors)
      : j.unprobed
        ? s.unprobed(j.unprobed)
        : jobDone
          ? [j.name, s.previewSeen, hints].filter(Boolean).join(' · ')
          : (hints ?? s.previewOpen);

  // 3. Sheet: the corner, then the surface; the outline is offered.
  const sheet = sheetStep(f, j, jog);
  const [corner, surface] = sheet.parts as [SheetPart, SheetPart, SheetPart];
  const cornerAt = xyZeroAt(f.zero);
  // A hole pattern done without its tour says so in its line, before the start dialog does.
  const untoured = !!f.holes && tourMissing(f.holes.tour);

  const waitJob = jobDone ? null : s.needJob;
  const base: Base[] = [
    {
      id: 'home',
      done: f.homed,
      reason: offline,
      warn: !!limitNote,
      note: limitNote,
      done$: f.homedAt !== null ? s.doneAt(clockTime(f.homedAt)) : s.done,
    },
    {
      id: 'job',
      done: jobDone,
      reason: f.busy ? t.block.job : null,
      warn: loaded && j.errors === 0 && (j.unprobed > 0 || j.hints > 0 || !!f.cutAgain || !!f.onUsed),
      bad: j.errors > 0,
      done$: jobState ?? '',
      open$: jobState,
    },
    {
      id: 'sheet',
      done: corner.done && surface.done,
      // Its points say why they are locked or amber; the step itself only waits for its turn.
      reason: null,
      // Skipping the tour is a choice, not a warning (the start dialog still asks for a tick).
      warn: false,
      done$: f.holes
        ? cornerAt !== null
          ? `${m().machine.part.refAt(clockTime(cornerAt))} · ${untoured ? m().machine.part.notToured : turnText(f.rotation)}`
          : s.done
        : f.form
        ? [f.way === 'more' ? s.sameSheet : null, m().machine.form.doneLine(f.form.points)].filter(Boolean).join(' · ')
        : f.way === 'next'
          ? s.sameStop
          : f.way === 'more'
            ? s.sameSheet
            : cornerAt !== null
            ? `${s.cornerAt(clockTime(cornerAt))} · ${turnText(f.rotation)}`
            : s.done,
      wait$: waitJob,
    },
  ];

  // 4. Cut voltage.
  const v = j.thc;
  let thc: ThcStep | null = null;
  if (v) {
    const linked = v.set !== null;
    const differs = linked && v.job !== null && !sameVolts(v.job, v.set!);
    thc = { ...v, offerSet: differs, offerWithout: !linked && !v.without };
    base.push({
      id: 'thc',
      done: jobDone && (linked ? !differs : v.without),
      reason: differs ? v.lock : null,
      reasonBelow: true,
      warn: !linked && !v.without,
      done$: !linked ? s.thcWithout : v.job !== null ? s.thcSame(volts(v.job)) : s.thcNow(volts(v.set!)),
      open$: !linked ? (v.without ? s.thcWithout : s.thcOff) : s.thcNow(volts(v.set!)),
      wait$: waitJob,
    });
  }

  const next = base.find((st) => !st.done);
  const nextIndex = next ? base.indexOf(next) : base.length;
  const steps = base.map((b, i): SetupStep => {
    const note = b.note ?? null;
    // A lock says its reason: no amber then.
    const warn = !!b.warn && (b.reason === null || !!note);
    const bad = !!b.bad;
    const isNext = b === next;
    // The sheet's accent sits on its point to do now (below), not on the step.
    const primary = isNext && b.reason === null && !note && b.id !== 'sheet';
    const waiting = i > nextIndex && b.wait$ ? b.wait$ : null;
    const state = b.done
      ? b.done$
      : note
        ? s.check
        : bad || warn
          ? (b.open$ ?? s.open)
          : ((b.reasonBelow ? null : b.reason) ?? waiting ?? b.open$ ?? (isNext ? s.next : s.open));
    return { id: b.id, done: b.done, reason: b.reason, next: isNext, primary, state, warn, bad, note };
  });
  const sheetNext = next?.id === 'sheet';
  sheet.parts = sheet.parts.map((p) => ({ ...p, primary: sheetNext && p.now && p.reason === null && !p.busy }));
  return {
    steps,
    job: { name: j.name, unprobed: j.unprobed, cutAgain: loaded && !!f.cutAgain, onUsed: loaded && !f.cutAgain ? (f.onUsed ?? null) : null },
    sheet,
    thc,
    unlock: !f.alarm ? 'hidden' : offline ? 'off' : 'on',
    test: jog ?? (f.noRoomTest ? t.block.zBottom : null),
    ready: !next,
    open: base.filter((b) => !b.done).map((b) => stepName(b.id, !!f.holes)),
    done: base.filter((b) => b.done).length,
  };
}

/** A step's name; the sheet's is "Teil" for a hole pattern. */
export function stepName(id: StepId, holes: boolean): string {
  return holes && id === 'sheet' ? m().machine.part.step : m().machine.setup.steps[id];
}

/** "liegt gerade", "gedreht 22,4°". */
export function turnText(deg: number): string {
  const s = m().machine.setup;
  return Math.abs(deg) < 1e-9 ? s.straight : s.turned(num(Math.abs(deg), 1));
}

/** The points of the step "Blech": corner, surface, outline. */
function sheetStep(f: SetupFacts, j: JobFacts, jog: string | null): SheetStep {
  const t = m().machine;
  const s = t.setup;
  const zeroReason = jog ?? (f.cornerLock !== undefined ? f.cornerLock : f.zeroLock);
  const probeReason =
    probeZeroBlock({ jog, homed: f.homed, noRoom: f.noRoomProbe, zeroLock: f.zeroLock }) ?? (f.aligning ? t.block.aligning : null);

  // The corner: set after the homing and not cut with, the edge flow answered, the job inside the
  // travel and every line of it turned with the sheet. A free shape stands in for it: closed,
  // taken (its corner is the zero), point 1 checked, every part inside its margin.
  const form = f.form ?? null;
  const cornerSet = f.xyOk && (!form || (form.taken && !form.check));
  const travelXY = cornerSet ? j.travelXY : null;
  const turn = cornerSet ? j.turn : null;
  const cornerDone = cornerSet && !f.aligning && !travelXY && !turn && !(form && form.outside > 0);
  // A zero there, but from before, set before the homing or already cut: set it again (amber).
  // Not for a new sheet picked after the cut: its corner is simply the next thing to do. A next
  // part ("Nächstes Teil") lies elsewhere: the zero of the last one is said to be old.
  const old = !form && !cornerSet && !f.aligning && (f.way !== 'new' || !!f.holes) && (f.used || f.wcoKnown || f.unhomed);
  const cornerAt = xyZeroAt(f.zero);
  const shapeState = form ? formState(form, f.xyOk, turn ? s.turnFails : travelXY ? s.travel : null) : '';
  const cornerState = form
    ? f.way === 'more' && cornerDone
      ? `${s.sameSheet} · ${shapeState}`
      : shapeState
    : turn
      ? s.turnFails
      : travelXY
        ? s.travel
        : cornerSet && cornerAt !== null
          ? f.aligning
            ? clockTime(cornerAt)
            : f.way === 'next'
              ? `${s.sameStop} · ${clockTime(cornerAt)}`
              : f.way === 'more'
                ? `${s.sameSheet} · ${clockTime(cornerAt)}`
                : `${clockTime(cornerAt)} · ${turnText(f.rotation)}`
          : old
            ? f.unhomed
              ? s.unhomed
              : f.used
                ? s.cut
                : s.old
            : '';

  // The surface: probed after the homing, inside the travel.
  const travelZ = f.zOk ? j.travelZ : null;
  // On a free shape the probe must have touched the sheet: inside the shape and its margin.
  const offSheet = !!form && f.zOk && !form.probeInside;
  const surfaceDone = f.zOk && !travelZ && !offSheet;
  const outline = j.items?.find((i) => i.id === 'frame') ?? null;
  // A free shape: a wrong laser offset or a missed point shows only when the outline is traced.
  const holes = f.holes ?? null;
  const recommended = f.rotation !== 0 || f.tilt !== null || !!form || !!holes;
  // A hole pattern: the tour comes before the surface while it is neither done nor passed over.
  const tourNow = !!holes && (holes.tour === 'open' || holes.tour === 'touring');
  const now: SheetPartId | null = !cornerDone ? 'corner' : tourNow ? 'outline' : !surfaceDone ? 'surface' : null;
  const notYet = m().preflight.frame.notYet;
  const surfaceState = f.probing
    ? s.probing
    : offSheet
      ? m().machine.form.probedOutside
      : travelZ
        ? s.travel
        : surfaceDone
          ? f.zero.z !== null
            ? s.setAt(clockTime(f.zero.z))
            : s.done
          : now === 'surface'
            ? ''
            : s.later;
  const pt = partText();
  const tourState = (h: HoleFacts) =>
    h.tour === 'done' && h.tourAt !== null
      ? pt.touredAt(clockTime(h.tourAt))
      : h.tour === 'touring'
        ? pt.touring
        : h.tour === 'skipped'
          ? pt.skipped
          : h.tour === 'first'
            ? pt.firstToured
            : s.recommended;
  // Traced before the last corner or cut: it says so in place of "wahlweise".
  const outlineState = holes
    ? tourState(holes)
    : outline?.ok
    ? outline.state
    : outline && outline.state !== notYet
      ? outline.state
      : form
        ? m().machine.form.outlineRecommended
        : recommended
          ? s.recommended
          : f.traceLaser
            ? s.optionalOutlineLaser
            : s.optionalOutline;

  const part = (p: Pick<SheetPart, 'id' | 'done' | 'set' | 'reason' | 'state'> & Partial<SheetPart>): SheetPart => ({
    now: now === p.id,
    primary: false,
    warn: false,
    busy: false,
    optional: false,
    recommended: false,
    ...p,
  });
  const parts = [
    part({
      id: 'corner',
      done: cornerDone,
      set: cornerSet,
      reason: zeroReason,
      state: cornerState,
      warn: (old && zeroReason === null) || !!travelXY || !!turn || (!!form && (form.crossing || form.outside > 0)),
    }),
    part({
      id: 'surface',
      done: surfaceDone,
      set: f.zOk,
      reason: f.probing ? null : probeReason,
      state: surfaceState,
      warn: !!travelZ || offSheet,
      busy: f.probing,
    }),
    holes
      ? part({
          id: 'outline',
          done: holes.tour === 'done' || holes.tour === 'first',
          set: holes.tour === 'done' || holes.tour === 'first',
          reason: j.name === null ? s.needJob : cornerSet ? null : pt.refFirst,
          state: outlineState,
          busy: holes.tour === 'touring',
          optional: true,
          recommended: holes.tour === 'open',
        })
      : part({
          id: 'outline',
          done: !!outline?.ok,
          set: !!outline?.ok,
          reason: j.name === null ? s.needJob : j.frame,
          state: outlineState,
          optional: !FRAME_REQUIRED,
          recommended,
        }),
  ];
  return { parts, note: turn ?? travelXY ?? travelZ };
}

/**
 * The state of the free shape in the line of the step "Blech": how many points and whether it is
 * open, crossing, taken; once taken, a zero that is no longer the shape's (`zeroOk` false: moved,
 * cut with) and a travel or turn finding of the job (`job`) come first.
 */
function formState(form: FormFacts, zeroOk: boolean, job: string | null): string {
  const t = m().machine.form;
  if (form.crossing) return t.crossing;
  if (!form.closed) return `${t.points(form.points)} · ${t.open}`;
  if (!form.taken) return t.shapeLine(form.points, num(form.margin));
  if (form.check) return t.checkState;
  if (!zeroOk) return t.zeroGone;
  if (job) return job;
  if (form.outside > 0) return t.outsideState(form.outside);
  return t.shapeLine(form.points, num(form.margin));
}

/** The step to do now, or null when all are done. */
export function nextStep(s: Setup): SetupStep | null {
  return s.steps.find((st) => st.next) ?? null;
}

export interface StartFacts {
  /** Why the machine takes no job now (offline, busy, not at rest …); null when it does. */
  machine: string | null;
  /** Not connected: no step can be done either. */
  offline: boolean;
  /** The file has errors only another file or "Antasten einfügen" fixes. */
  fileBad: boolean;
  /** The names of the steps still open, in their order. */
  open: string[];
}

/** Step names for a button: all of two, else the first two and how many more (`Referenzfahrt, Job +2`). */
export function nameList(names: string[]): string {
  return names.length <= 2 ? names.join(', ') : `${names.slice(0, 2).join(', ')} +${names.length - 2}`;
}

/**
 * Start in its three looks (rule 1): locked while the file has an error or no machine is there;
 * open while steps are open, naming them ("noch offen: Blech, Schneidspannung ›": on a low screen
 * the list may not show them all; a tap leads to the first); once every step is done, ready
 * (green), or locked with the machine's reason.
 */
export function startButton(f: StartFacts): NextButton {
  const lock = f.fileBad ? m().machine.setup.fileBad : f.offline || f.open.length === 0 ? f.machine : null;
  const b = nextButton({ lock, open: f.open.length });
  return b.state === 'open' ? { ...b, why: m().machine.setup.openSteps(nameList(f.open)) } : b;
}
