/**
 * A job run in numbers: which contour, how far, how long still, and where a stopped job can go on.
 *
 * The controller only reports the last line it accepted. M3 and M5 wait until every move before
 * them is done (the planner is emptied before the torch switches), so a contour is cut completely
 * exactly when its torch-off (M5) was accepted. The time and the percentage run ahead of the torch
 * by the moves in the planner; they are estimates ("noch ca.").
 */
import type { JobEnd } from '../backend/types';
import { m } from '../i18n/i18n.svelte';
import { errorText } from '../machine-format';
import { minutesText } from './preflight';
import type { Program } from './program';

/** Torch-off line per contour; missing for a contour whose torch stays on to the end. */
function torchOffLines(p: Program): number[] {
  const out: number[] = [];
  for (const mark of p.marks) if (mark.kind === 'torchOff' && mark.contour >= 0) out[mark.contour] = mark.line;
  return out;
}

/**
 * The contour (0-based) still open once the controller accepted line `line`: the first one whose
 * torch-off was not accepted yet; `contours.length` when all are cut.
 */
export function openContour(p: Program, line: number): number {
  const ends = torchOffLines(p);
  const i = p.contours.findIndex((c) => line < (ends[c.index] ?? Infinity));
  return i < 0 ? p.contours.length : i;
}

/** Step of the SD percentage FluidNC reports (two decimals); it may be rounded up by that much. */
export const SD_PERCENT_STEP = 0.01;

/**
 * Lines of an SD file surely done once the controller reports `percent` of it read (`ends`: byte
 * offset at the end of each line). As kerf-fluidnc `sd_lines_done`: FluidNC reads a line, then
 * runs it, and an M5 waits there until the planner is empty. So the last line read does not count,
 * and a contour is done once the line after its M5 was read. When in doubt one line too few: a
 * resume starts a contour early rather than skipping the rest of one.
 */
export function sdLinesDone(ends: readonly number[], percent: number): number {
  const size = ends.at(-1) ?? 0;
  const pct = Math.max(0, Math.min(100, percent) - SD_PERCENT_STEP);
  const read = (pct / 100) * size;
  let n = 0;
  while (n < ends.length && ends[n]! <= read) n++;
  return Math.max(0, n - 1);
}

const utf8 = new TextEncoder();

/**
 * Byte offset at the end of each line of the SD file (lines joined by `\n`), as the controller
 * counts the percentage read: in UTF-8 bytes, not string length.
 */
export function lineEnds(lines: readonly string[]): number[] {
  let at = 0;
  return lines.map((l) => (at += utf8.encode(l).length + 1));
}

/**
 * The end text for a line the controller rejected. `line`: that line in the opened file (0: a
 * line Kerf put before the job). A streamed job knows the line exactly; an SD job only knows the
 * lines surely done before it, so the rejected one is that line or a later one. `step`: the
 * command (1-based) of an outline run or probe test instead, which come from no file.
 */
export function rejectedText(f: { line: number; code: number; exact: boolean; step?: number }): string {
  return `Abgebrochen: ${rejectedWhat(f)} (error:${f.code} – ${errorText(f.code)})`;
}

function rejectedWhat(f: { line: number; exact: boolean; step?: number }): string {
  if (f.step !== undefined) return `Befehl ${f.step} abgelehnt`;
  if (f.exact) return f.line > 0 ? `Zeile ${f.line} abgelehnt` : 'Vorbereitung vor dem Job abgelehnt';
  return f.line > 0 ? `Zeile ${f.line} oder eine spätere abgelehnt` : 'Job gleich am Anfang abgelehnt';
}

/** Program time (s) at the end of the last move up to line `line`. */
export function timeAtLine(p: Program, line: number): number {
  let t = 0;
  for (const mv of p.moves) {
    if (mv.line > line) break;
    t = mv.t1;
  }
  return t;
}

/**
 * Seconds still to go from program time `t`. The feed override stretches or shortens the cut and
 * travel moves; rapids and dwells keep their time.
 */
