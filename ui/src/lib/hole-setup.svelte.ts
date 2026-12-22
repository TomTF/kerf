/**
 * The actions of the step "Teil" for a hole pattern (Design-Konzept 6b, M10, M10b): "Bezug hier"
 * (the laser crosshair becomes the work zero), "Löcher mit dem Laser abfahren", "Ohne Abfahren
 * weiter", "Ausrichten" from a second point on the front edge and the surface probed at the first
 * hole. What counts as done is read in setup-state (tourState, zeroForKind), which also has the
 * zero facts; this store keeps what was done.
 */
import { isTauri } from './backend';
import { plate } from './cam/plate.svelte';
import { hashText } from './cam/fingerprint';
import { canAlign, holeTargets, outsideTravel, partAngle, probeTarget, standsAt, tourLines, type TourRecord } from './holes-setup';
import { m } from './i18n/i18n.svelte';
import { job } from './job/job.svelte';
import { xyZeroAt } from './job/preflight';
import type { EdgeError } from './job/transform';
import { machine } from './machine.svelte';
import { notice } from './notice.svelte';
import { phase } from './phase-state.svelte';
import { moveZ } from './machine-limits';
import { partText } from './profile/words';
import { moveToLines } from './sheet-shape';
import { sheetForm } from './sheet-form.svelte';
import { zeroing } from './zeroing.svelte';

