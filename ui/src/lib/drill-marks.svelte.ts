/**
 * The flow of "Bohrpunkte markieren" (Entwurf M11) in the step "Blech": optional, it locks
 * nothing and counts in no step. Plasma puts a dot on every start hole in one run; the laser
 * crosshair goes from point to point and the operator punches. The rules and the G-code are in
 * drill-marks.ts. Holes of a part that are drilled later and the dots on the bend lines of a bent sheet (Design-Konzept 19) go the same way.
 */
import { isTauri } from './backend';
import { kindOf } from './cam/cut-overrides';
import { jobCut } from './finish';
import type { Fitting } from './i18n/fitting';
import { m } from './i18n/i18n.svelte';
import { job } from './job/job.svelte';
import { zeroState } from './job/preflight';
import { bendPoints, markPoints, startHoles } from './job/start-holes';
import { machine } from './machine.svelte';
import { hasLaser, moveZ, TRAVEL } from './machine-limits';
import { profiles } from './profile/profile.svelte';
import { fitting, sourceName } from './profile/words';
import { notice } from './notice.svelte';
import { phase } from './phase-state.svelte';
import type { Pt } from './sheet-shape';
import { sheetForm } from './sheet-form.svelte';
import { setup } from './setup-state.svelte';
import { dotAt, dotLines, jobAmps, jobProbe, laserTarget, tourStep, turned, type DrillWay } from './drill-marks';
import { kept } from './store/kept';

const WAY_KEY = 'kerf.drill.way';


/** The laser tour of one job: the point the crosshair is on, the points left behind (punched). */
interface Tour {
  job: number;
  at: number | null;
  /** On the way to this point. */
  going: number | null;
  punched: number[];
}

function loadWay(): DrillWay {
  try {
    return kept.getItem(WAY_KEY) === 'plasma' ? 'plasma' : 'laser';
  } catch {
    return 'laser';
  }
}

/** The texts, for start holes, holes drilled later or bend lines. */
export function drillText() {
  const t = m().machine.drills;
  return drillMarks.onlyBends ? { ...t, ...t.bends } : drillMarks.starts ? t : { ...t, ...t.later };
}

