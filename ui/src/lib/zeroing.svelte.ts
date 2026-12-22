import { m } from './i18n/i18n.svelte';
import { job } from './job/job.svelte';
import { probeZero, zeroHere, type Axis } from './jog';
import { machine } from './machine.svelte';
import { notice, undoAction } from './notice.svelte';
import { phase } from './phase-state.svelte';
import { axisList, backAtBefore, probedText, probeFailedText, settle, takeUndo, undoBlock, undoLine, undoText, zeroResult, type ZeroUndo } from './zero-undo';

/**
 * After "Z antasten" the controller took the G10 (the sequence ended without error): the new
 * offset shows with the next report or two, the same offset again never does (ms).
 */
const PROBED_WAIT_MS = 1500;

/** Why zeroing `axes` is locked: X or Y by the corner lock, Z alone by the zero lock. */
const lockFor = (axes: readonly Axis[]) => (axes.some((a) => a !== 'z') ? phase.cornerLock : phase.zeroLock);

/**
 * "Null", "Nullpunkt X/Y" and "Z antasten" with an undo. The undo comes once the controller shows
 * the new offset: in the notice bar, or for a zero set in "Ablauf" (`inline`) on that step's done
 * line, for as long as it is still possible (see inlineUndo). A zero the controller did not take
 * gets an amber notice instead. "Rückgängig" checks again when tapped, and the sheet rotation
 * follows only once the old offset shows again.
 */
class Zeroing {
  /** "Z antasten" runs, until its new offset showed. */
  probing = $state(false);
  /** Counts the zeros sent: an answer to an older one is late and changes nothing. */
  #seq = 0;
  /** The id of the notice that offers the undo. */
  #offered: number | null = null;
  /** The undo a step of "Ablauf" offers on its done line; null when none. */
  inline = $state.raw<ZeroUndo | null>(null);
  #listening = false;

