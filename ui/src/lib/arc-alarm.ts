/**
 * The machine link is gone while the THC still reports an arc or the torch enable: the torch may
 * be burning and Kerf can neither see the machine nor stop it. Only the emergency stop at the
 * machine helps then, so every view shows it in red until the arc is gone or the link is back.
 */
import type { ThcStatus } from './backend/types';
import type { Link } from './connection';

export interface ArcFacts {
  machineLink: Link;
  thc: { link: 'off' | 'connecting' | 'connected'; stale: boolean; status: ThcStatus | null };
}

/** The red line to show, or null. A THC report that is old says nothing. */
export function arcAlarm(f: ArcFacts): string | null {
  if (f.machineLink === 'connected') return null;
  const s = f.thc.link === 'connected' && !f.thc.stale ? f.thc.status : null;
  if (!s) return null;
  if (s.arcOk) return 'THC meldet Lichtbogen – Not-Aus an der Maschine drücken';
  if (s.enable) return 'THC meldet Brenner-Freigabe – Not-Aus an der Maschine drücken';
  return null;
}