export function remainingSeconds(p: Program, t: number, feedPct: number): number {
  const left = Math.max(0, p.duration - t);
  let fed = 0;
  for (const mv of p.moves) if (mv.kind !== 'rapid' && mv.t1 > t) fed += mv.t1 - Math.max(mv.t0, t);
  return Math.max(0, left + fed * (100 / Math.max(1, feedPct) - 1));
}

export interface RunFacts {
  /** The loaded program (a rest job after a resume). */
  program: Program;
  /** The whole job behind a rest job; null for a whole job. */
  full: Program | null;
  /** Contour (1-based) a rest job starts with; 0 for a whole job. */
  resumedAt: number;
  /** Last line of the loaded program the controller accepted (0: none yet). */
  line: number;
  /** Feed override in percent. */
  feedPct: number;
}

export interface RunProgress {
  /** Contour being cut or next, counted in the whole job (1-based); 0 for a job without one. */
  contour: number;
  total: number;
  /** Share of the whole job's time done; 99 at most while it runs. */
  percent: number;
  /** Seconds still to go. */
  remaining: number;
}

export function runProgress(f: RunFacts): RunProgress {
  const p = f.program;
  const total = f.full?.contours.length ?? p.contours.length;
  const contour = total ? Math.min(openContour(p, f.line) + (f.resumedAt || 1), total) : 0;
  const t = timeAtLine(p, f.line);
  // A rest job: the part of the whole job before it counts as done.
  const before = f.full ? Math.max(0, f.full.duration - p.duration) : 0;
  const whole = before + p.duration;
  const percent = whole > 0 ? Math.min(99, Math.floor((100 * (before + t)) / whole)) : 0;
  return { contour, total, percent, remaining: remainingSeconds(p, t, f.feedPct) };
}

/** For the status bar: `Job 45 % · Kontur 7/12 · noch 1:20`. */
export function barText(r: RunProgress): string {
  const t = m().run;
  return [t.percent(r.percent), r.total ? t.contour(r.contour, r.total) : '', t.left(minutesText(r.remaining))].filter(Boolean).join(' · ');
}

/** For the run display: `Kontur 7 von 12`. */
export function contourText(r: RunProgress): string {
  return r.total ? `Kontur ${r.contour} von ${r.total}` : 'Keine Kontur';
}

/** How a job run ended: the controller's end, or `refused` when it never took the job. */
export type EndKind = JobEnd['kind'] | 'refused';

export interface OutcomeFacts {
  end: EndKind;
  /** The end message of the job store (`Abgebrochen: …`). */
  result: string | null;
  program: Program;
  full: Program | null;
  resumedAt: number;
  /** Last line of the loaded program the controller accepted. */
  line: number;
  /** The controller is in alarm now (a reset during a cut ends in one, too). */
  alarm: boolean;
  /** A homing finished since the connect; an alarm clears it. */
  homed: boolean;
}

export interface Outcome {
  kind: 'done' | 'stopped' | 'aborted';
  /** `Gestoppt in Kontur 7 von 12`, `Fertig` … */
  title: string;
  /** Why it ended, in the operator's words; null when the title says it. */
  reason: string | null;
  /** Where the job can go on: contour index in the loaded program, and its number in the whole job. */
  resume: { index: number; number: number } | null;
  /** After an alarm, until the next homing: homing needed, the zero stays, the sheet must not move. */
  alarmSteps: boolean;
}

/** The short word for the status bar once the job ended. */
export function endWord(kind: Outcome['kind']): string {
  const t = m().run;
  return kind === 'done' ? t.done : kind === 'stopped' ? t.stopped : t.aborted;
}

