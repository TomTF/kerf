/**
 * The list "Vor dem Start" and the start confirmation. The list only informs: the start stays
 * possible under the same conditions as without it, and nothing in it moves the machine.
 * Texts are German because they go straight to the operator.
 */
import type { MachineState } from '../backend/types';
import type { Axis } from '../jog';

/** Homing seen since connecting. */
export interface Homing {
  homed: boolean;
  /** The homing has ended (`Home` seen, or `$H` answered `ok`); homed once the machine reports idle. */
  running: boolean;
  /** Kerf sent `$H` and waits for its answer. */
  sent: boolean;
}

export const NOT_HOMED: Homing = { homed: false, running: false, sent: false };

/**
 * Follows the reported state: `Home` then `Idle` is a homing; any alarm loses it again. The
 * `Home` state may fall between two status polls, so the answer to `$H` counts too (`homingReply`).
 */
export function homingStep(h: Homing, state: MachineState['kind']): Homing {
  if (state === 'home') return { homed: false, running: true, sent: h.sent };
  if (state === 'alarm') return NOT_HOMED;
  if (state === 'idle' && h.running) return { homed: true, running: false, sent: h.sent };
  return h;
}

/** Kerf sent `$H` (the whole homing; `$HX` and the like home one axis and do not count). */
export function homingSent(h: Homing, line: string): Homing {
  return /^\$H$/i.test(line.trim()) ? { homed: false, running: false, sent: true } : h;
}

/**
 * The controller answered the line Kerf sent: FluidNC answers `$H` with `ok` only once the homing
 * is done, with `error` or an alarm when it failed.
 */
export function homingReply(h: Homing, reply: 'ok' | 'error' | 'alarm'): Homing {
  if (reply === 'alarm') return NOT_HOMED;
  if (!h.sent) return h;
  if (reply === 'error') return { ...h, sent: false };
  // The poll may have seen Home and Idle already.
  return h.homed ? { ...h, sent: false } : { homed: false, running: true, sent: false };
}

/** Axes a "zero here" line sets: `G10 L20 P1 X0 Y0` → x, y. */
export function zeroAxes(line: string): Axis[] {
  const m = /^\s*G10\s*L20\s*P1\b(.*)$/i.exec(line);
  if (!m) return [];
  return (['x', 'y', 'z'] as const).filter((a) => new RegExp(`${a}\\s*[-+]?[\\d.]`, 'i').test(m[1]!));
}

/** When the X and Y work zero were last set in Kerf (ms), per axis. */
export interface ZeroTimes {
  x: number | null;
  y: number | null;
}

export const NO_ZERO: ZeroTimes = { x: null, y: null };

export type PreflightId = 'home' | 'zero' | 'preview' | 'frame' | 'thc';

export interface PreflightFacts {
  homed: boolean;
  /** The controller reports a work offset. */
  wcoKnown: boolean;
  zero: ZeroTimes;
  /** When the job was loaded (see JobStamps). */
  loadedAt: number;
  previewSeen: boolean;
  framedAt: number | null;
  /** Set point of the job and of the THC; null hides the line (no THC value in the job, or no THC). */
  thc: { job: number; set: number } | null;
}

export interface PreflightItem {
  id: PreflightId;
  label: string;
  ok: boolean;
  /** State in a few words: "gesetzt 10:42", "noch nicht" … */
  state: string;
  /** For the start confirmation, when the point is open. */
  open: string;
}

