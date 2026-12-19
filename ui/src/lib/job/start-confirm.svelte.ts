import { m } from '../i18n/i18n.svelte';
import { formatVolts, sameVolts } from '../thc-format';

/** What "Sollwert setzen und starten" needs from the THC and the job. */
export interface SetThenStart {
  /** The job's set point (V). */
  target: number;
  /** Sends it; an error text, or null once the THC answered. */
  set: () => Promise<string | null>;
  /** The set point the THC reports now. */
  readBack: () => number | undefined;
  start: () => void;
}

/**
 * The start confirmation in "Job". Starting may first wait for the THC to take the job's set
 * point (up to 2 s). "Abbrechen", leaving the panel, or a machine that stops being ready in that
 * time must win: each bumps a token, and the start after the wait goes only with the token
 * unchanged and the confirmation still open.
 */
export class StartConfirm {
  open = $state(false);
  /** The set point is being sent. */
  busy = $state(false);
  /** Why the set point was not taken. */
  error = $state<string | null>(null);
  /** The amber tick of the row "Blech" (the sheet may not lie as the corner says); Starten waits for it. */
  ticked = $state(false);
  /** The case has the tick above: starting without it does nothing (the buttons wait for it as well). */
  needTick = false;
  #token = 0;
  /** The machine was ready while the confirmation was open (see follow). */
  #wasReady = false;

  /** `open`: the browser preview opens it at once (`?confirm`). */
  constructor(open = false) {
    this.open = open;
  }

  /** Opens it; only offered while the machine is ready to start. */
  ask() {
    this.#token++;
    this.open = true;
    this.busy = false;
    this.error = null;
    this.ticked = false;
    this.#wasReady = true;
  }

  /** "Abbrechen", Escape, unmount: closes it and takes back a start that waits for the THC. */
  cancel() {
    this.#token++;
    this.open = false;
    this.busy = false;
    this.ticked = false;
    this.#wasReady = false;
  }

  /** Follows the machine: once ready while open, a machine no longer ready (alarm, hold, link lost) closes it. */
  follow(ready: boolean) {
    if (!this.open) return;
    if (ready) this.#wasReady = true;
    else if (this.#wasReady) this.cancel();
  }

  /** Starts now (the plain start button). */
  start(run: () => void) {
    if (!this.open || (this.needTick && !this.ticked)) return;
    this.cancel();
    run();
  }

  /** Sets the job's THC set point, checks the THC reports it back, then starts, unless cancelled meanwhile. */
  async setThenStart(o: SetThenStart) {
    if (!this.open || this.busy || (this.needTick && !this.ticked)) return;
    const token = ++this.#token;
    this.busy = true;
    this.error = null;
    let error = await o.set();
    if (token !== this.#token || !this.open) return;
    this.busy = false;
    if (this.needTick && !this.ticked) return;
    const read = o.readBack();
    if (!error && (read === undefined || !sameVolts(read, o.target))) error = m().jobPanel.thc.readBack(formatVolts(read));
    if (error) {
      this.error = error;
      return;
    }
    this.start(o.start);
  }
}
