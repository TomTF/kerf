import { job } from './job/job.svelte';
import { probeZero, zeroHere, type Axis } from './jog';
import { machine } from './machine.svelte';
import { notice } from './notice.svelte';
import { axisList, backAtBefore, PROBED_TEXT, probeFailedText, settle, takeUndo, undoBlock, undoLine, undoText, zeroResult, type ZeroUndo } from './zero-undo';

/**
 * After "Z antasten" the controller took the G10 (the sequence ended without error): the new
 * offset shows with the next report or two, the same offset again never does (ms).
 */
const PROBED_WAIT_MS = 1500;

/**
 * "Null", "Nullpunkt X/Y" and "Z antasten" with an undo in the notice bar. The notice comes once
 * the controller shows the new offset; a zero it did not take gets an amber notice instead.
 * "Rückgängig" checks again when tapped, and the sheet rotation follows only once the old offset
 * shows again.
 */
class Zeroing {
  /** "Z antasten" runs, until its new offset showed. */
  probing = $state(false);
  /** Counts the zeros sent: an answer to an older one is late and changes nothing. */
  #seq = 0;
  /** The id of the notice that offers the undo. */
  #offered: number | null = null;
  #listening = false;

  /** Sets the work zero of `axes` here. X and Y together are a new sheet corner: the old sheet's rotation goes. */
  async zero(axes: Axis[]) {
    this.#listen();
    this.#withdraw();
    const seq = ++this.#seq;
    // A switch or reconnect while waiting drops the result: it says nothing about the new machine.
    const session = machine.session;
    const st = machine.status;
    const corner = axes.includes('x') && axes.includes('y');
    const sheet = corner ? { rotation: job.rotation, stamps: $state.snapshot(job.stamps) } : null;
    const u = st?.wco && st.wpos ? takeUndo(axes, st.wco, st.wpos, $state.snapshot(machine.zero), sheet, job.starts, session) : null;
    if (corner) job.setRotation(0);
    const sent = machine.setOffset(zeroHere(axes));
    const wco = await machine.whenOffsetSettled();
    await sent;
    if (!u || seq !== this.#seq || session !== machine.session) return;
    const result = zeroResult(u, wco, false);
    if (result === 'taken') this.#offer(settle(u, wco!));
    else if (result === 'refused') notice.show(`Nullpunkt ${axisList(axes)} nicht übernommen. Meldung in der Konsole prüfen.`, null, 'warn');
  }

  /**
   * "Z antasten": probes down at the current X/Y and puts Z0 on the sheet surface (see probeZero).
   * Sent as a sequence like the probe test, so Stopp ends it and the console waits.
   */
  async probeZ(switchTravel: number) {
    const st = machine.status;
    const lines = probeZero(st?.mpos, switchTravel);
    if (!lines || !st?.wco || !st.wpos || this.probing) return;
    this.#listen();
    this.#withdraw();
    const seq = ++this.#seq;
    const session = machine.session;
    // A probe that lands where the last one did changes nothing: no amber "nicht übernommen".
    const u = { ...takeUndo(['z'], st.wco, st.wpos, $state.snapshot(machine.zero), null, job.starts, session), already: true };
    this.probing = true;
    try {
      const why = await job.sequence(lines, 'Z wird angetastet …');
      if (seq !== this.#seq || session !== machine.session) return;
      if (why !== null) {
        notice.show(probeFailedText(why), null, 'warn');
        return;
      }
      machine.offsetTaken(['z'], u.before, PROBED_WAIT_MS);
      const wco = await machine.whenOffsetSettled();
      if (seq !== this.#seq || session !== machine.session) return;
      const result = zeroResult(u, wco, false);
      if (result === 'taken') this.#offer(settle(u, wco!), PROBED_TEXT);
      else notice.show(PROBED_TEXT);
    } finally {
      this.probing = false;
    }
  }

  /** Puts the zero before `u` back, if that still fits. Sends G10 L2 only: nothing moves. */
  async undo(u: ZeroUndo) {
    this.#offered = null;
    const why = undoBlock(u, { wco: machine.status?.wco, idle: this.#idle(), starts: job.starts, session: machine.session });
    if (why) {
      notice.show(`Nicht zurückgenommen: ${why}.`, null, 'warn');
      return;
    }
    const seq = ++this.#seq;
    const sent = machine.restoreOffset(undoLine(u), u.stamp);
    const wco = await machine.whenOffsetSettled();
    await sent;
    if (seq !== this.#seq || u.session !== machine.session) return;
    if (!backAtBefore(u, wco)) notice.show('Alter Nullpunkt nicht übernommen. Nullpunkt prüfen.', null, 'warn');
    else if (u.sheet) job.restoreRotation(u.sheet.rotation, u.sheet.stamps);
  }

  /** Connected and at rest (not jogging: the controller refuses G10 then), no job, no rest job loaded. */
  #idle(): boolean {
    return (
      machine.link === 'connected' &&
      !machine.stale &&
      machine.status?.state.kind === 'idle' &&
      !machine.offsetPending &&
      !job.busy &&
      !job.resumedAt
    );
  }

  /** A job start takes the undo away: the job probes and moves the Z zero. */
  #listen() {
    if (this.#listening) return;
    this.#listening = true;
    job.onJobStart(() => this.#withdraw());
  }

  #offer(u: ZeroUndo, text = undoText(u.axes)) {
    notice.show(text, { label: 'Rückgängig', run: () => void this.undo(u) });
    this.#offered = notice.current?.id ?? null;
  }

  #withdraw() {
    if (this.#offered !== null) notice.dismiss(this.#offered);
    this.#offered = null;
  }
}

export const zeroing = new Zeroing();
