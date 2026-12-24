import { isTauri } from './backend';
import { CRATER, plate } from './cam/plate.svelte';
import { cutsIntoUsed } from './cam/used-area';
import { m } from './i18n/i18n.svelte';
import { addProbes, probeFrom, probeRefusalText, probeTo } from './job/add-probes';
import { zeroZAtTop } from './job/checks';
import { job } from './job/job.svelte';
import { frameBlock, preflight, restTimes, xyZeroAt, zeroState, zeroUnhomed, type ZeroFacts } from './job/preflight';
import { holeSetup } from './hole-setup.svelte';
import { tourState, zeroForKind, type Tour } from './holes-setup';
import { hashText } from './cam/fingerprint';
import { readProgram } from './job/program';
import { edgeAngle, type EdgeError } from './job/transform';
import { num } from './i18n/format';
import { jogBlock, probeTest, probeZero } from './jog';
import { machine } from './machine.svelte';
import { moreJob, sheetZero } from './next-sheet';
import { notice } from './notice.svelte';
import { phase } from './phase-state.svelte';
import { profiles } from './profile/profile.svelte';
import { setupSteps, type FormFacts, type OnUsed } from './setup';
import { sheetForm } from './sheet-form.svelte';
import { laserPoint } from './sheet-shape';
import { hasThc } from './machine-limits';
import { thc } from './thc.svelte';
import { jobThcTarget } from './thc-format';
import { zeroing } from './zeroing.svelte';

/**
 * "Ausrichten" (Design-Konzept M6): point 1 on the front left corner becomes the corner, point 2
 * further right on the front edge gives the angle. An angle steeper than usual is asked about
 * (`ask`) before it is taken.
 */
export type Align =
  | { step: 1 }
  | { step: 2; p1: [number, number]; error: EdgeError | null }
  | { step: 'ask'; p1: [number, number]; p2: [number, number]; deg: number };

/**
 * Browser preview only: `?edge=1`/`?edge=2` opens a step of "Ausrichten", `?edge=3` step 2 with
 * point 2 too close, `?edge=tilt` the question after a sheet measured 22.4° off (screenshots).
 */
function previewAlign(): Align | null {
  if (isTauri || typeof location === 'undefined') return null;
  const edge = new URLSearchParams(location.search).get('edge');
  if (edge === '1') return { step: 1 };
  if (edge === '2') return { step: 2, p1: [180, 120], error: null };
  if (edge === '3') return { step: 2, p1: [440, 230], error: null };
  if (edge === 'tilt') return { step: 'ask', p1: [180, 120], p2: [180 + 400 * Math.cos(0.391), 120 + 400 * Math.sin(0.391)], deg: 22.4 };
  return null;
}

/**
 * The live state of the phase Einrichten and of the start confirmation: the list "Vor dem Start"
 * (preflight) and the steps made from it (setupSteps), and the actions of the steps.
 */
