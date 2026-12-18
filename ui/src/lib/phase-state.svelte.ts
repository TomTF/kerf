import { plate } from './cam/plate.svelte';
import { job } from './job/job.svelte';
import { machine } from './machine.svelte';
import { choiceNow, type SheetChoice, type Way } from './next-sheet';
import { cornerLock, interruption, machinePhase, stopReason, zeroLock } from './phase';

/**
 * The live phase of the machine view (see phase.ts) and, while a job is interrupted, its facts.
 * It also holds the work zero and the sheet rotation while interrupted: the machine store refuses
 * every line that would move the zero (lockOffsets), whichever button or console line sends it,
 * and the job store every new angle (lockRotation).
 */
class PhaseState {
  /**
   * The way on picked in Fertig (next-sheet.ts); it holds until another cut ends. One only looked
   * at (the start dialog open) holds only while the run's end is still there: a job loaded again,
   * even the same one, ends Fertig and with it the dialog.
   */
  #choice = $state<SheetChoice | null>(null);
  choice = $derived.by(() => {
    const c = choiceNow(this.#choice, machine.cutAt, job.full?.text ?? job.text);
    return c?.pending && !job.outcome ? null : c;
  });
  current = $derived(
    machinePhase({
      jobRuns: job.kind === 'job' && job.busy,
      held: machine.status?.state.kind === 'hold',
      stopped: job.stopPoint !== null,
      outcome: job.outcome,
      refused: job.note?.kind === 'refused',
      left: this.choice !== null && !this.choice.pending,
    }),
  );
  /** Contour, cause and lock of the interruption; null in every other phase. */
  interruption = $derived.by(() => {
    const stop = job.stopPoint;
    if (this.current !== 'interrupted' || !stop) return null;
    const connected = machine.link === 'connected';
    return interruption({
      stop,
      // The switch may report only after the run's end came in: the alarm's own switches then.
      reason: stopReason({ ...stop, limits: stop.limits || (stop.cause === 'alarm' ? machine.alarmLimits : '') }),
      resumedAt: job.resumedAt,
      total: (job.fullProgram ?? job.program)?.contours.length ?? 0,
      alarm: machine.alarm !== null || machine.status?.state.kind === 'alarm',
      homed: machine.homed,
      homedAt: machine.homedAt,
      wco: job.wco,
      probes: !!(job.fullProgram ?? job.program)?.contours.every((c) => c.probed),
      target: machine.target,
      connected,
      idle: connected && machine.status?.state.kind === 'idle' && !machine.stale,
    });
  });
  /** Why zeroing and a new sheet angle are locked now (any axis, any button); null when they may be done. */
  zeroLock = $derived(zeroLock({ phase: this.current, resumedAt: job.resumedAt }));
  /** Why the X/Y zero (the corner) and a new sheet angle are locked now; Z may still be zeroed. */
  cornerLock = $derived(
    cornerLock({ phase: this.current, resumedAt: job.resumedAt, usedMore: this.choice?.way === 'more' && plate.used.length > 0 }),
  );

  constructor() {
    machine.lockOffsets(
      () => this.zeroLock,
      () => this.cornerLock,
    );
    job.lockRotation(() => this.cornerLock);
  }

  /**
   * Fertig: the operator picked a way on; back to Einrichten until the next cut ends. `pending`:
   * only looked at (the start dialog of the next sheet), Fertig stays until `take`.
   */
  choose(way: Way, pending = false) {
    if (this.current !== 'finished') return;
    const text = job.full?.text ?? job.text;
    const more = way === 'more' ? { cut: text, sheet: { ...machine.zeroTimes, rotation: job.rotation } } : {};
    this.#choice = { way, after: machine.cutAt, at: Date.now(), ...(pending ? { pending: { text } } : {}), ...more };
  }

  /**
   * "Neues Blech …" in Schneiden after "Weitere Teile aus diesem Blech": another sheet now, so
   * corner and surface are set anew, as after "Neues Blech einrichten".
   */
  sheetChanged(): SheetChoice | null {
    const c = this.choice;
    if (c?.way !== 'more') return null;
    this.#choice = { way: 'new', after: c.after, at: Date.now() };
    return c;
  }

  /**
   * Undo of a new sheet: the way picked before (`c`, with its zero time and angle; null: none, back
   * to Fertig), as long as it still follows the same cut.
   */
  restoreChoice(c: SheetChoice | null) {
    const now = this.choice;
    if (this.current !== 'setup' || !now || now.after !== machine.cutAt) return;
    if (c && c.after !== now.after) return;
    this.#choice = c;
  }

  /** The way looked at is taken ("Starten"): Fertig ends. */
  take() {
    const c = this.choice;
    if (c?.pending) this.#choice = { way: c.way, after: c.after, at: c.at };
  }

  /** The start dialog of the next sheet was cancelled: back to Fertig. */
  unchoose() {
    this.#choice = null;
  }

}

export const phase = new PhaseState();
