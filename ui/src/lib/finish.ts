/**
 * Running, Pause and Fertig in facts (Design-Konzept section 3, M7 and M3): the feed override of
 * the run and since which contour it stands, the torch in a pause, the end of the run in one line,
 * the cut rating, the feed the run cut with, to keep in the material's cut data, and where the
 * torch stands after it.
 */
import { CUT_LIMITS, STANDARD_CARTRIDGE, cartridgeOf } from './cam/cut-overrides';
import type { CutParams } from './cam/types';
import { num } from './i18n/format';
import { m } from './i18n/i18n.svelte';
import { durationText } from './job/preflight';

/** The feed override and the contour (1-based) it was set in; `since` null at 100 %. */
export interface FeedRecord {
  pct: number;
  since: number | null;
}

export const FEED_FULL: FeedRecord = { pct: 100, since: null };

/** The record after a report of `pct` while contour `contour` is cut: a change starts anew there. */
export function feedStep(r: FeedRecord, pct: number, contour: number): FeedRecord {
  if (pct === r.pct) return r;
  return pct === 100 ? FEED_FULL : { pct, since: Math.max(1, contour) };
}

/** Under the override in the run display: `ab Kontur 4`, `wie im Job` at 100 %. */
export function feedSince(r: FeedRecord): string {
  const t = m().runView;
  return r.since === null ? t.feedAsJob : t.feedSince(r.since);
}

/** The override buttons: −10 %, back to 100 %, +10 %, within the controller's 10 … 200 %. */
export function feedButtons(pct: number): { minus: boolean; reset: boolean; plus: boolean } {
  return { minus: pct > 10, reset: pct !== 100, plus: pct < 200 };
}

/**
 * The torch in a pause, as the THC sees it: `on` the arc still burns (a feed hold alone does not
 * switch the plasma off), `off` no arc and the torch switched off (THC off, enable off), `enabled`
 * switched on without an arc (a pause during the pierce: it may still fire), `unknown` without a
 * fresh THC report.
 */
export type PauseTorch = 'off' | 'on' | 'enabled' | 'unknown';

export function pauseTorch(thc: {
  connected: boolean;
  stale: boolean;
  status: { arcOk: boolean; enable: boolean; code: number } | null;
}): PauseTorch {
  const s = thc.status;
  if (!thc.connected || thc.stale || !s) return 'unknown';
  if (s.arcOk) return 'on';
  return !s.enable && s.code === 0 ? 'off' : 'enabled';
}

/**
 * Under the sheet picture in Fertig: where the torch stands, in words. Over the corner when it is
 * within 1 mm of it, else how far right and back of it; the height above the surface.
 */
export function torchLine(wpos: { x: number; y: number; z: number } | null): string | null {
  if (!wpos) return null;
  const t = m().machine.finished;
  const z = num(wpos.z, 1);
  if (Math.hypot(wpos.x, wpos.y) < 1) return t.torchCorner(z);
  return t.torchFrom(num(wpos.x, 0), num(wpos.y, 0), z);
}

/** `27 Konturen in 3:12`; without a known start `27 Konturen geschnitten`. */
export function finishTitle(contours: number, ms: number | null, holes = false): string {
  // A hole pattern counts holes (rule 4: the operator's word, not "Konturen").
  if (holes) {
    const pt = m().machine.part;
    return ms === null || ms < 0 ? pt.holesCut(contours) : pt.holesIn(contours, durationText(ms / 1000, false));
  }
  const t = m().machine.finished;
  return ms === null || ms < 0 ? m().jobRun.outcome.cut(contours) : t.title(contours, durationText(ms / 1000, false));
}

/** The answers to "Wie war der Schnitt?", in the order of the tiles. */
export const RATINGS = ['good', 'drossBelow', 'drossAbove', 'bevel', 'notThrough'] as const;
export type CutRating = (typeof RATINGS)[number];

/** The cut data a Kerf job was made with, from its head lines; null for other files. */
export interface JobCut {
  material: string;
  thickness: number;
  torch: string;
  /** 'Standard' when the head names none. */
  cartridge: string;
  /** Feed of the cut (mm/min). */
  feed: number;
}

