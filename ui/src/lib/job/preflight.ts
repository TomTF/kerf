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

/** FluidNC's greeting after a (re)start, e.g. `Grbl 3.9 [FluidNC v4.0.3 …]`: the position is lost. */
export function isStartupBanner(text: string): boolean {
  return /^Grbl\s/i.test(text.trim());
}

/** Axes a "zero here" line sets: `G10 L20 P1 X0 Y0` → x, y. */
export function zeroAxes(line: string): Axis[] {
  const m = /^\s*G10\s*L20\s*P1\b(.*)$/i.exec(line);
  if (!m) return [];
  return (['x', 'y', 'z'] as const).filter((a) => new RegExp(`${a}\\s*[-+]?[\\d.]`, 'i').test(m[1]!));
}

/** When the work zero was last set in Kerf (ms), per axis. Z by "Z antasten" or "Null". */
export interface ZeroTimes {
  x: number | null;
  y: number | null;
  z: number | null;
}

/** The zero times together with the work offset the controller reported when it took them. */
export interface ZeroStamp extends ZeroTimes {
  wco: { x: number; y: number; z: number } | null;
}

export const NO_ZERO: ZeroStamp = { x: null, y: null, z: null, wco: null };

/** Within this (mm), the reported work offset is still the stamped one. */
const SAME_WCO = 1e-3;

/**
 * The zero times while the controller still has the zero Kerf stamped. A zero changed elsewhere
 * (G10 or G92 typed in the console, another program) is not known to be for this sheet. With no
 * report at hand the stamp stands. X/Y and Z count apart: every probe of a job moves the Z zero.
 */
export function zeroNow(z: ZeroStamp, wco: { x: number; y: number; z: number } | null | undefined): ZeroTimes {
  const stamped = z.wco;
  if (!stamped) return { x: null, y: null, z: null };
  const moved = (a: 'x' | 'y' | 'z') => !!wco && Math.abs(wco[a] - stamped[a]) > SAME_WCO;
  const xy = moved('x') || moved('y');
  return { x: xy ? null : z.x, y: xy ? null : z.y, z: moved('z') ? null : z.z };
}

export type PreflightId = 'home' | 'zero' | 'preview' | 'frame' | 'thc';

