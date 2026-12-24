import type { MachineState, Message } from './backend/types';
import { decimalSign, fixed, minus } from './i18n/format';
import { m } from './i18n/i18n.svelte';
import { profiles } from './profile/profile.svelte';

/** `text`: the normal case in the text colour (a running job is not a warning, 11.2); `neutral`: muted. */
export type Tone = 'ok' | 'warn' | 'danger' | 'neutral' | 'text';

/** Label (in the UI language) and colour tone for the status bar. */
export function describeState(state: MachineState | undefined): { label: string; tone: Tone } {
  const t = m().status.state;
  switch (state?.kind) {
    case undefined:
      return { label: t.notConnected, tone: 'neutral' };
    case 'idle':
      return { label: t.idle, tone: 'ok' };
    case 'run':
      return { label: t.run, tone: 'text' };
    case 'jog':
      return { label: t.jog, tone: 'text' };
    case 'home':
      return { label: t.home, tone: 'text' };
    case 'hold':
      return { label: state.code === 0 ? t.paused : t.holding, tone: 'warn' };
    case 'door':
      return { label: t.door, tone: 'danger' };
    case 'alarm':
      return { label: t.alarm, tone: 'danger' };
    case 'check':
      return { label: t.check, tone: 'neutral' };
    case 'sleep':
      return { label: t.sleep, tone: 'neutral' };
  }
}

/**
 * Alarm texts for the codes Kerf currently relies on (FluidNC numbering, see `codes.alarm` in
 * the messages). The full list is checked against the FluidNC source in stage 1.
 */
export function alarmText(code: number): string {
  const c = m().codes;
  // With ohmic sensing it is hardly ever the switch.
  if (code === 4 && profiles.active.equipment.ohmic) return c.alarmOhmicStuck;
  return (c.alarm as Record<number, string | undefined>)[code] ?? c.alarmOther(code);
}

/** Grbl error codes an operator typically hits at the console. */
export function errorText(code: number): string {
  const c = m().codes;
  return (c.error as Record<number, string | undefined>)[code] ?? c.errorOther;
}

/** One line for the console view. */
export function messageText(msg: Message): string {
  switch (msg.type) {
    case 'status':
      return '';
    case 'ok':
      return 'ok';
    case 'error':
      return `error:${msg.value} – ${errorText(msg.value)}`;
    case 'alarm':
      return `ALARM:${msg.value} – ${alarmText(msg.value)}`;
    case 'info':
      return `[MSG:${msg.value}]`;
    case 'gcodeState':
      return `[GC:${msg.value}]`;
    case 'other':
      return msg.value;
  }
}

/** Fixed 2 decimals with a real minus sign, so columns of numbers line up. */
export function formatMm(v: number | undefined): string {
  if (v === undefined || Number.isNaN(v)) return `–${decimalSign()}––`;
  return minus(fixed(v, 2));
}

/**
 * A time the THC keeps in milliseconds, in seconds like the cut data's pierce delay:
 * 500 → `0,5`, 550 → `0,55` (`0.55` in English).
 */
export function formatSeconds(ms: number | undefined): string {
  if (ms === undefined || Number.isNaN(ms)) return '–';
  return String(Math.round(ms / 10) / 100).replace('.', decimalSign());
}

/** From here on (ms) a machine without reports counts as lost: red (as the arc line, arc-alarm.ts). */
export const DATA_LOST_MS = 5000;

/** What the status bar needs to say about the link and the machine. */
export interface BarFacts {
  link: 'connected' | 'connecting' | 'disconnected';
  reconnecting: boolean;
  /** The latest report; null while none came since connecting. */
  state: MachineState | null;
  /** No report for this long (ms) while connected (machine.silentMs); 0 while they come. */
  silentMs: number;
  /** An alarm the controller reported (text), or null. */
  alarm: string | null;
  /** A job is interrupted (phase.ts). */
  interrupted?: boolean;
}

/**
 * The state at the left of the status bar. Before the first report it waits (amber, like the
 * chip); reports that stop are amber at first and red once they count as lost.
 */
export function barState(f: BarFacts): { label: string; tone: Tone } {
  const t = m().status;
  if (f.reconnecting) return { label: t.connectionLost, tone: 'warn' };
  if (f.link === 'connecting') return { label: t.connecting, tone: 'neutral' }; // as the chip
  if (f.link === 'connected' && !f.state) return { label: t.waitingForData, tone: 'warn' };
  if (f.link === 'connected' && f.silentMs > 0) return { label: t.noData, tone: f.silentMs >= DATA_LOST_MS ? 'danger' : 'warn' };
  // At rest with a job interrupted: never a green "Bereit", it waits to go on. Red only while
  // the controller is in alarm; once unlocked it is amber, whatever ended the run.
  if (f.interrupted && (f.state?.kind === 'idle' || f.state?.kind === 'alarm')) {
    return f.state.kind === 'alarm' ? { label: t.alarm, tone: 'danger' } : { label: t.interrupted, tone: 'warn' };
  }
  // The start lock is normal, not a fault.
  if (f.state?.kind === 'alarm' && !f.alarm) return { label: t.locked, tone: 'warn' };
  return describeState(f.state ?? undefined);
}

/** The red status bar: a real fault, an alarm code or reports lost. The start lock stays calm. */
export function barAlarmed(f: BarFacts): boolean {
  return f.alarm !== null || (f.link === 'connected' && f.silentMs >= DATA_LOST_MS);
}

/** How Stopp looks (11.1): same place and size always, filled only while something moves. */
export type StopLook = 'off' | 'rim' | 'full';

/**
 * Stopp from what the controller reports, not from the screen: full red while FluidNC runs, jogs,
 * homes, holds or has the door open, or a job or probe cycle runs; red rim only at rest (idle,
 * alarm); grey and not tappable without a link.
 */
export function stopLook(connected: boolean, state: MachineState | null | undefined, cycleRunning: boolean): StopLook {
  if (!connected) return 'off';
  if (cycleRunning) return 'full';
  switch (state?.kind) {
    case 'run':
    case 'jog':
    case 'home':
    case 'hold':
    case 'door':
      return 'full';
    default:
      return 'rim';
  }
}
