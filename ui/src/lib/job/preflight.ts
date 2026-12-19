/**
 * The list "Vor dem Start" and the start confirmation. The list only informs: the start stays
 * possible under the same conditions as without it, and nothing in it moves the machine.
 */
import type { MachineState } from '../backend/types';
import { num } from '../i18n/format';
import { m } from '../i18n/i18n.svelte';
import { sameVolts } from '../thc-format';
import type { Tour } from '../holes-setup';
import type { Axis } from '../jog';
import type { RefHow } from '../sketch/holes';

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

/** Axes a zero line sets: `G10 L20 P1 X0 Y0` (zero here) or `G10 L2 P1 X200 Y280` (zero there) → x, y. */
export function zeroAxes(line: string): Axis[] {
  const found = /^\s*G10\s*L(?:2|20)\s*P1\b(.*)$/i.exec(line);
  if (!found) return [];
  return (['x', 'y', 'z'] as const).filter((a) => new RegExp(`${a}\\s*[-+]?[\\d.]`, 'i').test(found[1]!));
}

/** The words of a G-code line (`G10 L20` → G 10, L 20), its comments left out. */
function gcodeWords(line: string): { letter: string; value: number }[] {
  const code = line.replace(/\([^)]*\)/g, ' ').replace(/;.*$/, '');
  return [...code.matchAll(/([a-z])\s*([+-]?(?:\d+\.?\d*|\.\d+))/gi)].map(([, letter, value]) => ({
    letter: letter!.toUpperCase(),
    value: Number(value),
  }));
}

/**
 * A line that moves the work zero: `G10 L2`/`G10 L20` (set it, put it back), `G92` in any form,
 * the tool length offset (`G43.1` sets it, `G49` drops it: both move Z), and the settings reset of the offsets (`$RST=#`, `$RST=*`). Read word by word, so a block
 * number, a second G word or missing spaces (`N10 G90 G10 L20 P1 X0`, `G0G92X0`) do not hide it.
 * Other `$` commands (homing, unlock, jogging) never change it.
 */
