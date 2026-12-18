import type { ThcStatus } from './backend/types';
import { fixed } from './i18n/format';
import { m } from './i18n/i18n.svelte';

/** Set points within this (V) are the same: the job's and the THC's, or one sent and read back. */
const SAME_VOLTS = 0.05;

export function sameVolts(a: number, b: number): boolean {
  return Math.abs(a - b) <= SAME_VOLTS;
}

/** One decimal: `127,5` (`127.5` in English). */
export function formatVolts(v: number | undefined): string {
  if (v === undefined || Number.isNaN(v)) return '–';
  return fixed(v, 1);
}

/** THC correction in words: `0,42 mm höher`, `0,18 mm tiefer`, `keine`. */
export function formatOffset(mm: number | undefined): string {
  if (mm === undefined || Number.isNaN(mm)) return '–';
  const t = m().thc;
  if (Number(Math.abs(mm).toFixed(2)) === 0) return t.noOffset;
  const abs = fixed(Math.abs(mm), 2);
  return mm > 0 ? t.higher(abs) : t.lower(abs);
}

/** What the THC is doing, in the words of the operator. */
export function thcPhase(s: ThcStatus): string {
  const t = m().thc;
  switch (s.code) {
    case 0:
      // Enable on while the THC stays off only happens with a latched fault.
      return s.enable ? t.phase.faultOff : t.phase.ready;
    case 1:
      return t.phase.waitArc;
    case 2:
      return t.phase.pierce;
    case 3:
      return t.phase.regulate;
    case 4: {
      const why = (t.holdReason as Record<string, string | undefined>)[s.hold];
      return why ? t.phase.holdWhy(why) : t.phase.hold;
    }
    case 5:
      return t.phase.retract;
    default:
      return s.state;
  }
}

/** Faults the operator must know about; empty when all is well. */
export function thcFaults(s: ThcStatus): string[] {
  const t = m().thc.fault;
  const out: string[] = [];
  if (!s.adcOk) out.push(t.adc);
  if (s.muxFault) out.push(t.mux);
  if (Math.abs(s.lost) >= 0.005) out.push(t.lost(fixed(Math.abs(s.lost), 2)));
  return out;
}

export function signalText(rssi: number): string {
  const t = m().thc.signal;
  if (rssi >= -60) return t.good;
  if (rssi >= -72) return t.fair;
  return t.weak;
}

/**
 * THC set point a Kerf job asks for, from its head line `(THC-Soll: 127 V)`; null for jobs
 * without one (e.g. from Fusion). A job made in English may say `(THC target: 127 V)`: jobs of
 * either language load in both.
 */
export function jobThcTarget(gcode: string): number | null {
  const found = /^\(THC(?:-Soll| target):\s*(\d+(?:[.,]\d+)?)\s*V\)/im.exec(gcode.slice(0, 2000));
  return found ? Number(found[1]!.replace(',', '.')) : null;
}

/** The THC in one line, for the connection menu. */
export function thcSummary(t: { link: 'off' | 'connecting' | 'connected'; status: ThcStatus | null; stale: boolean }): string {
  const s = m().thc.summary;
  if (t.link === 'connecting') return s.connecting;
  if (t.link !== 'connected') return s.off;
  if (t.stale || !t.status) return s.silent;
  const fault = thcFaults(t.status)[0];
  return fault ? s.fault(fault) : s.state(thcPhase(t.status), formatVolts(t.status.target));
}
