import type { MachineState, Message } from './backend/types';

export type Tone = 'ok' | 'warn' | 'danger' | 'neutral';

/** German label and colour tone for the status bar. */
export function describeState(state: MachineState | undefined): { label: string; tone: Tone } {
  switch (state?.kind) {
    case undefined:
      return { label: 'Nicht verbunden', tone: 'neutral' };
    case 'idle':
      return { label: 'Bereit', tone: 'ok' };
    case 'run':
      return { label: 'Läuft', tone: 'warn' };
    case 'jog':
      return { label: 'Fährt (Jog)', tone: 'warn' };
    case 'home':
      return { label: 'Referenzfahrt', tone: 'warn' };
    case 'hold':
      return { label: state.code === 0 ? 'Pausiert' : 'Hält an …', tone: 'warn' };
    case 'door':
      return { label: 'Tür offen', tone: 'danger' };
    case 'alarm':
      return { label: 'Alarm – gesperrt', tone: 'danger' };
    case 'check':
      return { label: 'Prüfmodus', tone: 'neutral' };
    case 'sleep':
      return { label: 'Ruhezustand', tone: 'neutral' };
  }
}

/**
 * Alarm texts for the codes Kerf currently relies on (FluidNC numbering).
 * The full list is checked against the FluidNC source in stage 1.
 */
const ALARMS: Record<number, string> = {
  1: 'Endschalter ausgelöst',
  2: 'Soft-Limit: Ziel außerhalb des Verfahrwegs',
  3: 'Abbruch während einer Bewegung – Position neu referenzieren',
  4: 'Antasten: Schwimmer war schon ausgelöst',
  5: 'Antasten: kein Blech gefunden',
};

export function alarmText(code: number): string {
  return ALARMS[code] ?? `Alarm ${code}`;
}

/** Grbl error codes an operator typically hits at the console. */
const ERRORS: Record<number, string> = {
  1: 'Befehl muss mit einem Buchstaben beginnen',
  2: 'Zahl im falschen Format',
  3: 'Unbekannter $-Befehl',
  8: 'Nur im Ruhezustand erlaubt',
  9: 'Gesperrt – erst entsperren oder Referenzfahrt',
  15: 'Ziel liegt außerhalb des Verfahrwegs',
  20: 'G-Code wird nicht unterstützt',
  22: 'Vorschub fehlt (F-Wert angeben)',
  24: 'Zwei widersprüchliche G-Befehle in einer Zeile',
  33: 'Ungültiges Ziel für diese Bewegung',
};

export function errorText(code: number): string {
  return ERRORS[code] ?? 'siehe FluidNC-Fehlerliste';
}

/** One line for the console view. */
export function messageText(m: Message): string {
  switch (m.type) {
    case 'status':
      return '';
    case 'ok':
      return 'ok';
    case 'error':
      return `error:${m.value} – ${errorText(m.value)}`;
    case 'alarm':
      return `ALARM:${m.value} – ${alarmText(m.value)}`;
    case 'info':
      return `[MSG:${m.value}]`;
    case 'gcodeState':
      return `[GC:${m.value}]`;
    case 'other':
      return m.value;
  }
}

/** Fixed 2 decimals with a real minus sign, so columns of numbers line up. */
export function formatMm(v: number | undefined): string {
  if (v === undefined || Number.isNaN(v)) return '–,––';
  return v.toFixed(2).replace('-', '−').replace('.', ',');
}

/**
 * A time the THC keeps in milliseconds, in seconds with a comma like the cut data's
 * "Einstechzeit": 500 → `0,5`, 550 → `0,55`.
 */
export function formatSeconds(ms: number | undefined): string {
  if (ms === undefined || Number.isNaN(ms)) return '–';
  return String(Math.round(ms / 10) / 100).replace('.', ',');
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
}

/**
 * The state at the left of the status bar. Before the first report it waits (amber, like the
 * chip); reports that stop are amber at first and red once they count as lost.
 */
export function barState(f: BarFacts): { label: string; tone: Tone } {
  if (f.reconnecting) return { label: 'Verbindung verloren', tone: 'warn' };
  if (f.link === 'connecting') return { label: 'Verbinde …', tone: 'neutral' }; // as the chip
  if (f.link === 'connected' && !f.state) return { label: 'Warte auf Daten …', tone: 'warn' };
  if (f.link === 'connected' && f.silentMs > 0) return { label: 'Keine Daten von der Steuerung', tone: f.silentMs >= DATA_LOST_MS ? 'danger' : 'warn' };
  // The start lock is normal, not a fault.
  if (f.state?.kind === 'alarm' && !f.alarm) return { label: 'Gesperrt', tone: 'warn' };
  return describeState(f.state ?? undefined);
}

/** The red status bar: a real fault, an alarm code or reports lost. The start lock stays calm. */
export function barAlarmed(f: BarFacts): boolean {
  return f.alarm !== null || (f.link === 'connected' && f.silentMs >= DATA_LOST_MS);
}