class DrillMarks {
  #holes = $derived(job.program ? startHoles(job.program.lines) : []);
  #bends = $derived(job.program ? bendPoints(job.program.lines) : []);
  #later = $derived(job.program ? markPoints(job.program.lines) : []);
  /** The start holes of the loaded job, the holes drilled later, then the dots on bend lines, turned like the job (work mm), B1 … */
  points = $derived.by((): Pt[] => turned([...this.#holes, ...this.#later, ...this.#bends], job.rotation));
  /** Some are start holes: they have to be drilled before the cut. */
  starts = $derived(this.#holes.length > 0);
  /** Holes drilled later that are not marked so far. */
  marksLeft = $derived.by(() => (this.marked ? 0 : this.#later.filter((_, i) => !this.punched.includes(this.#holes.length + i)).length));
  /** Dots on bend lines not marked so far; the holes come first in the row. */
  bendsLeft = $derived.by(() => (this.marked ? 0 : this.#bends.filter((_, i) => !this.punched.includes(this.#holes.length + this.#later.length + i)).length));
  /** No hole to drill, only bend lines to mark: the words are others. */
  onlyBends = $derived(this.#bends.length > 0 && !this.#holes.length && !this.#later.length);
  /** How the plasma source marks; null when it cannot. */
  marks = $derived(profiles.active.plasma.marking);
  /** The row is offered: the job has start holes, and the machine a way to show them. */
  offered = $derived(this.points.length > 0 && (this.marks !== null || hasLaser()));
  /** What the job is cut with. */
  #jobKind = $derived(kindOf(jobCut(job.text)?.cartridge ?? ''));
  /** What to fit for marking; null when the job's own is right. */
  markFitting = $derived<Fitting | null>(this.marks && this.marks.consumable !== this.#jobKind ? fitting(this.marks.consumable) : null);
  /** What to put back for the job after marking; null when nothing was changed. */
  jobFitting = $derived<Fitting | null>(this.markFitting ? fitting(this.#jobKind) : null);
  open = $state(false);
  #way = $state<DrillWay>(loadWay());
  /** Plasma or laser; without a laser offset only plasma. */
  way = $derived<DrillWay>(this.marks === null ? 'laser' : sheetForm.laserSet ? this.#way : 'plasma');
  /** "FineCut-Kartusche eingesetzt, Powermax auf 9 A" ticked. */
  ticked = $state(false);
  marking = $state(false);
  /** The job (its loadedAt) whose points were marked with plasma: the start dialog asks for the standard cartridge. */
  markedFor = $state<number | null>(null);
  /** "Nochmal markieren" after a run: the plasma form again instead of the done text. */
  again = $state(false);
  #tour = $state<Tour | null>(null);

  /** The tour of the loaded job; another job starts afresh. */
  tour = $derived(this.#tour && this.#tour.job === job.stamps.loadedAt ? this.#tour : null);
  /** The crosshair stands on this point (index), after a move that ended. */
  at = $derived(this.tour?.at ?? null);
  going = $derived(this.tour?.going ?? null);
  punched = $derived(this.tour?.punched ?? []);
  /** Plasma marks were made for the loaded job: put the standard cartridge back. */
  /** The job's current from its header, for "Powermax zurück auf 45 A". */
  amps = $derived(job.program ? jobAmps(job.program.lines) : null);
  /** While the dots run: the point (1-based) the machine is at. */
  markingAt = $derived(this.marking ? dotAt(job.acked, this.points.length) : 0);
  marked = $derived(this.markedFor !== null && this.markedFor === job.stamps.loadedAt);

  /** The probe of the job: plasma dots probe as the cut does. */
  #probe = $derived(job.program ? jobProbe(job.program.lines) : null);
  /** Where the torch stands for the crosshair on each point (machine X/Y); null without a zero. */
  #targets = $derived.by(() => {
    const wco = machine.status?.wco;
    return wco ? this.points.map((p) => laserTarget(p, wco, sheetForm.laser)) : null;
  });

  /** What blocks either way: the machine, a run, an interruption, the corner. */
  #common = $derived.by((): string | null => {
    if (sheetForm.moveBlock) return sheetForm.moveBlock;
    if (phase.interruption) return m().machine.probeHole.block.interrupted;
    if (job.busy && !this.marking && this.going === null) return m().jobRun.refuse.jobRuns;
    if (!machine.status?.wco || !zeroState(setup.zeroFacts).xyOk) return m().machine.setup.noWco;
    return null;
  });

  /** Why the plasma dots cannot run; null when they can. */
  plasmaBlock = $derived.by((): string | null => {
    const t = drillText();
    const c = this.#common;
    if (c) return c;
    if (this.marking) return t.marking;
    if (!zeroState(setup.zeroFacts).zOk) return t.needSurface;
    if (!this.#probe) return t.noProbe;
    const wco = machine.status!.wco!;
    const out = this.points.findIndex(([x, y]) => outside(x + wco.x, y + wco.y));
    if (out >= 0) return t.outside(`B${out + 1}`);
    return this.ticked ? null : this.needTick;
  });
  /** What the tick confirms: the cartridge or nozzle and the current, or only the current. */
  needTick = $derived.by((): string => {
    const t = drillText();
    const f = this.markFitting;
    return !f ? t.needTickAmps : f.nozzle ? t.needTickNozzle : t.needTick;
  });

  /** Why the crosshair cannot go to point `i`; null when it can. */
  laserBlock(i: number): string | null {
    const c = this.#common;
    if (c) return c;
    const to = this.#targets?.[i];
    if (!to) return m().machine.setup.noWco;
    return outside(to[0], to[1]) ? drillText().outside(`B${i + 1}`) : null;
  }

  toggle() {
    this.open = !this.open;
  }

  setWay(w: DrillWay) {
    if (w === 'laser' && !sheetForm.laserSet) return;
    this.#way = w;
    try {
      kept.setItem(WAY_KEY, w);
    } catch {
      /* private mode: the choice holds until the reload */
    }
  }

  /** "B1–B6 markieren": the plasma dots in one run, like a small job. */
  async mark() {
    const probe = this.#probe;
    const mark = this.marks;
    if (this.plasmaBlock || !probe || !mark) return;
    const loaded = job.stamps.loadedAt;
    this.marking = true;
    const why = await job.sequence(dotLines(this.points, probe, mark), () => drillText().marking);
    this.marking = false;
    // Even a stopped run may have fired: the cartridge is the marking one now.
    this.markedFor = loaded;
    this.ticked = false;
    this.again = false;
    if (why) notice.show(`${drillText().stopped}: ${why}`, null, 'warn');
    else notice.show(drillText().marked(this.points.length, this.jobFitting, this.amps, sourceName()));
  }

  /** The crosshair to point `i`: Z up first, then slowly sideways. The point it leaves counts as punched when going on. */
  async go(i: number) {
    const to = this.#targets?.[i];
    if (!to || this.laserBlock(i) || i < 0 || i >= this.points.length) return;
    const t = this.tour ?? { job: job.stamps.loadedAt, at: null, going: null, punched: [] };
    const from = t.at;
    const punched = from !== null && i > from && !t.punched.includes(from) ? [...t.punched, from] : t.punched;
    this.#tour = { ...t, going: i, punched };
    const why = await job.sequence(tourStep(to, moveZ()), () => drillText().moving(i + 1));
    const now = this.#tour;
    if (!now) return;
    this.#tour = { ...now, going: null, at: why ? null : i };
    if (why) notice.show(why, null, 'warn');
  }

  /** Where the tour starts or goes on after "Beenden": the first point not punched yet, else B1. */
  get resumeAt(): number {
    const i = this.points.findIndex((_, k) => !this.punched.includes(k));
    return i < 0 ? 0 : i;
  }

  /** "Weiter": the next point, or at the last one the end of the tour. */
  next() {
    const at = this.at;
    if (at === null) return void this.go(this.resumeAt);
    if (at + 1 < this.points.length) return void this.go(at + 1);
    this.finish();
  }

  /** "Anhalten" while the head moves: as the Stopp of the status bar. */
  halt() {
    if (this.going !== null) void machine.realtime('reset');
  }

  /** "Fertig" at the last point: all punched. */
  finish() {
    const t = this.tour;
    if (!t) return;
    const all = this.points.map((_, k) => k);
    this.#tour = { ...t, at: null, going: null, punched: all };
    notice.show(drillText().allShown(this.points.length));
  }

  /** "Beenden": the tour ends where it is; punched points stay marked. */
  end() {
    const t = this.tour;
    if (t && t.going === null) this.#tour = { ...t, at: null };
  }

  /** The start dialog's tick: the standard cartridge is back, the job's current set. */
  cartridgeBack() {
    this.markedFor = null;
  }

  /** Browser preview only (screenshots): open with `plasma`, or the laser `tour` at B3 with B1 and B2 punched. */
  preview(state: 'plasma' | 'tour') {
    if (isTauri) return;
    this.open = true;
    if (state === 'plasma') this.#way = 'plasma';
    else {
      this.#way = 'laser';
      this.#tour = { job: job.stamps.loadedAt, at: Math.min(2, this.points.length - 1), going: null, punched: [0, 1] };
    }
  }
}

const outside = (x: number, y: number) => x < TRAVEL.x[0] || x > TRAVEL.x[1] || y < TRAVEL.y[0] || y > TRAVEL.y[1];

export const drillMarks = new DrillMarks();
