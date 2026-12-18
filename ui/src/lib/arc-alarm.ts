/**
 * The machine cannot be reached (link gone, or no report for a while) while the THC reports an
 * arc or the torch enable: the torch may be burning and Kerf can neither see the machine nor stop
 * it. Only the emergency stop at the machine helps then, so every view shows it in red until the
 * arc is gone or the machine is back. When the THC is silent too, its last report counts: if that
 * said the torch was on, nobody knows whether it still is.
 */
import type { ThcStatus } from './backend/types';
import type { Link } from './connection';

export interface ArcFacts {
  machineLink: Link;
  /** Connected, but no report for a while (see machine.stale). */
  machineStale: boolean;
  thc: {
    link: 'off' | 'connecting' | 'connected';
    stale: boolean;
    status: ThcStatus | null;
    /** The last report the THC sent, kept when it goes silent or is closed (see thc.last). */
    last: ThcStatus | null;
  };
}

export const ARC_UNKNOWN = 'Lichtbogen-Stand unbekannt, zuletzt an – Maschine prüfen, im Zweifel Not-Aus';

/** The red line to show, or null. */
export function arcAlarm(f: ArcFacts): string | null {
  if (f.machineLink === 'connected' && !f.machineStale) return null;
  const fresh = f.thc.link === 'connected' && !f.thc.stale ? f.thc.status : null;
  if (fresh) {
    if (fresh.arcOk) return 'THC meldet Lichtbogen – Not-Aus an der Maschine drücken';
    if (fresh.enable) return 'THC meldet Brenner-Freigabe – Not-Aus an der Maschine drücken';
    return null;
  }
  const last = f.thc.last;
  return last && (last.arcOk || last.enable) ? ARC_UNKNOWN : null;
}