export interface PreflightFacts {
  homed: boolean;
  /** The controller reports a work offset. */
  wcoKnown: boolean;
  /** The Z work zero sits at the top of the travel: never set on a sheet (see zeroZAtTop). */
  zTop: boolean;
  zero: ZeroTimes;
  /** When the job was loaded (see JobStamps). */
  loadedAt: number;
  previewSeen: boolean;
  framedAt: number | null;
  /**
   * When a run of this job last ended (see JobStamps); for a rest job only a run of the rest job
   * itself (see restDoneAt), as it goes on with the zero of the run it continues.
   */
  doneAt: number | null;
  /** A rest job: when the run it continues ended (see RestMade); null otherwise. */
  restAfter?: number | null;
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
  /** Open and worth a warning (amber): a zero from before, a THC set point that differs. */
  warn: boolean;
  /** The control a tap rings, when not the one named by `id` (the Z zero is open alone). */
  ring?: 'zeroZ';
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

/** Points of the list count from the load, or from the end of the last run of this job. */
function countsFrom(loadedAt: number, doneAt: number | null): number {
  return Math.max(loadedAt, doneAt ?? 0);
}

/**
 * The job already ran with the zero it has now: starting it from the top cuts the same place
 * again. A zero set since is a new place.
 */
export function cutBefore(zero: ZeroTimes, doneAt: number | null): boolean {
  return doneAt !== null && !zeroForJob(zero, doneAt);
}

/** When and after which run a rest job was made (job.restMade). */
export interface RestMade {
  /** When the rest job was made (ms). */
  at: number;
  /** When the interrupted run ended (its doneAt); null when not known. */
  after: number | null;
}

/**
 * `doneAt`: the end of the last run that counts for "schon geschnitten"; for a rest job only a
 * run of the rest job itself (ended after it was made), not the interrupted run it continues.
 * `restAfter`: until the rest job itself ran, the end of the run it continues (a zero set since
 * would cut offset); null otherwise.
 */
export function restTimes(doneAt: number | null, rest: RestMade | null): { doneAt: number | null; restAfter: number | null } {
  if (!rest) return { doneAt, restAfter: null };
  const own = doneAt !== null && doneAt > rest.at ? doneAt : null;
  return { doneAt: own, restAfter: own === null ? rest.after : null };
}

export const REST_ZERO_MOVED = 'Nullpunkt wurde seit dem Abbruch geändert – Fortsetzen schneidet versetzt';

/** A rest job whose X or Y zero was set after the interrupted run ended: it would cut offset. */
export function restZeroMoved(zero: ZeroTimes, restAfter: number | null | undefined): boolean {
  if (restAfter === null || restAfter === undefined) return false;
  return (zero.x !== null && zero.x > restAfter) || (zero.y !== null && zero.y > restAfter);
}

/**
 * Z0 lies on this sheet: probed (or zeroed) after the job was loaded, or a run of this job
 * probed since, as it does before every pierce; for a rest job the run it continues. Never at the
 * top of the travel, where the safe height has no room.
 */
export function zeroZForJob(f: Pick<PreflightFacts, 'zTop' | 'zero' | 'loadedAt' | 'doneAt' | 'restAfter'>): boolean {
  if (f.zTop) return false;
  const probed = f.zero.z !== null && f.zero.z >= f.loadedAt;
  const ran = (f.doneAt !== null && f.doneAt >= f.loadedAt) || (f.restAfter !== null && f.restAfter !== undefined);
  return probed || ran;
}

const Z_MISSING = 'Z-Nullpunkt fehlt';

export function preflight(f: PreflightFacts): PreflightItem[] {
  const since = countsFrom(f.loadedAt, f.doneAt);
  const moved = restZeroMoved(f.zero, f.restAfter);
  const xyOk = zeroForJob(f.zero, since) && !moved;
  const zOk = zeroZForJob(f);
  const zeroOk = xyOk && zOk;
  const zeroAt = xyZeroAt(f.zero);
  const usedZero = cutBefore(f.zero, f.doneAt) && zeroForJob(f.zero, f.loadedAt);
  /** Why X/Y is open, in a few words; `check` adds "prüfen" where it stands alone. */
  const xyState = (check: boolean) =>
    moved ? 'seit dem Abbruch geändert' : usedZero ? `schon geschnitten${check ? ', prüfen' : ''}` : f.wcoKnown ? `von früher${check ? ', prüfen' : ''}` : 'unbekannt';
  const xyOpen = moved ? 'Nullpunkt seit dem Abbruch geändert' : usedZero ? 'Nullpunkt schon geschnitten' : 'Nullpunkt von früher';
  // An outline run before the latest zero went around a different place.
  const lastZero = Math.max(f.zero.x ?? 0, f.zero.y ?? 0);
  const framedOk = f.framedAt !== null && f.framedAt >= since && f.framedAt >= lastZero;
  const items: PreflightItem[] = [
    {
      id: 'home',
      label: 'Referenzfahrt',
      ok: f.homed,
      state: f.homed ? 'erledigt' : 'noch nicht seit dem Verbinden',
      open: 'keine Referenzfahrt seit dem Verbinden',
      warn: false,
    },
    {
      id: 'zero',
      label: 'Nullpunkt für dieses Blech',
      ok: zeroOk,
      // X/Y first: Z is probed over the sheet once the job's place on it is known.
      state:
        zeroOk && zeroAt !== null
          ? `gesetzt ${clockTime(zeroAt)}`
          : xyOk
            ? Z_MISSING
            : zOk || !f.wcoKnown
              ? xyState(true)
              : `X/Y ${xyState(false)}, Z fehlt`,
      open: xyOk ? Z_MISSING : zOk ? xyOpen : `${xyOpen}, ${Z_MISSING}`,
      warn: moved || (!zeroOk && f.wcoKnown),
      ...(xyOk && !zOk ? { ring: 'zeroZ' as const } : {}),
    },
    {
      id: 'preview',
      label: 'Vorschau angesehen',
      ok: f.previewSeen,
      state: f.previewSeen ? 'ja' : 'noch nicht',
      open: 'Vorschau nicht angesehen',
      warn: false,
    },
    {
      id: 'frame',
      label: 'Umriss abgefahren',
      ok: framedOk,
      state:
        framedOk && f.framedAt !== null
          ? `um ${clockTime(f.framedAt)}`
          : f.framedAt !== null && f.framedAt >= since
            ? 'vor dem neuen Nullpunkt'
            : f.framedAt !== null && f.framedAt >= f.loadedAt
              ? 'vor dem letzten Schnitt'
              : 'noch nicht',
      open: 'Umriss nicht abgefahren',
      warn: false,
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
      warn: !ok,
    });
  }
  return items;
}

