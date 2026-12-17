import type { ThcStatus } from './backend/types';

/** One decimal, German comma. */
export function formatVolts(v: number | undefined): string {
  if (v === undefined || Number.isNaN(v)) return '–';
  return v.toFixed(1).replace('.', ',');
}

/** THC correction in words: `0,42 mm höher`, `0,18 mm tiefer`, `keine`. */
export function formatOffset(mm: number | undefined): string {
  if (mm === undefined || Number.isNaN(mm)) return '–';
  const abs = Math.abs(mm).toFixed(2).replace('.', ',');
  if (abs === '0,00') return 'keine';
  return `${abs} mm ${mm > 0 ? 'höher' : 'tiefer'}`;
}

/** What the THC is doing, in the words of the operator. */
export function thcPhase(s: ThcStatus): string {
  switch (s.code) {
    case 0:
      // Enable on while the THC stays off only happens with a latched fault.
      return s.enable ? 'Aus wegen Störung' : 'Bereit, kein Schnitt';
    case 1:
      return 'Wartet auf Lichtbogen';
    case 2:
      return 'Einstechen';
    case 3:
      return 'Regelt';
    case 4:
      return `Hält Höhe${HOLD[s.hold] ? ` (${HOLD[s.hold]})` : ''}`;
    case 5:
      return 'Fährt zurück';
    default:
      return s.state;
  }
}

const HOLD: Record<string, string> = {
  EN: 'nicht freigegeben',
  DIVE: 'Spannungssprung',
  ECKE: 'Ecke',
  SPG: 'Spannung außerhalb',
  ADC: 'Messung gestört',
};

/** Faults the operator must know about; empty when all is well. */
export function thcFaults(s: ThcStatus): string[] {
  const out: string[] = [];
  if (!s.adcOk) out.push('Spannungsmessung gestört: der THC regelt nicht.');
  if (s.muxFault) out.push('Z-Umschaltung gestört: der THC bleibt aus. Am THC quittieren.');
  if (Math.abs(s.lost) >= 0.005) {
    out.push(`Korrektur von ${Math.abs(s.lost).toFixed(2).replace('.', ',')} mm verloren: Z vor dem nächsten Schnitt neu antasten.`);
  }
  return out;
}

export function signalText(rssi: number): string {
  if (rssi >= -60) return 'gut';
  if (rssi >= -72) return 'mittel';
  return 'schwach';
}

/**
 * THC set point a Kerf job asks for, from its head line `(THC-Soll: 127 V)`; null for jobs
 * without one (e.g. from Fusion).
 */
export function jobThcTarget(gcode: string): number | null {
  const m = /^\(THC-Soll:\s*(\d+(?:[.,]\d+)?)\s*V\)/m.exec(gcode.slice(0, 2000));
  return m ? Number(m[1]!.replace(',', '.')) : null;
}

/** The THC in one line, for the connection menu. */
export function thcSummary(t: { link: 'off' | 'connecting' | 'connected'; status: ThcStatus | null; stale: boolean }): string {
  if (t.link === 'connecting') return 'THC: Verbindung wird aufgebaut …';
  if (t.link !== 'connected') return 'THC nicht verbunden';
  if (t.stale || !t.status) return 'THC sendet nichts mehr';
  const fault = thcFaults(t.status)[0];
  return fault ? `THC: ${fault}` : `THC: ${thcPhase(t.status)} · Soll ${formatVolts(t.status.target)} V`;
}
