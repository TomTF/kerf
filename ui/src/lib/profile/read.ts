/**
 * What a machine profile and a plasma source preset are made of, and how it is read: both come from
 * files, so every value is checked and an error names its field.
 */
import type { CutParams } from '../cam/types';
import { LANGS, type OwnText } from '../i18n/languages';

/** A consumable of the plasma source that comes with its own cut values. */
export interface Consumable {
  /** Names it in the cut table (`CutParams.cartridge`), in stored cut values and in the G-code head. */
  key: string;
  /** Part number, if the operator wants to see one. */
  part?: string;
  /** Current it is made for; without a chart the cut values are estimated from it (estimate.ts). */
  amps?: number;
  /** Key of a second, slower chart for the same consumable (Hypertherm "Low Speed"). */
  slow?: string;
  /** What it is for, shown under the choice. */
  hint?: Texts;
  /** Shown instead while it has no cut values for the material or thickness chosen. */
  limit?: Texts;
}

/** A text of a data file: German and English, any other language of the UI where it has it. */
export type Texts = OwnText;

/** Marking with the arc: what is fitted, the current and the height, and how long a dot takes. */
export interface Marking {
  consumable: string;
  amps: number;
  height: number;
  dwell: number;
}

/** Range of each number a profile holds, by its path; the editor uses the same. */
export const LIMITS = {
  travel: { min: -10000, max: 10000 },
  maxRate: { min: 100, max: 100000 },
  accel: { min: 1, max: 20000 },
  stepsPerMm: { min: 0.1, max: 100000 },
  junctionDeviation: { min: 0.001, max: 1 },
  jog: { min: 1, max: 100000 },
  thcOutput: { min: 0, max: 7 },
  probeOffset: { min: 0, max: 10 },
  probeFeed: { min: 10, max: 5000 },
  torchRadius: { min: 5, max: 100 },
  slatSpacing: { min: 0, max: 500 },
  amps: { min: 1, max: 400 },
  height: { min: 0.5, max: 10 },
  /** Current of a nozzle: what the estimate holds for. */
  nozzle: { min: 20, max: 200 },
  dwell: { min: 0, max: 5 },
  thickness: { min: 0.3, max: 80 },
} as const;

/** What a row of the cut table may hold. The feed is capped by the machine only when it is used. */
export const ROW_LIMITS = {
  thickness: LIMITS.thickness,
  current: LIMITS.amps,
  feed: { min: 50, max: LIMITS.maxRate.max },
  pierceHeight: { min: 0.5, max: 10 },
  pierceDelay: { min: 0, max: 5 },
  cutHeight: { min: 0.3, max: 9.9 },
  kerf: { min: 0.3, max: 6 },
  volts: { min: 60, max: 200 },
} as const;

/** The materials Kerf knows (data keys, shown with `dataName`). */
export const MATERIALS = ['Baustahl', 'Edelstahl', 'Aluminium'] as const;
/** Own rows are for the torch on the machine. */
export const OWN_TORCH = 'Maschinenbrenner';

/** A profile file that cannot be used: which field is wrong ('' when it is no profile at all). */
export class ProfileError extends Error {
  constructor(readonly field: string) {
    super(`profile: ${field || 'format'}`);
  }
}

export type Obj = Record<string, unknown>;

export function obj(v: unknown, at: string): Obj {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new ProfileError(at);
  return v as Obj;
}

export function number(o: Obj, key: string, at: string, r: { min: number; max: number }): number {
  const v = o[key];
  if (typeof v !== 'number' || !Number.isFinite(v) || v < r.min || v > r.max) throw new ProfileError(`${at}.${key}`);
  return v;
}

export function bool(o: Obj, key: string, at: string): boolean {
  if (typeof o[key] !== 'boolean') throw new ProfileError(`${at}.${key}`);
  return o[key];
}

/** One line of text without control characters, at most `max` long. */
export function cleanText(v: string, max = 80): string {
  // eslint-disable-next-line no-control-regex
  return v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max);
}

export function text(o: Obj, key: string, at: string, max = 80): string {
  const v = o[key] ?? '';
  if (typeof v !== 'string') throw new ProfileError(`${at}.${key}`);
  return cleanText(v, max);
}

