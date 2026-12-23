/**
 * The cut data page (Design-Konzept section 5, S2): the values in the order of a cut with what
 * each does, which ones the operator changed against the table, and the help per cut edge ("Schnitt
 * nicht gut?", also from "Wie war der Schnitt?" in Fertig) with one suggested change.
 */
import { CUT_LIMITS, fieldRange, type CutField } from './cut-overrides';
import type { CutParams } from './types';
import type { CutRating } from '../finish';

/** What can be seen at a cut edge that is not good. */
export type Symptom = Exclude<CutRating, 'good'>;
export const SYMPTOMS: readonly Symptom[] = ['drossBelow', 'drossAbove', 'bevel', 'notThrough'];

/** A value on the page: the cut values, the current (set on the Powermax) and the overburn (a CAM option). */
export type RowId = CutField | 'current' | 'overburn';

export interface CutRow {
  id: RowId;
  value: number;
  /** The guide value (the table's, the default overburn); the row is changed when it differs. */
  base: number;
  changed: boolean;
  unit: string;
  /** False for the current: it is set on the Powermax, the job only names it. */
  editable: boolean;
}

const UNITS: Record<RowId, string> = {
  pierceHeight: 'mm',
  pierceDelay: 's',
  overburn: 'mm',
  cutHeight: 'mm',
  feed: 'mm/min',
  current: 'A',
  volts: 'V',
  kerf: 'mm',
};

/** The groups of the page, in the order of a cut: pierce, end of the contour, cutting. */
export const GROUPS = {
  pierce: ['pierceHeight', 'pierceDelay'],
  end: ['overburn'],
  cut: ['cutHeight', 'feed', 'current', 'volts', 'kerf'],
} as const satisfies Record<string, readonly RowId[]>;

const differs = (a: number, b: number) => Math.abs(a - b) > 1e-9;

/** One row: `cut` the values in use, `table` the guide values, the overburn now and its default. */
export function cutRow(id: RowId, cut: CutParams, table: CutParams, overburn: { now: number; base: number }): CutRow {
  const value = id === 'overburn' ? overburn.now : cut[id];
  const base = id === 'overburn' ? overburn.base : table[id];
  return { id, value, base, changed: differs(value, base), unit: UNITS[id], editable: id !== 'current' };
}

/** A change the help suggests: the field, the value now and the new one. */
export interface Change {
  field: CutField;
  from: number;
  to: number;
  /** The change in percent (feed); null where it is a step (volts) or goes to the guide value. */
  pct: number | null;
  /** The new value is the guide value of the table. */
  toTable?: true;
}

/** Feed steps the operator reads easily: 50 mm/min from 1000 on, 10 below. */
function roundFeed(v: number): number {
  const step = v >= 1000 ? 50 : 10;
  return Math.round(v / step) * step;
}

/** The feed by `pct` percent, rounded, at least one step away and within its range; null at the edge. */
function feedBy(cut: CutParams, pct: number): Change | null {
  const r = CUT_LIMITS.feed;
  let to = roundFeed(cut.feed * (1 + pct / 100));
  if (to === cut.feed) to = cut.feed + Math.sign(pct) * (cut.feed >= 1000 ? 50 : 10);
  to = Math.min(r.max, Math.max(r.min, to));
  return differs(to, cut.feed) ? { field: 'feed', from: cut.feed, to, pct } : null;
}

/**
 * The feed towards the guide value of the table: up by 10 % and never above it, or back to it from
 * above, as cutting too fast leaves dross below as well; null once it is there.
 */
function feedToTable(cut: CutParams, table: CutParams): Change | null {
  if (!differs(cut.feed, table.feed)) return null;
  const c = cut.feed < table.feed ? feedBy(cut, 10) : null;
  return c && c.to < table.feed ? c : { field: 'feed', from: cut.feed, to: table.feed, pct: null, toTable: true };
}

/** The cut voltage by `dv` volts (lower: the THC takes the torch closer), within its range. */
function voltsBy(cut: CutParams, dv: number): Change | null {
  const r = fieldRange('volts', cut);
  const to = Math.min(r.max, Math.max(r.min, Math.round((cut.volts + dv) * 10) / 10));
  return differs(to, cut.volts) ? { field: 'volts', from: cut.volts, to, pct: null } : null;
}

/** The cut height by `dh` mm, for a machine without a THC, within its range. */
function heightBy(cut: CutParams, dh: number): Change | null {
  const r = fieldRange('cutHeight', cut);
  const to = Math.min(r.max, Math.max(r.min, Math.round((cut.cutHeight + dh) * 10) / 10));
  return differs(to, cut.cutHeight) ? { field: 'cutHeight', from: cut.cutHeight, to, pct: null } : null;
}

/**
 * The suggestion per symptom, as plasma cut guides give it: dross below means too slow (faster),
 * dross on top and not through too fast (slower), a bevelled edge a torch too high (lower cut
 * voltage, or without a THC a lower cut height). Null when the value is at the edge of its range
 * already; for dross below that is the guide value of `table`: there the cause is the height, the
 * nozzle or the electrode, and each "faster" would only lead further away from it.
 */
export function suggest(symptom: Symptom, cut: CutParams, table: CutParams, thc = true): Change | null {
  switch (symptom) {
    case 'drossBelow':
      return feedToTable(cut, table);
    case 'drossAbove':
    case 'notThrough':
      return feedBy(cut, -10);
    case 'bevel':
      return thc ? voltsBy(cut, -3) : heightBy(cut, -0.2);
  }
}