export function changesOffset(line: string): boolean {
  const text = line.trim();
  if (text.startsWith('$')) return /^\$RST\s*=\s*[#*]/i.test(text);
  const words = gcodeWords(text);
  const g = words.filter((w) => w.letter === 'G').map((w) => w.value);
  if (g.some((v) => Math.floor(v) === 92 || v === 43.1 || v === 49)) return true;
  if (!g.includes(10)) return false;
  return words.some((w) => w.letter === 'L' && (w.value === 2 || w.value === 20));
}

/**
 * A line that moves the X or Y work zero (see changesOffset): `G10 L2`/`L20` or `G92` naming X or
 * Y, the `G92.1`–`G92.3` resets and `$RST`. The tool length offset (`G43.1`, `G49`) and a zero of
 * Z alone leave X and Y.
 */
export function changesXYOffset(line: string): boolean {
  if (!changesOffset(line)) return false;
  const text = line.trim();
  if (text.startsWith('$')) return true;
  const words = gcodeWords(text);
  const g = words.filter((w) => w.letter === 'G').map((w) => w.value);
  if (g.some((v) => v === 92.1 || v === 92.2 || v === 92.3)) return true;
  const xy = words.some((w) => w.letter === 'X' || w.letter === 'Y');
  return (g.some((v) => Math.floor(v) === 92) || g.includes(10)) && xy;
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
  /**
   * Axes zeroed while the machine was not homed: their machine position was not known, so the
   * zero means nothing after the homing (it counts as not set, see zeroNow).
   */
  unhomed?: ('x' | 'y' | 'z')[];
}

export const NO_ZERO: ZeroStamp = { x: null, y: null, z: null, wco: null };

/** Within this (mm), the reported work offset is still the stamped one. */
const SAME_WCO = 1e-3;

/**
 * The zero times while the controller still has the zero Kerf stamped. A zero changed elsewhere
 * (G10 or G92 typed in the console, another program) is not known to be for this sheet. With no
 * report at hand the stamp stands. X/Y and Z count apart: every probe of a job moves the Z zero.
 * A zero set before the homing counts as not set (see ZeroStamp.unhomed, zeroUnhomed).
 */
export function zeroNow(z: ZeroStamp, wco: { x: number; y: number; z: number } | null | undefined): ZeroTimes {
  const kept = stillThere(z, wco);
  const valid = (a: 'x' | 'y' | 'z') => kept[a] && !z.unhomed?.includes(a);
  const xy = valid('x') && valid('y');
  return { x: xy ? z.x : null, y: xy ? z.y : null, z: valid('z') ? z.z : null };
}

/** Per axis: Kerf stamped a zero and the controller still has it. */
function stillThere(z: ZeroStamp, wco: { x: number; y: number; z: number } | null | undefined): Record<'x' | 'y' | 'z', boolean> {
  const stamped = z.wco;
  const kept = (a: 'x' | 'y' | 'z') => !!stamped && z[a] !== null && !(!!wco && Math.abs(wco[a] - stamped[a]) > SAME_WCO);
  const xy = kept('x') && kept('y');
  return { x: xy, y: xy, z: kept('z') };
}

/** The X/Y zero the controller has now was set before the homing ("vor der Referenzfahrt gesetzt"). */
export function zeroUnhomed(z: ZeroStamp, wco: { x: number; y: number; z: number } | null | undefined): boolean {
  return stillThere(z, wco).x && !!z.unhomed?.some((a) => a === 'x' || a === 'y');
}

export type PreflightId = 'home' | 'zero' | 'preview' | 'frame' | 'thc';

/**
 * "Umriss abfahren" must be done before Start turns green and is listed as open in the start
 * confirmation. false (the owner's decision): it is offered, marked "optional", and keeps
 * nothing waiting. The one switch for "Ablauf" (setup.ts) and the confirmation.
 */
export const FRAME_REQUIRED = false;

export interface PreflightFacts {
  homed: boolean;
  /** The controller reports a work offset. */
  wcoKnown: boolean;
  /** The Z work zero sits at the top of the travel: never set on a sheet (see zeroZAtTop). */
  zTop: boolean;
  zero: ZeroTimes;
  /** The X/Y zero the controller has was set before the homing (zeroUnhomed): it counts as not set. */
  unhomed?: boolean;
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
  /**
   * When the last run ended, of any job on this target (machine.cutAt); for a rest job only a run
   * of the rest job itself (its doneAt), as it goes on with the zero of the run it continues. A
   * zero set before it was used by that cut; one set since belongs to the next.
   */
  cutAt: number | null;
  /** Set point of the job and of the THC; null hides the line (no THC value in the job, or no THC). */
  thc: { job: number; set: number } | null;
}

export interface PreflightItem {
  id: PreflightId;
  ok: boolean;
  /** State in a few words: "gesetzt 10:42", "noch nicht" … */
  state: string;
  /** For the start confirmation, when the point is open. */
  open: string;
  /** Open and worth a warning (amber): a zero from before, a THC set point that differs. */
  warn: boolean;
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

/** Both X and Y were set, at `since` or later. */
export function xySetSince(z: ZeroTimes, since: number): boolean {
  return z.x !== null && z.y !== null && Math.min(z.x, z.y) >= since;
}

const volts = (v: number) => m().preflight.thc.volts(num(v, 1));

/** Points of the list count from the load, or from the end of the last run of this job. */
function countsFrom(loadedAt: number, doneAt: number | null): number {
  return Math.max(loadedAt, doneAt ?? 0);
}

/**
 * The job already ran with the zero it has now: starting it from the top cuts the same place
 * again. A zero set since is a new place.
 */
export function cutBefore(zero: ZeroTimes, doneAt: number | null): boolean {
  return doneAt !== null && !xySetSince(zero, doneAt);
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

/** A rest job whose X or Y zero was set after the interrupted run ended: it would cut offset. */
export function restZeroMoved(zero: ZeroTimes, restAfter: number | null | undefined): boolean {
  if (restAfter === null || restAfter === undefined) return false;
  return (zero.x !== null && zero.x > restAfter) || (zero.y !== null && zero.y > restAfter);
}

/** The zero facts of "Ablauf" and of "Vor dem Start". */
export type ZeroFacts = Pick<PreflightFacts, 'zTop' | 'zero' | 'unhomed' | 'cutAt' | 'doneAt' | 'restAfter'>;

/**
 * Z0 lies on the sheet: probed (or zeroed) after the homing and still there (a job's probe moves
 * it, see zeroNow), or the loaded job ran, which probes before every pierce; for a rest job the
 * run it continues. A cut of another job does not count. Never at the top of the travel, where
 * the safe height has no room.
 */
export function zeroZSet(f: ZeroFacts): boolean {
  if (f.zTop) return false;
  return f.zero.z !== null || f.doneAt !== null || (f.restAfter !== null && f.restAfter !== undefined);
}

/**
 * Whether X/Y and Z are set for the sheet. The rule: a zero counts when it was set after the
 * homing and no run used it since; a change of target clears it (machine.zero). Loading a job
 * does not undo it, so "home, zero, load the job" works. `used`: a run used the X/Y zero (amber
 * "schon geschnitten"); `moved`: a rest job's X/Y zero was set after the run it continues.
 */
export function zeroState(f: ZeroFacts): { xyOk: boolean; zOk: boolean; moved: boolean; used: boolean } {
  const moved = restZeroMoved(f.zero, f.restAfter);
  const used = xyZeroAt(f.zero) !== null && cutBefore(f.zero, f.cutAt);
  return { xyOk: xySetSince(f.zero, f.cutAt ?? 0) && !moved, zOk: zeroZSet(f), moved, used };
}

export function preflight(f: PreflightFacts): PreflightItem[] {
  const t = m().preflight;
  const z = t.zero;
  const since = countsFrom(f.loadedAt, f.doneAt);
  const { xyOk, zOk, moved, used: usedZero } = zeroState(f);
  const zeroOk = xyOk && zOk;
  const zeroAt = xyZeroAt(f.zero);
  /** Why X/Y is open, in a few words; `check` adds "prüfen" where it stands alone. */
  const xyState = (check: boolean) => {
    if (moved) return z.moved;
    if (f.unhomed) return check ? z.check(z.unhomed) : z.unhomed;
    if (!usedZero && !f.wcoKnown) return z.unknown;
    const why = usedZero ? z.cut : z.old;
    return check ? z.check(why) : why;
  };
  const xyOpen = moved ? z.openMoved : usedZero ? z.openCut : z.openOld;
  // An outline run before the latest zero went around a different place.
  const lastZero = Math.max(f.zero.x ?? 0, f.zero.y ?? 0);
  const framedOk = f.framedAt !== null && f.framedAt >= since && f.framedAt >= lastZero;
  const items: PreflightItem[] = [
    {
      id: 'home',
      ok: f.homed,
      state: f.homed ? t.home.done : t.home.notYet,
      open: t.home.open,
      warn: false,
    },
    {
      id: 'zero',
      ok: zeroOk,
      // X/Y first: Z is probed over the sheet once the job's place on it is known.
      state:
        zeroOk && zeroAt !== null
          ? z.setAt(clockTime(zeroAt))
          : xyOk
            ? z.zOverSheet
            : zOk || !f.wcoKnown
              ? xyState(true)
              : z.xyAndZ(xyState(false)),
      open: xyOk ? z.zMissing : zOk ? xyOpen : `${xyOpen}, ${z.zMissing}`,
      warn: moved || (!zeroOk && f.wcoKnown),
    },
    {
      id: 'preview',
      ok: f.previewSeen,
      state: f.previewSeen ? t.preview.yes : t.preview.notYet,
      open: t.preview.open,
      warn: false,
    },
    {
      id: 'frame',
      ok: framedOk,
      state:
        framedOk && f.framedAt !== null
          ? t.frame.at(clockTime(f.framedAt))
          : f.framedAt !== null && f.framedAt >= since
            ? t.frame.beforeZero
            : f.framedAt !== null && f.framedAt >= f.loadedAt
              ? t.frame.beforeCut
              : t.frame.notYet,
      open: t.frame.open,
      warn: false,
    },
  ];
  if (f.thc) {
    const ok = sameVolts(f.thc.job, f.thc.set);
    items.push({
      id: 'thc',
      ok,
      state: ok ? volts(f.thc.set) : t.thc.differs(num(f.thc.job, 1), num(f.thc.set, 1)),
      open: t.thc.open,
      warn: !ok,
    });
  }
  return items;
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
  const t = m().preflight.frameBlock;
  if (!f.connected) return t.offline;
  if (f.running) return t.running;
  if (f.offsetPending) return t.zeroPending;
  if (!f.idle) return t.notReady;
  if (!f.travelOk) return t.travel;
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
  /** See PreflightFacts. */
  cutAt: number | null;
  /** Contour a rest job starts with (0: the whole job). */
  resumedAt: number;
  /** See PreflightFacts. */
  doneAt: number | null;
  /** See PreflightFacts. */
  restAfter?: number | null;
  /** Now (ms), for "vor N min". */
  now: number;
  /** Sheet turned by the edge measurement (degrees); 0 straight. */
  rotation?: number;
  items: PreflightItem[];
  /** What lies on the table when it is no rectangle: a traced free shape or a hole pattern (E5). */
  shape?: ConfirmShape;
}

/**
 * The free shape (4a): its points and when it was traced. A hole pattern (6b): how its reference
 * was found and the state of the tour of its holes.
 */
export type ConfirmShape = { kind: 'free'; points: number; at: number } | { kind: 'holes'; how: RefHow; tour: Tour };

export interface ConfirmText {
  title: string;
  note: string;
  /** The real values: job, pierces, duration. The zero is in `sheet`, in words (11.8). */
  facts: string[];
  /** The name of that row: "Blech", for a hole pattern "Teil". */
  sheetName: string;
  /** The row "Blech": where the corner is and how the sheet lies; `caution`: a tick Starten waits for. */
  sheet: SheetRow;
  /** Points of the list still open, or null. The THC has its own lines in the confirmation. */
  open: string | null;
  /** Amber: a rest job's zero moved; null otherwise. */
  again: string | null;
  /** The start button: in the simulator it says so. */
  start: string;
}

/** The two start buttons when the THC set point differs from the job's (volts already formatted). */
export function thcStartLabels(simulated: boolean, jobVolts: string, thcVolts: string): { set: string; keep: string } {
  const t = m().preflight.thcStart;
  return { set: t.set(jobVolts, simulated), keep: t.keep(thcVolts, simulated) };
}

/** `vor 5 min`, `vor 2 h`; under a minute `gerade eben`. */
export function agoText(ms: number): string {
  const t = m().preflight.ago;
  const min = Math.floor(ms / 60_000);
  if (min < 1) return t.now;
  return min < 60 ? t.min(min) : t.h(Math.floor(min / 60));
}

/** `m:ss` */
export function minutesText(s: number): string {
  const total = Math.round(s);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/**
 * A job's time in words, the same everywhere (Schneiden, the job, Fertig, hole patterns): an
 * estimate `ca. 3:15 min`, a time measured (`about` false) `3:15 min`.
 */
export function durationText(s: number, about = true): string {
  const t = minutesText(s);
  return about ? m().common.about(t) : m().common.took(t);
}

/** The row "Blech" of the start confirmation (11.8). */
export interface SheetRow {
  /** Plain words, no coordinates: "Ecke links vorne, gesetzt 12:17 · liegt gerade". */
  text: string;
  /** Amber: the sheet may not lie as the corner says; the tick Starten waits for. Null: all fine. */
  caution: { tick: string } | null;
}

/** `12:17`, `gestern 16:05`, `17.12. 16:05` (`um`: with "um"/"at" for a sentence). */
export function whenText(at: number, now: number, um = false): string {
  const t = m().preflight.when;
  const day = (ms: number) => new Date(ms).setHours(0, 0, 0, 0);
  const days = Math.round((day(now) - day(at)) / 86_400_000);
  const time = clockTime(at);
  if (days <= 0) return um ? t.todayAt(time) : time;
  if (days === 1) return um ? t.yesterdayAt(time) : t.yesterday(time);
  const d = new Date(at);
  const date = `${d.getDate()}.${d.getMonth() + 1}.`;
  return um ? t.dayAt(date, time) : t.day(date, time);
}

/**
 * Where the corner is and how the sheet lies, in words. A corner from before the job was made and
 * a job that already ran with this corner each need a tick: the sheet may be another one.
 */
export function sheetRow(f: ConfirmFacts): SheetRow {
  const c = m().preflight.confirm.sheet;
  const at = xyZeroAt(f.zero);
  const fresh = xySetSince(f.zero, f.cutAt ?? 0) && at !== null;
  const turn = f.rotation ? c.turned(num(Math.abs(f.rotation), 1)) : c.straight;
  if (f.doneAt !== null && cutBefore(f.zero, f.doneAt)) {
    return { text: c.cutAgain(agoText(f.now - f.doneAt)), caution: { tick: c.cutAgainTick } };
  }
  if (at === null) return { text: c.unknown, caution: { tick: c.unknownTick } };
  if (!fresh) return { text: c.old(whenText(at, f.now)), caution: { tick: c.oldTick(whenText(at, f.now, true)) } };
  const s = f.shape;
  if (s?.kind === 'free') return { text: c.free(s.points, clockTime(s.at)), caution: null };
  const setAt = m().preflight.zero.setAt(clockTime(at));
  if (s?.kind === 'holes') {
    const tour = s.tour === 'done' ? c.toured : s.tour === 'first' ? m().machine.part.firstPart : null;
    return { text: `${c.reference[s.how]}, ${setAt}${[tour, f.rotation ? turn : null].map((p) => (p ? ` · ${p}` : '')).join('')}`, caution: null };
  }
  return { text: `${c.corner}, ${setAt} · ${turn}`, caution: null };
}

export function confirmText(f: ConfirmFacts): ConfirmText {
  const t = m().preflight;
  const c = t.confirm;
  const sheet = sheetRow(f);
  const open = f.items.filter((i) => !i.ok && i.id !== 'thc' && (FRAME_REQUIRED || i.id !== 'frame')).map((i) => i.open);
  return {
    title: f.simulated ? c.titleSim : f.resumedAt ? c.titleFrom(f.resumedAt) : c.title,
    note: f.simulated ? c.noteSim : c.note,
    facts: [f.name, c.pierces(f.pierces, durationText(f.duration))],
    sheetName: f.shape?.kind === 'holes' ? c.sheet.part : c.sheet.name,
    sheet,
    open: open.length ? c.open(open.join(', ')) : null,
    again: restZeroMoved(f.zero, f.restAfter) ? `${t.restZeroMoved}.` : null,
    start: f.simulated ? c.startSim : c.start,
  };
}
