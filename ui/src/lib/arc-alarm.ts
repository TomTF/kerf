/**
 * The machine cannot be reached (link gone, or no report for 5 s) while the THC reports an
 * arc or the torch enable: the torch may be burning and Kerf can neither see the machine nor stop
 * it. Only the emergency stop at the machine helps then, so every view shows it in red until the
 * arc is gone or the machine is back. When the THC is silent too, its last report counts: if that
 * said the torch was on, nobody knows whether it still is. A shorter gap in the reports (3–5 s,
 * WLAN) is only amber: during a cut that happens and is no reason for the emergency stop.
 */
import type { ThcStatus } from './backend/types';
import type { Link } from './connection';
import { DATA_LOST_MS } from './machine-format';

export interface ArcFacts {
  machineLink: Link;
  /** Connected, but no report for this long (ms; see machine.silentMs); 0 while reports come. */
  machineSilentMs: number;
  thc: {
    link: 'off' | 'connecting' | 'connected';
    stale: boolean;
    status: ThcStatus | null;
    /** The last report the THC sent, kept when it goes silent or is closed (see thc.last). */
    last: ThcStatus | null;
  };
}

export interface ArcAlarm {
  text: string;
  /** `danger`: red, press the emergency stop. `warn`: amber, a short gap in the reports. */
  tone: 'danger' | 'warn';
}

export const ARC_UNKNOWN = 'Lichtbogen-Stand unbekannt, zuletzt an – Maschine prüfen, im Zweifel Not-Aus';
export const ARC_GAP = 'Steuerung antwortet nicht – Lichtbogen an';

/** A gap in the machine's reports this long (ms) is worth a word: WLAN gaps of 1–2 s are normal. */
export const GAP_WARN_MS = 3000;
/** From here on a silent machine counts as lost: the red line (as the status bar). */
export const GAP_LOST_MS = DATA_LOST_MS;

/** The line to show, or null. */
export function arcAlarm(f: ArcFacts): ArcAlarm | null {
  const connected = f.machineLink === 'connected';
  if (connected && f.machineSilentMs < GAP_WARN_MS) return null;
  const fresh = f.thc.link === 'connected' && !f.thc.stale ? f.thc.status : null;
  const on = fresh ? fresh.arcOk || fresh.enable : !!f.thc.last && (f.thc.last.arcOk || f.thc.last.enable);
  if (!on) return null;
  if (connected && f.machineSilentMs < GAP_LOST_MS) return { text: ARC_GAP, tone: 'warn' };
  if (!fresh) return { text: ARC_UNKNOWN, tone: 'danger' };
  return {
    text: fresh.arcOk ? 'THC meldet Lichtbogen – Not-Aus an der Maschine drücken' : 'THC meldet Brenner-Freigabe – Not-Aus an der Maschine drücken',
    tone: 'danger',
  };
}
