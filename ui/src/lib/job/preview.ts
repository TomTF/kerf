/**
 * The next step offered under the preview, and when the preview counts as seen.
 * Texts are German because they go straight to the operator.
 */
import type { Finding } from './checks';

/**
 * `go`: on to the machine. `zero`: the errors go away with another X/Y zero or rotation at the
 * machine; `zeroZ`: with "Z antasten" there. `sheet`: the program has to change, and it came
 * from the sheet. `stuck`: it has to change, but it came from a file (another file is needed).
 */
export type NextStep = 'go' | 'zero' | 'zeroZ' | 'sheet' | 'stuck';

/** Errors of both zeros: X/Y first, Z is probed over the sheet once it lies where the job runs. */
export function previewNext(errors: Finding[], fromSheet: boolean): NextStep {
  if (errors.length === 0) return 'go';
  if (errors.every((e) => e.fix === 'zero' || e.fix === 'zeroZ')) return errors.some((e) => e.fix === 'zero') ? 'zero' : 'zeroZ';
  return fromSheet ? 'sheet' : 'stuck';
}

/** The first error, and how many more there are: "X verlässt … (und 2 weitere)". */
export function errorLine(errors: Finding[]): string {
  const first = errors[0];
  if (!first) return '';
  const more = errors.length - 1;
  return more ? `${first.text} (und ${more} ${more === 1 ? 'weiterer Fehler' : 'weitere Fehler'})` : first.text;
}

/** The playhead reached the end (played or dragged there). A program without contours counts as seen then. */
export function reachedEnd(t: number, duration: number): boolean {
  return duration > 0 && t >= duration;
}

/** A playhead step up to this much program time (s) passes the contours on the way, e.g. a drag. */
const WATCH_STEP = 5;

/**
 * The preview counts as seen once the playback (or a drag along the timeline) passed every
 * contour. A jump to the end skips them: it does not count.
 * `playing`: the step came from the playback, which never skips.
 */
export function watchStep(
  seen: ReadonlySet<number>,
  contours: readonly { index: number; t0: number; t1: number }[],
  from: number,
  to: number,
  playing: boolean,
): Set<number> {
  const next = new Set(seen);
  if (to < from || (!playing && to - from > WATCH_STEP)) return next;
  for (const c of contours) if (c.t0 <= to && c.t1 >= from) next.add(c.index);
  return next;
}

/** "Bis zum Ende abspielen, …" while the preview is not seen yet; null once it is. */
export function watchHint(seen: number, total: number, done: boolean): string | null {
  if (done) return null;
  const part = total > 1 && seen > 0 ? ` (${seen} von ${total} Konturen gesehen)` : '';
  return `Bis zum Ende abspielen, dann gilt sie als angesehen${part}.`;
}

/**
 * How "Ab Kontur N fortsetzen" is offered: `stop` after a stopped or aborted run (with the
 * explanation), `plain` otherwise (button only), null at the end or the first contour, or while
 * the job runs.
 */
export function resumeOffer(f: { contour: number | undefined; resumedAt: number; atEnd: boolean; running: boolean; stopped: boolean }): 'stop' | 'plain' | null {
  if (f.contour === undefined || f.atEnd || f.running) return null;
  if (f.contour === 0 && f.resumedAt <= 1) return null;
  return f.stopped ? 'stop' : 'plain';
}