/**
 * The key of a consumable: it stands in the G-code head between commas and in brackets, so it
 * keeps clear of both (a decimal comma without a space after it is fine).
 */
export function cleanKey(v: string): string {
  return cleanText(v.replace(/[()|;]/g, ' ').replace(/,\s+/g, ' ').replace(/\s+/g, ' '), 40);
}

function readTexts(o: Obj, key: 'hint' | 'limit', at: string): Partial<Record<typeof key, Texts>> {
  if (o[key] === undefined) return {};
  const t = obj(o[key], `${at}.${key}`);
  const more = LANGS.filter((l) => t[l] !== undefined).map((l) => [l, text(t, l, `${at}.${key}`, 200)]);
  return { [key]: { ...Object.fromEntries(more), de: text(t, 'de', `${at}.${key}`, 200), en: text(t, 'en', `${at}.${key}`, 200) } };
}

export function readConsumables(v: unknown, at = 'plasma.consumables'): Consumable[] {
  if (!Array.isArray(v) || !v.length || v.length > 12) throw new ProfileError(at);
  const seen = new Set<string>();
  return v.map((raw, i) => {
    const o = obj(raw, `${at}[${i + 1}]`);
    const key = cleanKey(text(o, 'key', `${at}[${i + 1}]`));
    const slow = cleanKey(text(o, 'slow', `${at}[${i + 1}]`));
    const part = text(o, 'part', `${at}[${i + 1}]`, 40);
    for (const k of [key, ...(slow ? [slow] : [])]) {
      if (!k || seen.has(k)) throw new ProfileError(`${at}[${i + 1}].key`);
      seen.add(k);
    }
    const amps = o.amps === undefined ? {} : { amps: number(o, 'amps', `${at}[${i + 1}]`, LIMITS.nozzle) };
    return { key, ...(part ? { part } : {}), ...amps, ...(slow ? { slow } : {}), ...readTexts(o, 'hint', `${at}[${i + 1}]`), ...readTexts(o, 'limit', `${at}[${i + 1}]`) };
  });
}

/** A row of the cut table; throws a ProfileError naming the field that does not fit. */
export function readRow(raw: unknown, keys: readonly string[], at = 'plasma.rows'): CutParams {
  const o = obj(raw, at);
  const n = (key: keyof typeof ROW_LIMITS) => number(o, key, at, ROW_LIMITS[key]);
  const material = text(o, 'material', at, 40);
  if (!material) throw new ProfileError(`${at}.material`);
  const cartridge = o.cartridge === undefined ? keys[0]! : text(o, 'cartridge', at, 40);
  if (!keys.includes(cartridge)) throw new ProfileError(`${at}.cartridge`);
  const row: CutParams = {
    torch: OWN_TORCH,
    cartridge,
    material,
    thickness: n('thickness'),
    current: n('current'),
    feed: n('feed'),
    pierceHeight: n('pierceHeight'),
    pierceDelay: n('pierceDelay'),
    cutHeight: n('cutHeight'),
    kerf: n('kerf'),
    volts: n('volts'),
    checked: o.checked === true,
    ...(o.edgeStart === true ? { edgeStart: true } : {}),
  };
  // Never pierce below the cut height.
  if (row.pierceHeight < row.cutHeight) throw new ProfileError(`${at}.pierceHeight`);
  return row;
}

export const consumableKeys = (list: readonly Consumable[]): string[] => list.flatMap((c) => (c.slow ? [c.key, c.slow] : [c.key]));
export const sameRow = (a: CutParams, b: CutParams) => a.cartridge === b.cartridge && a.material === b.material && a.thickness === b.thickness;


/** How the source marks, for one of its `consumables`; null when it cannot. */
export function readMarking(raw: unknown, consumables: readonly Consumable[], at = 'plasma.marking'): Marking | null {
  if (raw === null || raw === undefined) return null;
  const o = obj(raw, at);
  const consumable = text(o, 'consumable', at, 40);
  if (!consumables.some((k) => k.key === consumable)) throw new ProfileError(`${at}.consumable`);
  return {
    consumable,
    amps: number(o, 'amps', at, LIMITS.amps),
    height: number(o, 'height', at, LIMITS.height),
    dwell: number(o, 'dwell', at, LIMITS.dwell),
  };
}
