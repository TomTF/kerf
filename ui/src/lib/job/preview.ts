/**
 * The next step offered under the preview, and when the preview counts as seen.
 * Texts are German because they go straight to the operator.
 */
import type { Finding } from './checks';

/**
 * `go`: on to the machine. `zero`: the errors go away with another zero or rotation at the
 * machine. `sheet`: the program has to change, and it came from the sheet. `stuck`: it has to
 * change, but it came from a file (another file is needed).
 */
export type NextStep = 'go' | 'zero' | 'sheet' | 'stuck';

export function previewNext(errors: Finding[], fromSheet: boolean): NextStep {
  if (errors.length === 0) return 'go';
  if (errors.every((e) => e.fix === 'zero')) return 'zero';
  return fromSheet ? 'sheet' : 'stuck';
}

/** The first error, and how many more there are: "X verlässt … (und 2 weitere)". */
export function errorLine(errors: Finding[]): string {
  const first = errors[0];
  if (!first) return '';
  const more = errors.length - 1;
  return more ? `${first.text} (und ${more} ${more === 1 ? 'weiterer Fehler' : 'weitere Fehler'})` : first.text;
}

/** The playhead reached the end once (played or dragged there): the preview counts as seen. */
export function reachedEnd(t: number, duration: number): boolean {
  return duration > 0 && t >= duration;
}
