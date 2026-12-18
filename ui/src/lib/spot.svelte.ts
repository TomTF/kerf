/**
 * A control another place pointed to (a line of "Vor dem Start", the preview's next step) is
 * ringed for a moment, so the eye finds it. Pointing never presses it.
 */
export type SpotId = 'home' | 'zero' | 'zeroZ' | 'frame' | 'start' | 'inputs';

/** How long the ring stays (ms). */
const RING_MS = 2500;

export const spot = $state<{ id: SpotId | null }>({ id: null });
let timer: ReturnType<typeof setTimeout> | undefined;

export function ring(id: SpotId) {
  spot.id = id;
  clearTimeout(timer);
  timer = setTimeout(() => (spot.id = null), RING_MS);
}