/** What to show once a job run ended; null while it may still run. */
export function runOutcome(f: OutcomeFacts): Outcome | null {
  if (f.end === 'detached') return null;
  const p = f.program;
  const total = f.full?.contours.length ?? p.contours.length;
  if (f.end === 'done') {
    // After a dropped link the controller's end is all Kerf knows; it says so.
    const counted = total ? `${total === 1 ? '1 Kontur' : `${total} Konturen`} geschnitten` : null;
    return { kind: 'done', title: 'Fertig', reason: f.result && f.result !== 'Fertig' ? f.result : counted, resume: null, alarmSteps: false };
  }
  const kind = f.end === 'cancelled' ? 'stopped' : 'aborted';
  const word = endWord(kind);
  const reason = f.result?.replace(/^Abgebrochen:\s*/, '').replace(/^Gestoppt$/, '') || null;
  const alarmSteps = f.alarm || (f.end === 'alarm' && !f.homed);
  // The controller never took the job: nothing was cut, the start can simply be repeated.
  if (f.end === 'refused') return { kind, title: 'Nicht gestartet', reason, resume: null, alarmSteps };
  const open = openContour(p, f.line);
  if (open >= p.contours.length) return { kind, title: `${word} nach der letzten Kontur`, reason, resume: null, alarmSteps };
  const number = open + (f.resumedAt || 1);
  return { kind, title: `${word} in Kontur ${number} von ${total}`, reason, resume: { index: open, number }, alarmSteps };
}

/** Why a run ended early, without the "Abgebrochen:" most end texts start with. */
export function endReason(result: string): string {
  return result.replace(/^Abgebrochen:\s*/, '');
}

/** The run line in "Job" beside the run display: an outline run or sequence under way, or a job. */
export interface SideRun {
  text: string;
  /** Show the progress bar: only for a job, so an outline run or a probe never reads as one. */
  bar: boolean;
}

export function sideRun(f: {
  kind: 'job' | 'frame' | 'sequence';
  running: boolean;
  /** What an outline run or sequence does (job.task). */
  task: string | null;
  via: 'sd' | 'stream' | null;
  /** Last line the controller accepted, in the opened file (0: none yet). */
  fileLine: number;
  result: string | null;
  /** Share of an SD file read after a reconnect, or null. */
  detachedPct: number | null;
}): SideRun | null {
  // Their end goes to a notice: nothing stays behind that reads as a job that ran.
  if (f.kind !== 'job') return f.running ? { text: f.task ?? '', bar: false } : null;
  if (f.running) return { text: `Läuft ${f.via === 'sd' ? 'von der SD-Karte · gelesen' : '· gesendet'} bis Zeile ${f.fileLine || '–'}`, bar: true };
  if (!f.result) return null;
  const read = f.detachedPct !== null ? ` · ${Math.round(f.detachedPct)} % der Datei gelesen` : '';
  return { text: `${f.result}${read}`, bar: true };
}

/**
 * The line under "Ein Job läuft (von vorher)" (a job found running after a reload): what Kerf
 * knows of a job it did not start here. `pct`: share of the SD file read, when reported.
 */
export function adoptedNote(via: 'sd' | 'stream', pct: number | null): string {
  const how =
    via === 'sd'
      ? `Von der SD-Karte${pct !== null ? `, ${Math.round(pct)} % der Datei gelesen` : ''}.`
      : 'Kerf sendet ihn weiter, zeigt aber keinen Fortschritt.';
  return `${how} Anhalten: Stopp in der Statusleiste.`;
}

/** Why "Ab Kontur N fortsetzen" is locked after a stop or abort; null when it may be used. */
export function resumeBlock(f: { connected: boolean; alarm: boolean }): string | null {
  if (!f.connected) return 'Nicht verbunden';
  if (f.alarm) return 'Erst Referenzfahrt';
  return null;
}

/**
 * The steps after an alarm in the result box. With "Erst Referenzfahrt" under the locked button
 * the homing is not said a second time.
 */
export function alarmStepsText(block: string | null): string {
  // Non-breaking before each dot, so a wrapped line never starts with one.
  return block === 'Erst Referenzfahrt' ? 'Nullpunkt bleibt\u00a0· Blech nicht verschieben' : 'Referenzfahrt nötig\u00a0· Nullpunkt bleibt\u00a0· Blech nicht verschieben';
}

/**
 * The reason line at a locked resume button; none when the stop reason above already says it.
 * The reason may come from the backend in either language ("Verbindung getrennt" / "Connection lost").
 */
export function blockLine(block: string | null, reason: string | null): string | null {
  if (block === 'Nicht verbunden' && /^(Verbindung|Connection)/.test(reason ?? '')) return null;
  return block;
}