  /**
   * Sets the work zero of `axes` here. X and Y together are a new sheet corner: the old sheet's
   * rotation goes, once the controller shows the new corner (a refused one keeps it). The same
   * corner again keeps it too. `inline`: set from "Ablauf", which offers the undo itself (no notice).
   * Resolves true once the controller shows the zero here (new, or already there); false when it
   * was refused or dropped.
   * `at`: the X/Y zero goes on that machine position instead of here (G10 L2, nothing moves), and
   * the sheet takes the rotation `at.rot` (the corner of a free sheet shape, a found place).
   */
  async zero(axes: Axis[], inline = false, at: { x: number; y: number; rot: number } | null = null): Promise<boolean> {
    if (this.refused(axes)) return false;
    this.#listen();
    this.#withdraw();
    const seq = ++this.#seq;
    // A switch or reconnect while waiting drops the result: it says nothing about the new machine.
    const session = machine.session;
    const st = machine.status;
    const corner = axes.includes('x') && axes.includes('y');
    const sheet = corner ? { rotation: job.rotation, stamps: $state.snapshot(job.stamps) } : null;
    // Placed on a position: it is "already there" when the offset is that position.
    const wpos = at && st?.wco && st.wpos ? { ...st.wpos, x: st.wco.x - at.x, y: st.wco.y - at.y } : st?.wpos;
    const u = st?.wco && wpos ? takeUndo(axes, st.wco, wpos, $state.snapshot(machine.zero), sheet, job.starts, session) : null;
    // The offset the line gives: the place itself (L2), or work 0 where the torch stands (L20).
    const expected = at ? { x: at.x, y: at.y } : st?.mpos ? Object.fromEntries(axes.map((a) => [a, st.mpos![a]])) : undefined;
    const sent = machine.setOffset(at ? `G10 L2 P1 X${fmt(at.x)} Y${fmt(at.y)} G21` : zeroHere(axes), expected);
    const wco = await machine.whenOffsetSettled();
    await sent;
    if (!u || seq !== this.#seq || session !== machine.session) return false;
    const result = zeroResult(u, wco, false);
    if (result === 'taken') {
      if (corner) job.setRotation(at?.rot ?? 0);
      this.#offer(settle(u, wco!), inline);
    } else if (result === 'same' && corner && at) job.setRotation(at.rot);
    else if (result === 'refused') notice.show(m().machine.zeroing.refused(axisList(axes)), null, 'warn');
    return result === 'taken' || result === 'same';
  }

  /**
   * "Z antasten": probes down at the current X/Y and puts Z0 on the sheet surface (see probeZero).
   * Sent as a sequence like the probe test, so Stopp ends it and the console waits.
   */
  async probeZ(switchTravel: number, inline = false): Promise<'taken' | 'same' | null> {
    const st = machine.status;
    const lines = probeZero(st?.mpos, switchTravel);
    if (!lines || !st?.wco || !st.wpos || this.probing || this.refused(['z'])) return null;
    this.#listen();
    this.#withdraw();
    const seq = ++this.#seq;
    const session = machine.session;
    // A probe that lands where the last one did changes nothing: no amber "nicht übernommen".
    const u = { ...takeUndo(['z'], st.wco, st.wpos, $state.snapshot(machine.zero), null, job.starts, session), already: true };
    this.probing = true;
    try {
      const why = await job.sequence(lines, () => m().machine.probingZ);
      if (seq !== this.#seq || session !== machine.session) return null;
      if (why !== null) {
        notice.show(probeFailedText(why), null, 'warn');
        return null;
      }
      machine.offsetTaken(['z'], u.before, PROBED_WAIT_MS);
      const wco = await machine.whenOffsetSettled();
      if (seq !== this.#seq || session !== machine.session) return null;
      const result = zeroResult(u, wco, false);
      if (result === 'taken') this.#offer(settle(u, wco!), inline, probedText());
      else if (!inline) notice.show(probedText());
      return result === 'taken' || result === 'same' ? result : null;
    } finally {
      this.probing = false;
    }
  }

  /** Puts the zero before `u` back, if that still fits. Sends G10 L2 only: nothing moves. */
  async undo(u: ZeroUndo) {
    this.#offered = null;
    if (this.inline === u) this.inline = null;
    const why = undoBlock(u, { wco: machine.status?.wco, idle: this.#idle(u.axes), starts: job.starts, session: machine.session });
    if (why) {
      notice.show(m().machine.zeroing.notUndone(why), null, 'warn');
      return;
    }
    const seq = ++this.#seq;
    const sent = machine.restoreOffset(undoLine(u), u.stamp);
    const wco = await machine.whenOffsetSettled();
    await sent;
    if (seq !== this.#seq || u.session !== machine.session) return;
    if (!backAtBefore(u, wco)) notice.show(m().machine.zeroing.oldNotTaken, null, 'warn');
    else if (u.sheet) job.restoreRotation(u.sheet.rotation, u.sheet.stamps);
  }

  /**
   * The undo on the done line of a step that set `axes`: while it can still be done, apart from
   * the machine being at rest (its button waits then); null once a job, another zero or a
   * reconnect voided it.
   */
  inlineUndo(axes: Axis[]): { run: () => void; ready: boolean } | null {
    const u = this.inline;
    if (!u || u.axes.join() !== axes.join()) return null;
    const f = { wco: machine.status?.wco, idle: true, starts: job.starts, session: machine.session };
    if (undoBlock(u, f)) return null;
    return { run: () => void this.undo(u), ready: this.#idle(axes) };
  }

  /**
   * While a job is interrupted the zero stays as its rest needs it (phase.zeroLock), and the corner
   * while a rest sheet's locked areas need it (phase.cornerLock, X and Y only): nothing is sent,
   * not even the sheet rotation is touched, and the notice says why.
   */
  refused(axes: readonly Axis[] = ['x', 'y', 'z']): boolean {
    const why = lockFor(axes);
    if (why) notice.show(why, null, 'warn');
    return why !== null;
  }

  /** Connected and at rest (not jogging: the controller refuses G10 then), no job, the zero of `axes` not locked. */
  #idle(axes: readonly Axis[] = ['x', 'y', 'z']): boolean {
    return (
      machine.link === 'connected' &&
      !machine.stale &&
      machine.status?.state.kind === 'idle' &&
      !machine.offsetPending &&
      !job.busy &&
      !lockFor(axes)
    );
  }

  /** A job start takes the undo away: the job probes and moves the Z zero. */
  #listen() {
    if (this.#listening) return;
    this.#listening = true;
    job.onJobStart(() => this.#withdraw());
  }

  #offer(u: ZeroUndo, inline: boolean, text = undoText(u.axes)) {
    if (inline) {
      this.inline = u;
      return;
    }
    notice.show(text, undoAction(() => void this.undo(u)));
    this.#offered = notice.current?.id ?? null;
  }

  #withdraw() {
    if (this.#offered !== null) notice.dismiss(this.#offered);
    this.#offered = null;
    this.inline = null;
  }
}

export const zeroing = new Zeroing();

/** A machine position for G10 (three decimals). */
function fmt(v: number): string {
  const r = Math.round(v * 1000) / 1000;
  return String(Object.is(r, -0) ? 0 : r);
}