class HoleSetup {
  /** How the loaded hole pattern's reference was chosen; null when the job is no hole pattern. */
  how = $derived(job.origin?.kind === 'sheet' ? (job.origin.holes ?? null) : null);
  /** The loaded job is a hole pattern from Schneiden. */
  active = $derived(this.how !== null);
  /** "Ausrichten" is offered: the reference lies on the front edge. */
  alignable = $derived(this.how !== null && canAlign(this.how));
  /** The last "Bezug hier": the X/Y zero time it gave and the laser offset it was measured with. */
  #ref = $state<{ at: number; laser: { x: number; y: number } } | null>(null);
  /** The X/Y zero time "Bezug hier" gave; null when none. It marks that zero as a reference, whatever happens after. */
  refAt = $derived(this.#ref?.at ?? null);
  /** The laser offset is still the one "Bezug hier" was measured with (else the reference is void). */
  laserSame = $derived(!this.#ref || (this.#ref.laser.x === sheetForm.laser.x && this.#ref.laser.y === sheetForm.laser.y));
  /** The last tour or "Ohne Abfahren weiter", for the job, reference, holes and angle it was done with. */
  record = $state<TourRecord | null>(null);
  /** The job (its `loadedAt`) whose first part was toured: "Nächstes Teil" needs no tour. */
  first = $state<number | null>(null);
  /** The laser is on its way round the holes. */
  touring = $state(false);
  /**
   * "Ausrichten" is open, with the refusal of the last point 2, or `ask`: an angle steeper than
   * usual, asked about before it is taken (as in the step "Blech").
   */
  align = $state<{ error: EdgeError | null; ask: number | null } | null>(null);

  /** A point is read at standstill only, as in the free sheet shape. */
  #still = $derived(machine.status?.state.kind === 'idle' ? null : m().machine.form.stillMoving);
  /**
   * Why "Bezug hier" is locked: the torch may not move or the machine is not homed (machine X/Y
   * then mean nothing), it still moves, the corner is locked (an interrupted job, phase rules),
   * a zero is still on its way.
   */
  refBlock = $derived(
    sheetForm.moveBlock ?? this.#still ?? phase.cornerLock ?? (machine.offsetPending ? m().jobPanel.hint.zeroPending : null),
  );
  /** Where the torch stops for the laser on each hole; null without zero or job. */
  #targets = $derived.by(() => {
    const wco = machine.status?.wco;
    const p = job.program;
    return wco && p ? holeTargets(p.contours, wco, sheetForm.laser) : null;
  });
  /** Why the tour cannot run: as for any move, it needs the zero and the job, and every hole in the travel. */
  tourBlock = $derived.by(() => {
    const t = partText();
    if (sheetForm.moveBlock) return sheetForm.moveBlock;
    if (!this.#targets) return m().machine.setup.noWco;
    if (this.touring) return t.touring;
    const out = outsideTravel(this.#targets);
    return out === null ? null : t.outside(out + 1);
  });
  /** Where the torch stands (machine X/Y). */
  #torch = $derived(machine.status?.mpos ? ([machine.status.mpos.x, machine.status.mpos.y] as [number, number]) : null);
  /** Where the surface is probed (torch, machine X/Y): over the first hole. */
  #probeAt = $derived.by(() => {
    const wco = machine.status?.wco;
    const p = job.program;
    return wco && p ? probeTarget(p.contours, wco) : null;
  });
  /** Why the move to the first hole before probing cannot run; null when it can. */
  probeBlock = $derived(
    !this.#probeAt
      ? m().machine.setup.noWco
      : outsideTravel([this.#probeAt]) !== null
        ? m().machine.part.probeOutside
        : standsAt(this.#probeAt, this.#torch)
          ? null
          : sheetForm.moveBlock,
  );
  /** Why point 2 of "Ausrichten" is locked. */
  alignBlock = $derived(this.refBlock ?? (machine.status?.wco ? null : m().machine.setup.noWco));

  /** What a tour or skip is recorded for: this job, reference, program and angle. */
  #facts() {
    return { job: job.stamps.loadedAt, zero: xyZeroAt(machine.zeroTimes), text: hashText(job.text), rotation: job.rotation };
  }

  /** "Bezug hier": the laser crosshair's X/Y becomes the work zero (nothing moves, Z stays). */
  async setRef() {
    const here = sheetForm.here;
    if (!here || this.refBlock) return;
    const laser = { ...sheetForm.laser };
    if (!(await zeroing.zero(['x', 'y'], true, { x: here[0], y: here[1], rot: 0 }))) return;
    const at = xyZeroAt(machine.zeroTimes);
    this.#ref = at === null ? null : { at, laser };
    this.align = null;
  }

  /** "Löcher mit dem Laser abfahren": the crosshair goes to every hole in cut order, Z up first. */
  async tour() {
    const targets = this.#targets;
    if (this.tourBlock || !targets) return;
    const facts = this.#facts();
    this.touring = true;
    const why = await job.sequence(tourLines(targets, moveZ()), () => partText().touring);
    this.touring = false;
    if (why) {
      notice.show(why, null, 'warn');
      return;
    }
    this.record = { ...facts, at: Date.now() };
    // Toured once for this job: the next parts lie at the same place on the table.
    this.first = facts.job;
  }

  /** "Ohne Abfahren weiter": the start confirmation will say so in amber and ask. */
  skip() {
    this.record = { ...this.#facts(), at: null };
  }

  /**
   * "Oberfläche am ersten Loch antasten": the torch over the first hole (Z up first), then the
   * probe. Wherever the tour or the reference left it, it may stand beside the part.
   */
  async probe() {
    const at = this.#probeAt;
    if (!at || this.probeBlock) return;
    if (!standsAt(at, this.#torch)) {
      const why = await job.sequence(moveToLines(at), () => m().machine.form.moving);
      if (why) {
        notice.show(why, null, 'warn');
        return;
      }
    }
    await zeroing.probeZ(plate.options.probeOffset, true);
  }

  alignOpen() {
    if (this.alignable) this.align = { error: null, ask: null };
  }

  alignCancel() {
    this.align = null;
  }

  /** Point 2: the angle of the front edge from the reference (the work zero) to the crosshair. */
  alignPoint2() {
    const here = sheetForm.here;
    const wco = machine.status?.wco;
    if (!this.align || !here || !wco || this.alignBlock) return;
    const r = partAngle([wco.x, wco.y], here);
    if (r.error) this.align = { error: r.error, ask: null };
    else if (r.unusual) this.align = { error: null, ask: r.deg };
    else this.#take(r.deg, false);
  }

  /** "Übernehmen": both points lie on the front edge, the steep angle stands. */
  alignAccept() {
    if (this.align?.ask != null) this.#take(this.align.ask, true);
  }

  /** "Neu messen": point 2 once more. */
  alignAgain() {
    this.align = { error: null, ask: null };
  }

  /** A steep part turns the job a lot: its preview wants a new look then. */
  #take(deg: number, unusual: boolean) {
    if (phase.cornerLock) return;
    job.setRotation(deg);
    if (unusual) job.unseePreview();
    this.align = null;
  }

  /**
   * Browser preview only (screenshots, App.svelte): the tour `done` or `skipped` for the reference
   * set now, `touring` under way, `first` toured at the first part, `align` open.
   */
  preview(state: 'done' | 'skipped' | 'touring' | 'first' | 'align') {
    if (isTauri) return;
    const facts = this.#facts();
    if (state === 'done') this.record = { ...facts, at: Date.now() - 60_000 };
    if (state === 'skipped') this.record = { ...facts, at: null };
    if (state === 'touring') this.touring = true;
    if (state === 'first') this.first = facts.job;
    if (state === 'align') this.align = { error: null, ask: null };
  }
}

export const holeSetup = new HoleSetup();