/** Above Start when the list is out of view: "4 Punkte offen"; null when none is. */
export function openText(items: PreflightItem[]): string | null {
  const n = items.filter((i) => !i.ok).length;
  return n ? `${n} ${n === 1 ? 'Punkt' : 'Punkte'} offen` : null;
}

/** The folded line for the points done: "3 von 5 erledigt". */
export function doneText(items: PreflightItem[]): string {
  return `${items.filter((i) => i.ok).length} von ${items.length} erledigt`;
}

export interface FrameFacts {
  connected: boolean;
  /** Connected, status fresh and idle. */
  idle: boolean;
  running: boolean;
  /** The job stays inside the machine travel on X and Y. */
  travelOk: boolean;
  offsetPending: boolean;
}

/** Why "Umriss abfahren" is not possible now, or null. */
export function frameBlock(f: FrameFacts): string | null {
  if (!f.connected) return 'Nicht verbunden';
  if (f.running) return 'Ein Job läuft';
  if (f.offsetPending) return 'Neuer Nullpunkt wird übernommen …';
  if (!f.idle) return 'Maschine nicht bereit';
  if (!f.travelOk) return 'Der Job verlässt den Verfahrweg: erst Nullpunkt X/Y prüfen';
  return null;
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
  /** See PreflightFacts. */
  doneAt: number | null;
  /** See PreflightFacts. */
  restAfter?: number | null;
  /** Now (ms), for "vor N min". */
  now: number;
  items: PreflightItem[];
}

export interface ConfirmText {
  title: string;
  note: string;
  /** The real values: job, pierces, duration, zero. */
  facts: string[];
  /** Points of the list still open, or null. The THC has its own lines in the confirmation. */
  open: string | null;
  /** Amber: the job already ran with this zero, or a rest job's zero moved; null otherwise. */
  again: string | null;
  /** The start button: in the simulator it says so. */
  start: string;
}

/** The two start buttons when the THC set point differs from the job's (volts already formatted). */
export function thcStartLabels(simulated: boolean, jobVolts: string, thcVolts: string): { set: string; keep: string } {
  const where = simulated ? 'im Simulator starten' : 'starten';
  return { set: `Auf ${jobVolts} V setzen und ${where}`, keep: `Mit ${thcVolts} V ${where}` };
}

/** `vor 5 min`, `vor 2 h`; under a minute `gerade eben`. */
export function agoText(ms: number): string {
  const min = Math.floor(ms / 60_000);
  if (min < 1) return 'gerade eben';
  return min < 60 ? `vor ${min} min` : `vor ${Math.floor(min / 60)} h`;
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
    again: restZeroMoved(f.zero, f.restAfter)
      ? `${REST_ZERO_MOVED}.`
      : f.doneAt !== null && cutBefore(f.zero, f.doneAt)
        ? `Dieser Job wurde mit diesem Nullpunkt schon geschnitten (${agoText(f.now - f.doneAt)}).`
        : null,
    start: f.simulated ? 'Im Simulator starten' : 'Starten',
  };
}
