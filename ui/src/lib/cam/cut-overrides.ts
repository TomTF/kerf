/**
 * The operator's own cut values: changes to the guide values of the cut table, and the mark
 * "checked after a test cut", per torch, cartridge, material and thickness. They go into the job exactly
 * like the table values (`applyOverride`), so they also change the sheet fingerprint.
 */
import { m } from '../i18n/i18n.svelte';
import { maxXyRate } from '../machine-limits';
import { consumableKeys, ROW_LIMITS, type Consumable } from '../profile/profile';
import { profiles } from '../profile/profile.svelte';
import type { CutParams } from './types';

/** The values the operator may change. Current stays as the table says: it is set on the plasma source. */
export const CUT_FIELDS = ['feed', 'volts', 'kerf', 'pierceDelay', 'pierceHeight', 'cutHeight'] as const;
export type CutField = (typeof CUT_FIELDS)[number];
export type CutValues = Pick<CutParams, CutField>;

export interface CutOverride {
  values: Partial<CutValues>;
  /** ISO date of the test cut that confirmed the values; gone as soon as a value changes. */
  checkedAt?: string;
}

/** By `cutKey`. */
export type CutOverrides = Record<string, CutOverride>;

/**
 * The range each value may take. Pierce height stays above cut height and below the safe height
 * of 15 mm; the fields keep the two apart (see `fieldRange`).
 */
export const CUT_LIMITS: Record<CutField, { min: number; max: number }> = {
  /** Up to what the machine in use drives. */
  feed: {
    min: 50,
    get max() {
      return maxXyRate();
    },
  },
  volts: { min: 60, max: 200 },
  kerf: { min: 0.3, max: 6 },
  pierceDelay: { min: 0, max: 5 },
  pierceHeight: { min: 0.5, max: 10 },
  cutHeight: { min: 0.3, max: 9.9 },
};

/** Pierce height may equal the cut height (FineCut on mild steel: 3,5 / 3,5 mm), never be below it. */
const HEIGHT_GAP = 0;

/** The key saved data without one means: what was fitted before there was a choice. */
const FIRST_KEY = 'Standard';

/**
 * What can be fitted to the torch, from the machine profile, in the order of the switch: the two
 * cartridges of a Powermax SYNC, the nozzles of another plasma cutter.
 */
export const consumables = (): readonly Consumable[] => profiles.active.plasma.consumables;
/** The cut table keys of all of them (Hypertherm has two FineCut charts for one cartridge). */
export const cartridgeKeys = (): string[] => consumableKeys(consumables());
/** What is fitted unless something else is chosen. */
export const standardKey = (): string => consumables()[0]!.key;
/** What a table key needs fitted: both FineCut charts use the FineCut cartridge. */
export const kindOf = (k: string): string => consumables().find((c) => c.key === k || c.slow === k)?.key ?? standardKey();
/** Its part number, '' without one. */
export const partNo = (k: string): string => consumables().find((c) => c.key === k)?.part ?? '';

export const cartridgeOf = (c: { cartridge?: string }): string => c.cartridge ?? FIRST_KEY;

/**
 * Key of a cut table entry. The standard cartridge keeps the old key, so stored values from before
 * the FineCut cartridge still belong to it.
 */
export function cutKey(c: { torch: string; cartridge?: string; material: string; thickness: number }): string {
  const base = `${c.torch}|${c.material}|${c.thickness}`;
  return cartridgeOf(c) === FIRST_KEY ? base : `${base}|${c.cartridge}`;
}

/**
 * The table entry with the operator's values and mark; the table entry itself if there are none.
 * Own values count as checked only when they were marked themselves, whatever the table says.
 */
export function applyOverride(base: CutParams, o: CutOverride | undefined): CutParams {
  if (!o) return base;
  const own = Object.keys(o.values).length > 0;
  const c = { ...base, ...o.values, checked: !!o.checkedAt || (!own && base.checked) };
  // Never pierce at or below the cut height: then the table's pair holds.
  return c.pierceHeight >= c.cutHeight ? c : { ...c, pierceHeight: base.pierceHeight, cutHeight: base.cutHeight };
}

/** Range of one field, given the other values (pierce height stays above cut height). */
export function fieldRange(field: CutField, cut: CutValues): { min: number; max: number } {
  const r = CUT_LIMITS[field];
  if (field === 'pierceHeight') return { min: Math.max(r.min, round(cut.cutHeight + HEIGHT_GAP)), max: r.max };
  if (field === 'cutHeight') return { min: r.min, max: Math.min(r.max, round(cut.pierceHeight - HEIGHT_GAP)) };
  return r;
}

const round = (v: number) => Math.round(v * 1000) / 1000;

/**
 * Sets one value. A value equal to the table's is dropped, and any change clears the "checked"
 * mark: the test cut was made with the old values.
 */
export function setValue(base: CutParams, o: CutOverride | undefined, field: CutField, v: number): CutOverride | undefined {
  const values: Partial<CutValues> = { ...o?.values, [field]: v };
  if (Math.abs(v - base[field]) < 1e-9) delete values[field];
  const changed = applyOverride(base, o)[field] !== v;
  const checkedAt = changed ? undefined : o?.checkedAt;
  return tidy({ values, ...(checkedAt ? { checkedAt } : {}) });
}

/** Marks the values in use as checked after a test cut on `date`. */
export function markChecked(o: CutOverride | undefined, date: Date): CutOverride {
  return { values: { ...o?.values }, checkedAt: date.toISOString() };
}

/** An override with nothing left in it is no override. */
function tidy(o: CutOverride): CutOverride | undefined {
  return Object.keys(o.values).length || o.checkedAt ? o : undefined;
}

/** "Geprüft am 12.12.2026" / "Checked on 2026-12-12", in the operator's local date. */
export function checkedText(iso: string): string {
  const d = new Date(iso);
  const t = m().cut;
  return Number.isNaN(d.getTime()) ? t.material.checked : t.material.checkedOn(t.day(d));
}

/** Stored overrides may come from an older version or be damaged: keeps only what is valid. */
export function readOverrides(raw: unknown): CutOverrides {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: CutOverrides = {};
  for (const [key, o] of Object.entries(raw as Record<string, unknown>)) {
    if (!o || typeof o !== 'object') continue;
    const { values, checkedAt } = o as { values?: unknown; checkedAt?: unknown };
    const kept: Partial<CutValues> = {};
    if (values && typeof values === 'object') {
      for (const f of CUT_FIELDS) {
        const v = (values as Record<string, unknown>)[f];
        // A feed above what the machine drives stays: the profile may change again, and the CAM
        // core caps it as it does with the table's.
        const max = f === 'feed' ? ROW_LIMITS.feed.max : CUT_LIMITS[f].max;
        if (typeof v === 'number' && Number.isFinite(v) && v >= CUT_LIMITS[f].min && v <= max) kept[f] = v;
      }
    }
    // Heights that crossed over are dropped together; the table's pair is safe.
    if (kept.pierceHeight !== undefined && kept.cutHeight !== undefined && kept.pierceHeight < kept.cutHeight) {
      delete kept.pierceHeight;
      delete kept.cutHeight;
    }
    const date = typeof checkedAt === 'string' && !Number.isNaN(Date.parse(checkedAt)) ? checkedAt : undefined;
    const t = tidy({ values: kept, ...(date ? { checkedAt: date } : {}) });
    if (t) out[key] = t;
  }
  return out;
}
