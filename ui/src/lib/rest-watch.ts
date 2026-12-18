/**
 * Whether the machine has been at rest for a while, judged from its reports. A single Idle report
 * says little: FluidNC reports Idle during a pierce dwell (G4) and while M3 waits for arc OK, in
 * the middle of a job. Only several reports in a row over some time count.
 */
export class RestWatch {
  #first: number | null = null;
  #count = 0;
  #last: object | null = null;
  #held = false;

  /** `reports` in a row, the first at least `ms` before the last. */
  constructor(
    readonly reports = 3,
    readonly ms = 1500,
  ) {}

  /**
   * Feeds one report (`atRest`: it shows the machine at rest); true once enough of them came in
   * a row. The same report object fed twice counts once (an effect may run again without a new
   * report).
   */
  see(report: object, atRest: boolean, now: number): boolean {
    if (report === this.#last) return this.#held;
    this.#last = report;
    if (!atRest) {
      this.reset();
      this.#last = report;
      return false;
    }
    this.#first ??= now;
    this.#count += 1;
    this.#held = this.#count >= this.reports && now - this.#first >= this.ms;
    return this.#held;
  }

  /** Starts counting anew (a new job, a new connection). */
  reset() {
    this.#first = null;
    this.#count = 0;
    this.#last = null;
    this.#held = false;
  }
}