const NUMBER = String.raw`(\d+(?:[.,]\d+)?)`;
const MATERIAL = new RegExp(String.raw`^\(Material: (.+?) ${NUMBER} mm, ${NUMBER} A, (.+?)(?:, (FineCut langsam|FineCut))?(?:, (?:Richtwerte|guide values))?\)\s*$`, 'm');
const FEED = new RegExp(String.raw`^\((?:Vorschub|Feed) ${NUMBER} mm\/min`, 'm');
const toNumber = (s: string) => Number(s.replace(',', '.'));

/**
 * Reads the head of a job Kerf made (kerf-cam gcode.rs writes `(Material: Baustahl 3 mm, 45 A,
 * Maschinenbrenner)`, with `, FineCut` after the torch for a FineCut cartridge, and `(Vorschub 2540 mm/min, …)`, in German or English).
 */
export function jobCut(text: string): JobCut | null {
  const head = text.slice(0, 2000);
  const mat = MATERIAL.exec(head);
  const feed = FEED.exec(head);
  if (!mat || !feed) return null;
  return { material: mat[1]!, thickness: toNumber(mat[2]!), torch: mat[4]!, cartridge: mat[5] ?? STANDARD_CARTRIDGE, feed: toNumber(feed[1]!) };
}

/** Names as the job head writes them: ASCII only (kerf-cam spells umlauts out). */
function ascii(s: string): string {
  return s
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/Ä/g, 'Ae')
    .replace(/Ö/g, 'Oe')
    .replace(/Ü/g, 'Ue')
    .replace(/ß/g, 'ss')
    .toLowerCase();
}

/** The cut table entry the job was made with; null when the table has none like it. */
export function tableEntry(table: readonly CutParams[], c: JobCut): CutParams | null {
  return (
    table.find(
      (e) => ascii(e.material) === ascii(c.material) && ascii(e.torch) === ascii(c.torch) && cartridgeOf(e) === c.cartridge && Math.abs(e.thickness - c.thickness) < 1e-6,
    ) ?? null
  );
}

/** The feed the run cut with at `pct` percent, whole mm/min, within what the cut data allows. */
export function scaledFeed(feed: number, pct: number): number {
  const r = CUT_LIMITS.feed;
  return Math.min(r.max, Math.max(r.min, Math.round((feed * pct) / 100)));
}

/**
 * The line "Vorschub lief zuletzt auf 90 %" after a run with the override off 100 %; null at 100 %.
 * `since`: the contour it changed in, when that was after the first (a run in part at 100 %).
 * `feed` is the new value for the material when the job names an entry of the cut table; null for
 * a file from elsewhere (`cut` null: change it in the CAM program) or a Kerf job whose entry is
 * gone from the table (`cut` set). `written`: it was taken into the material.
 */
export interface FeedHint {
  pct: number;
  since: number | null;
  feed: number | null;
  cut: JobCut | null;
  entry: CutParams | null;
  written: boolean;
}

export function feedHint(f: { feed: FeedRecord; written: boolean; cut: JobCut | null; table: readonly CutParams[] }): FeedHint | null {
  const { pct, since } = f.feed;
  if (pct === 100) return null;
  const entry = f.cut ? tableEntry(f.table, f.cut) : null;
  return {
    pct,
    since: since !== null && since > 1 ? since : null,
    feed: entry && f.cut ? scaledFeed(f.cut.feed, pct) : null,
    cut: f.cut,
    entry,
    written: f.written,
  };
}

/**
 * The feed override back to `pct` in steps the controller knows: 100 % first, then
 * 10 % at a time (an undo after "merken" puts back what the run had).
 */
export function overrideSteps(pct: number): ('feedReset' | 'feedPlus10' | 'feedMinus10')[] {
  const n = Math.round((pct - 100) / 10);
  return ['feedReset', ...Array<'feedPlus10' | 'feedMinus10'>(Math.abs(n)).fill(n > 0 ? 'feedPlus10' : 'feedMinus10')];
}
