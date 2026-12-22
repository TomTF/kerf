/**
 * For tests only: the shortest time (ms) of up to 20 runs of `fn`, done as soon as one is under
 * `limit`. What `fn` needs shows in its best run; a computer busy with other tests makes single
 * runs longer, never shorter.
 */
export function quickest(limit: number, fn: () => void): number {
  let best = Infinity;
  for (let run = 0; run < 20 && best >= limit; run++) {
    const t = performance.now();
    fn();
    best = Math.min(best, performance.now() - t);
  }
  return best;
}
