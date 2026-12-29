/**
 * The quiet view of a sketch with many sizes: only the overall size stands on it, and the sizes
 * of what is chosen. All of them at once would cover the shape they belong to.
 */
import type { Con, Sketch } from './model';

/** From this many sizes on the sketch is drawn quietly. */
export const MANY_SIZES = 24;

const isSize = (c: Con) => c.kind === 'length' || c.kind === 'radius' || c.kind === 'angle' || c.kind === 'between' || c.kind === 'distance' || c.kind === 'span';

export const quiet = (s: Sketch): boolean => s.cons.filter(isSize).length > MANY_SIZES;

/**
 * The conditions whose sizes are drawn: all, or in the quiet view those of the chosen elements;
 * none when these are too many again (a whole outline chosen). A distance belongs to the element
 * it places: the first one may carry dozens of them.
 */
export function shownSizes(s: Sketch, sel: readonly number[]): Con[] {
  if (!quiet(s)) return s.cons;
  const own = s.cons.filter((c) => sel.includes(c.kind === 'distance' ? c.f : c.e) || ((c.kind === 'between' || c.kind === 'span') && sel.includes(c.f)));
  return own.filter(isSize).length > MANY_SIZES ? own.filter((c) => !isSize(c)) : own;
}