/** Wall-clock time as `10:42`. */
export function clockTime(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** The later of the X and Y zero, when both were set; null otherwise. */
export function xyZeroAt(z: ZeroTimes): number | null {
  return z.x !== null && z.y !== null ? Math.max(z.x, z.y) : null;
}

/** Both X and Y were set after the job was loaded. */
export function zeroForJob(z: ZeroTimes, loadedAt: number): boolean {
  return z.x !== null && z.y !== null && Math.min(z.x, z.y) >= loadedAt;
}

const volts = (v: number) => `${v.toLocaleString('de-AT', { maximumFractionDigits: 1 })} V`;

export function preflight(f: PreflightFacts): PreflightItem[] {
  const zeroOk = zeroForJob(f.zero, f.loadedAt);
  const zeroAt = xyZeroAt(f.zero);
  // An outline run before the latest zero went around a different place.
  const lastZero = Math.max(f.zero.x ?? 0, f.zero.y ?? 0);
  const framedOk = f.framedAt !== null && f.framedAt >= f.loadedAt && f.framedAt >= lastZero;
  const items: PreflightItem[] = [
    {
      id: 'home',
      label: 'Referenzfahrt',
      ok: f.homed,
      state: f.homed ? 'erledigt' : 'noch nicht seit dem Verbinden',
      open: 'keine Referenzfahrt seit dem Verbinden',
    },
    {
      id: 'zero',
      label: 'Nullpunkt für dieses Blech',
      ok: zeroOk,
      state: zeroOk && zeroAt !== null ? `gesetzt ${clockTime(zeroAt)}` : f.wcoKnown ? 'von früher, prüfen' : 'unbekannt',
      open: 'Nullpunkt von früher',
    },
    {
      id: 'preview',
      label: 'Vorschau angesehen',
      ok: f.previewSeen,
      state: f.previewSeen ? 'ja' : 'noch nicht',
      open: 'Vorschau nicht angesehen',
    },
    {
      id: 'frame',
      label: 'Umriss abgefahren',
      ok: framedOk,
      state: framedOk && f.framedAt !== null ? `um ${clockTime(f.framedAt)}` : f.framedAt !== null && f.framedAt >= f.loadedAt ? 'vor dem neuen Nullpunkt' : 'noch nicht',
      open: 'Umriss nicht abgefahren',
    },
  ];
  if (f.thc) {
    const ok = Math.abs(f.thc.job - f.thc.set) <= 0.05;
    items.push({
      id: 'thc',
      label: 'THC-Soll wie im Job',
      ok,
      state: ok ? volts(f.thc.set) : `Job ${volts(f.thc.job)}, THC ${volts(f.thc.set)}`,
      open: 'THC-Soll weicht ab',
    });
  }
  return items;
}

export interface ConfirmFacts {
  simulated: boolean;
  name: string;
  pierces: number;
  /** Estimated duration (s). */
  duration: number;
  /** Machine position of the work zero. */
  wco: readonly [number, number, number] | null;
  zero: ZeroTimes;
  loadedAt: number;
  /** Contour a rest job starts with (0: the whole job). */
  resumedAt: number;
  items: PreflightItem[];
}

export interface ConfirmText {
  title: string;
  note: string;
  /** The real values: job, pierces, duration, zero. */
  facts: string[];
  /** Points of the list still open, or null. The THC has its own lines in the confirmation. */
  open: string | null;
}

/** `m:ss` */
export function minutesText(s: number): string {
  const total = Math.round(s);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

const mm1 = (v: number) => (Math.round(v * 10) / 10).toLocaleString('de-AT', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).replace('-', '−');

export function confirmText(f: ConfirmFacts): ConfirmText {
  const at = xyZeroAt(f.zero);
  const zeroWhen = zeroForJob(f.zero, f.loadedAt) && at !== null ? `gesetzt ${clockTime(at)}` : 'von früher';
  const open = f.items.filter((i) => !i.ok && i.id !== 'thc').map((i) => i.open);
  return {
    title: f.simulated ? 'Im Simulator starten?' : f.resumedAt ? `Ab Kontur ${f.resumedAt} starten?` : 'Job starten?',
    note: f.simulated
      ? 'Nichts bewegt sich, kein Brenner. Der Simulator fährt den Job nur nach.'
      : 'Der Brenner zündet. Blech aufgelegt, Schutzausrüstung an?',
    facts: [
      f.name,
      `${f.pierces} ${f.pierces === 1 ? 'Zündung' : 'Zündungen'} · ca. ${minutesText(f.duration)} min`,
      f.wco ? `Nullpunkt X ${mm1(f.wco[0])} · Y ${mm1(f.wco[1])}, ${zeroWhen}` : 'Nullpunkt unbekannt',
    ],
    open: open.length ? `Offen: ${open.join(', ')}.` : null,
  };
}
