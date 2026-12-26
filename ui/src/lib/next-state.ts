/**
 * The three looks of a "next" button (Start, Aufs Blech, Fortsetzen, Starten; Design-Konzept rule 1):
 * - `ready`: green (Start) or blue, the one main button;
 * - `open`: quiet but tappable, it says what is still missing ("noch 2 Schritte ›") and leads there;
 * - `locked`: dashed, with a lock and the reason ("erst Referenzfahrt"); only this one cannot be tapped.
 * The Button component draws them (its `state` and `why`).
 */
import { m } from './i18n/i18n.svelte';

export type NextState = 'ready' | 'open' | 'locked';

export interface NextButton {
  state: NextState;
  /** What is missing (open) or why it is locked; when ready, what to know ("9 Maße nur aus dem Foto") or null. */
  why: string | null;
}

/** A lock wins over open steps: the operator cannot do the steps before it is gone. */
export function nextButton(f: { lock: string | null; open: number }): NextButton {
  if (f.lock) return { state: 'locked', why: f.lock };
  if (f.open > 0) return { state: 'open', why: m().common.stepsLeft(f.open) };
  return { state: 'ready', why: null };
}