class SetupState {
  /**
   * The edge flow and the machine it was opened on (session and homing). A disconnect, a reconnect
   * or a new homing closes it: its points say nothing about that machine. The preview's (key null)
   * stays.
   */
  #align = $state<{ a: Align; key: string | null } | null>(((a) => (a ? { a, key: null } : null))(previewAlign()));
  #key() {
    return `${machine.session}:${machine.homedAt ?? ''}`;
  }
  /** The edge flow ("Ausrichten"); null while closed. Other zero buttons stay locked while it is open. */
  get align(): Align | null {
    const o = this.#align;
    if (!o) return null;
    if (o.key !== null && (machine.link !== 'connected' || o.key !== this.#key())) return null;
    return o.a;
  }
  set align(a: Align | null) {
    this.#align = a ? { a, key: this.#key() } : null;
  }
  /** The edge flow is open. */
  get aligning() {
    return this.align !== null;
  }
  /** "Ohne Verbindung schneiden" for this job (its text) while the THC is away; null when not chosen. */
  #without = $state<string | null>(null);
  /** The inputs should show (step 1 asks for them for triggered limit switches): the view opens their tab. */
  inputsOpen = $state(false);
  /** Why jogging and zeroing are locked now; null when they can run. */
  jog = $derived(jogBlock({ connected: machine.link === 'connected', stale: machine.stale, run: job.run, state: machine.status?.state.kind }));
  /**
   * A rest job goes on with the zero of the run it continues: no "schon geschnitten" for that run,
   * only for a run of the rest job itself (see restTimes).
   */
  rest = $derived(restTimes(job.stamps.doneAt, job.restMade));
  /** Every pierce of the whole job probes first. */
  probesAll = $derived.by(() => {
    // The next sheet gets the whole job, also after a rest job.
    const p = job.fullProgram ?? job.program;
    return !!p && p.contours.every((c) => c.probed);
  });
  /**
   * Under "Weitere Teile aus diesem Blech": the loaded job is the one cut, a new one beside it, a
   * file, or any job once the corner or angle is new (moreJob).
   */
  more = $derived(
    moreJob(phase.choice, job.origin, job.full?.text ?? job.text, { x: machine.zeroTimes.x, y: machine.zeroTimes.y, rotation: job.rotation }),
  );
  /**
   * Why the loaded job may not run on this sheet for its locked areas (S1); null when it may. Also
   * without "Weitere Teile" (the areas are kept over a restart): a job that cuts into one is held.
   * The job that was cut itself says so on its own (cutAgain).
   */
  onUsed = $derived.by((): OnUsed => {
    if (!plate.used.length || !job.program || this.more === 'cut') return null;
    if (this.more === 'moved') return 'moved';
    // The old cut's metal reaches half its kerf and the pierce crater past its centre line (as the
    // clearance between parts counts them).
    const reach = (plate.cut?.kerf ?? 1.5) / 2 + CRATER;
    return cutsIntoUsed(job.program.contours.map((c) => c.bbox), plate.used, plate.room.gap, reach) ? 'into' : null;
  });
  /**
   * The zero facts; after Fertig as the way picked says (next sheet at the same stop, more parts
   * from this sheet, a new sheet). A hole pattern's reference and a sheet corner are zeros of
   * different kinds (zeroForKind).
   */
  zeroFacts = $derived<ZeroFacts>(
    zeroForKind(
      sheetZero(
        {
          zTop: job.wco !== null && zeroZAtTop(job.wco[2]),
          zero: machine.zeroTimes,
          unhomed: zeroUnhomed(machine.zero, machine.status?.wco),
          // A rest job goes on with the zero of the run it continues: only its own runs count.
          cutAt: job.restMade ? this.rest.doneAt : machine.cutAt,
          doneAt: this.rest.doneAt,
          restAfter: this.rest.restAfter,
        },
        phase.choice,
        this.probesAll,
        this.more,
      ),
      holeSetup.active,
      holeSetup.refAt,
      holeSetup.laserSame,
    ),
  );
  /**
   * Why the machine cannot take the job now, in a few words; null when it can. Start and the start
   * dialog of the next sheet lock with it.
   */
  startBlock = $derived.by(() => {
    const b = m().machine.block;
    if (job.busy) return job.task ?? b.job;
    if (machine.link !== 'connected') return b.notConnected;
    if (machine.status?.state.kind !== 'idle' || machine.stale) return b.notReady;
    if (machine.offsetPending) return m().jobPanel.hint.zeroPending;
    if (!job.wco) return m().machine.setup.noWco;
    if (job.errors.length) return m().jobPanel.facts.errors(job.errors.length);
    return null;
  });
  /** Limit switches that report "triggered", e.g. `X, Y`. */
  limits = $derived(
    (['X', 'Y', 'Z'] as const).filter((a) => machine.status?.pins[`limit${a}`]).join(', '),
  );
  /** Why "Umriss abfahren" is locked (also without a connection: the button must not look ready). */
  frame = $derived.by(() => {
    const idle = machine.link === 'connected' && machine.status?.state.kind === 'idle' && !machine.stale;
    return frameBlock({
      connected: machine.link === 'connected',
      idle,
      running: job.run === 'running',
      travelOk: job.checks?.xyTravelOk ?? false,
      offsetPending: machine.offsetPending,
    });
  });
  /** The job's set point, when it names one (Kerf's own jobs). */
  #jobVolts = $derived(job.name === null ? null : jobThcTarget(job.text));
  /** The THC reports: its set point counts. */
  #thcSet = $derived(thc.link === 'connected' && !thc.stale && thc.status ? thc.status.target : null);
  /** Set point of the job and of the THC, when both are known (preflight, start confirmation). */
  thcFacts = $derived(this.#jobVolts !== null && this.#thcSet !== null ? { job: this.#jobVolts, set: this.#thcSet } : null);
  /**
   * The step "Schneidspannung": with a THC connected, or a job that uses one (it switches it on or
   * names a set point); null otherwise, and for a machine without a THC.
   */
  thcStep = $derived.by(() => {
    if (!hasThc()) return null;
    const uses = this.#jobVolts !== null || !!job.program?.moves.some((mv) => mv.thc);
    if (this.#thcSet === null && !uses) return null;
    return {
      job: this.#jobVolts,
      set: this.#thcSet,
      lock: thc.editable ? null : m().thcPanel.onlyWhenOff,
      without: this.#without !== null && this.#without === (job.full?.text ?? job.text),
    };
  });
  /** Pierces of the loaded job with no probe before them, as the check counts them. */
  unprobed = $derived(job.errors.filter((f) => f.unprobed).length);
  /**
   * The job's extent on the sheet before the rotation turns it (the sheet picture turns both);
   * null without a job.
   */
  jobBounds = $derived.by(() => {
    if (job.name === null) return null;
    return job.rotation ? readProgram(job.text).bounds : (job.program?.bounds ?? null);
  });
  /** "Vor dem Start" of the loaded job; null without one. */
  items = $derived(
    job.program
      ? preflight({
          homed: machine.homed,
          wcoKnown: job.wco !== null,
          ...this.zeroFacts,
          loadedAt: job.stamps.loadedAt,
          previewSeen: job.stamps.previewSeen,
          framedAt: job.stamps.framedAt,
          thc: this.thcFacts,
        })
      : null,
  );
  /** The free sheet shape for the step "Blech"; null while it is set to Rechteck. */
  form = $derived.by((): FormFacts | null => {
    const f = sheetForm;
    if (!f.free) return null;
    return {
      points: f.points.length,
      closed: f.closed,
      crossing: f.crossing !== null,
      taken: f.taken !== null,
      check: f.check,
      margin: f.margin,
      outside: f.outsideCount,
      probeInside: f.probeInside,
    };
  });
  /**
   * A hole pattern (6b): the tour of its holes for the reference set now (the X/Y zero while it
   * counts); null for any other job.
   */
  holeTour = $derived.by((): Tour | null => {
    if (!holeSetup.active) return null;
    const xyOk = zeroState(this.zeroFacts).xyOk;
    return tourState({
      job: job.stamps.loadedAt,
      zero: xyOk ? xyZeroAt(machine.zeroTimes) : null,
      text: hashText(job.text),
      rotation: job.rotation,
      record: holeSetup.record,
      first: holeSetup.first,
      touring: holeSetup.touring,
    });
  });
  /** Errors of the file itself (another file fixes them); the travel errors belong to the sheet. */
  fileErrors = $derived(job.errors.filter((f) => (f.fix ?? 'sheet') === 'sheet').length);
  current = $derived.by(() => {
    const travel = (fix: 'zero' | 'zeroZ') => job.errors.find((f) => f.fix === fix && !f.turn)?.text ?? null;
    const turn = job.errors.find((f) => f.turn);
    return setupSteps(
      {
        connected: machine.link === 'connected',
        busy: job.busy,
        jog: this.jog,
        alarm: machine.status?.state.kind === 'alarm',
        limits: this.limits,
        homed: machine.homed,
        homedAt: machine.homedAt,
        wcoKnown: job.wco !== null,
        ...zeroState(this.zeroFacts),
        zero: machine.zeroTimes,
        unhomed: !!this.zeroFacts.unhomed,
        zeroLock: phase.zeroLock,
        cornerLock: phase.cornerLock,
        aligning: this.aligning,
        traceLaser: sheetForm.traceWithLaser,
        tilt: this.align?.step === 'ask' ? this.align.deg : null,
        rotation: job.rotation,
        probing: zeroing.probing,
        noRoomProbe: !probeZero(machine.status?.mpos, plate.options.probeOffset),
        noRoomTest: !this.#testLines(),
        way: phase.choice?.way === 'more' ? (this.more === 'cut' || this.more === 'beside' ? 'more' : null) : (phase.choice?.way ?? null),
        cutAgain: this.more === 'cut',
        onUsed: this.onUsed,
        // A part on the table has no sheet shape: its reference stands for the corner.
        form: holeSetup.active ? null : this.form,
        holes: this.holeTour ? { tour: this.holeTour, tourAt: this.holeTour === 'done' ? (holeSetup.record?.at ?? null) : null } : null,
      },
      {
        name: job.program ? (job.name ?? '') : null,
        items: this.items,
        // Each pierce without a probe is one error of the check: the step counts them apart.
        errors: Math.max(0, this.fileErrors - this.unprobed),
        unprobed: this.unprobed,
        hints: job.hints.length,
        travelXY: travel('zero'),
        travelZ: travel('zeroZ'),
        turn: turn ? (turn.line ? `${turn.text} (${m().sim.line(turn.line)})` : turn.text) : null,
        frame: this.frame,
        thc: this.thcStep,
      },
    );
  });
  /**
   * No X/Y zero to read a work position from: a free sheet shape not taken yet (4a), or a hole
   * pattern without its reference (M10, after "Nächstes Teil"). Werkstück X/Y show a dash then,
   * in the position panel and the status bar alike.
   */
  noXY = $derived(holeSetup.active ? !this.current.sheet.parts.find((p) => p.id === 'corner')?.set : sheetForm.free && !sheetForm.taken);

  home() {
    void machine.send('$H');
  }

  /** Unlocks without homing (`$X`): the machine does not learn where it is. */
  unlock() {
    void machine.send('$X');
  }

  /** "Oberfläche antasten" at the current X/Y; its undo stays on the point's line (no notice). */
  async probeZ() {
    // Where it probes (probing moves Z only): on a free shape the surface counts only when that
    // lies on the sheet, and only once the probe gave the Z zero.
    const p = machine.status?.mpos;
    const at: [number, number] | null = p ? [p.x, p.y] : null;
    const r = await zeroing.probeZ(plate.options.probeOffset, true);
    if (r && at) sheetForm.probed(at);
  }

  /**
   * "Ecke hier": the front left corner is the X/Y zero, where the laser crosshair or the torch
   * stands; its undo stays on the point's line (no notice).
   */
  zeroXY() {
    void this.#zeroCorner();
  }

  /** "Auf 127 V": the THC takes the job's set point; a refusal says why. */
  async setThc() {
    const target = this.thcFacts?.job;
    if (target === undefined) return;
    const why = await thc.set({ targetVolts: target });
    if (why) notice.show(why, null, 'warn');
  }

  /** "Ohne Verbindung schneiden" (asked first): this job runs without Kerf's link to the THC. */
  cutWithoutThc() {
    // For the job as a whole: a rest job and the whole job after it are one job.
    this.#without = job.full?.text ?? job.text;
  }

  /**
   * "Antasten einfügen": the loaded file with a probe before every pierce that has none, as the
   * job (the file itself stays as it is). The probe is the one Kerf's own jobs do, with the
   * heights and feed of Schneiden; it searches as deep as the file's own probe, else 20 mm (the
   * sheet thickness of Schneiden says nothing about this file), and the notice says how deep.
   */
  addProbes() {
    const o = plate.options;
    const depth = probeTo(job.text);
    const r = addProbes(job.text, { from: probeFrom(o), to: depth.to, feed: o.probeFeed, offset: o.probeOffset });
    if (typeof r === 'string') {
      notice.show(probeRefusalText(r), null, 'warn');
      return;
    }
    if (!r.count) return;
    if (!job.load(job.name ?? '', r.text, job.origin ?? { kind: 'file' })) {
      const t = m().jobRun.refuse;
      notice.show(job.stopPoint ? t.interrupted : t.stillRunning, null, 'warn');
      return;
    }
    notice.show(m().machine.setup.probeBox.added(r.count, num(-depth.to)));
  }

  /** "Ausrichten": opens the edge flow at point 1. */
  alignOpen() {
    this.align = { step: 1 };
  }

  alignCancel() {
    this.align = null;
  }

  /**
   * Where the corner is looked for (machine X/Y): the laser crosshair when Optionen say so (and a
   * laser offset is entered), else the torch; null without a report.
   */
  #here(): [number, number] | null {
    const p = machine.status?.mpos;
    return p ? laserPoint(p, sheetForm.cornerWithLaser ? sheetForm.laser : { x: 0, y: 0 }) : null;
  }

  /** The corner at #here(): with the laser the offset is placed on its crosshair (nothing moves). */
  #zeroCorner(): Promise<boolean> {
    const here = this.#here();
    return sheetForm.cornerWithLaser && here ? zeroing.zero(['x', 'y'], true, { x: here[0], y: here[1], rot: 0 }) : zeroing.zero(['x', 'y'], true);
  }

  /** At rest and free to take a zero (not jogging: the controller refuses G10 then). */
  #still(): boolean {
    return this.jog === null && machine.status?.state.kind === 'idle' && !machine.offsetPending;
  }

  /** Point 1 and 2 of "Ausrichten" wait for a machine that stands still: why not yet, or null. */
  get alignWait(): string | null {
    return this.#still() ? null : m().machine.edge.still;
  }

  /**
   * Point 1: the corner becomes the X/Y zero; the rotation turns the job around it. Step 2 comes
   * only once the controller shows the new zero: a refused one leaves the flow at point 1.
   */
  async alignPoint1() {
    // An interrupted job keeps its corner and angle (zero() refuses then, and says why).
    const here = this.#here();
    if (this.align?.step !== 1 || !here || !this.#still()) return;
    const taken = await this.#zeroCorner();
    if (taken && this.align?.step === 1) this.align = { step: 2, p1: here, error: null };
  }

  /** Point 2: the angle of the front edge; one steeper than usual is asked about first. */
  alignPoint2() {
    const a = this.align;
    const here = this.#here();
    if (a?.step !== 2 || !here || !this.#still() || zeroing.refused(['x', 'y'])) return;
    const r = edgeAngle(a.p1, here);
    if (r.error) this.align = { ...a, error: r.error };
    else if (r.unusual) this.align = { step: 'ask', p1: a.p1, p2: here, deg: r.deg };
    else this.#take(r.deg, false);
  }

  /** "Übernehmen": both points lie on the front edge, the steep angle stands. */
  alignAccept() {
    if (this.align?.step === 'ask') this.#take(this.align.deg, true);
  }

  /** "Neu messen": back to point 1. */
  alignAgain() {
    this.align = { step: 1 };
  }

  /** The angle is taken. An unusual one wants the preview seen again: the job turned a lot. */
  #take(deg: number, unusual: boolean) {
    if (zeroing.refused(['x', 'y'])) return;
    job.setRotation(deg);
    if (unusual) job.unseePreview();
    this.align = null;
  }

  /** Loads the picked file; a refusal says why instead of doing nothing. */
  async #loadFile(file: File) {
    if (await job.loadFile(file)) return;
    const t = m().jobRun.refuse;
    notice.show(job.stopPoint ? t.interrupted : t.stillRunning, null, 'warn');
  }

  /** Opens a G-code file as the job ("Datei öffnen", "Anderer"). */
  pickFile() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.nc,.gcode,.ngc,.tap,.txt';
    input.onchange = () => {
      const file = input.files?.[0];
      if (file) void this.#loadFile(file);
    };
    input.click();
  }

  #testLines() {
    const st = machine.status;
    return probeTest(st?.mpos, profiles.active.equipment.ohmic ? { closed: !!st && (st.pins.probe || st.pins.toolsetter), floor: job.probeFloor } : null);
  }

  /** Down until the float switch triggers and back up; sets nothing. */
  testProbe() {
    const lines = this.#testLines();
    if (lines) void job.testProbe(lines);
  }
}

export const setup = new SetupState();
