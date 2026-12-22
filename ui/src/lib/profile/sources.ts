/**
 * The plasma sources Kerf brings along: one file each in sources/, with its cartridges or nozzles,
 * its marking values and its cut chart. The choice in the app comes from these files, so a further
 * source is a further file and nothing else. sources/README.md explains the fields.
 */
import type { CutParams } from '../cam/types';
import { OWN_TORCH, ProfileError, consumableKeys, obj, readConsumables, readMarking, readRow, sameRow, text, type Consumable, type Marking, type Obj } from './read';

export interface PlasmaSource {
  /** The file name; machine profiles name their source with it. */
  id: string;
  /** Who makes it and gives the cut values, e.g. "Hypertherm". */
  maker: string;
  /** The model as the choice shows it. */
  label: string;
  /** As the texts name it: "am Powermax einstellen". */
  name: string;
  /** Where the cut values come from, for the texts. */
  chart: string;
  consumable: 'cartridge' | 'nozzle';
  consumables: Consumable[];
  /**
   * The first cartridge cuts every thickness: only its thicknesses are offered while it is fitted.
   * Without, all thicknesses are offered and the cartridge follows.
   */
  keepCartridge: boolean;
  marking: Marking | null;
  rows: CutParams[];
}

/** The rows of a chart: what `columns` names, and what is the same for all of them beside it. */
function readTable(raw: unknown, keys: readonly string[], torches: readonly string[], at: string): CutParams[] {
  const { columns, rows, consumable, ...same } = obj(raw, at);
  if (!Array.isArray(columns) || !Array.isArray(rows) || !rows.length) throw new ProfileError(`${at}.rows`);
  const read = rows.map((r: unknown, i) => {
    const here = `${at}.rows[${i + 1}]`;
    if (!Array.isArray(r) || r.length !== columns.length) throw new ProfileError(here);
    const row: Obj = { ...same, cartridge: consumable, checked: true, ...Object.fromEntries(columns.map((c, k) => [c, r[k]])) };
    // Nothing is pierced at the edge: the torch fires at cut height and waits there.
    if (row.edgeStart === true) row.pierceHeight ??= row.cutHeight;
    return readRow(row, keys, here);
  });
  return torches.flatMap((torch) => read.map((r) => ({ ...r, torch })));
}

/** Reads the preset `id` out of `files`; anything wrong throws a ProfileError naming file and field. */
export function readSource(id: string, files: Readonly<Record<string, unknown>>, seen: readonly string[] = []): PlasmaSource {
  const at = `${id}.json`;
  if (!Object.hasOwn(files, id) || seen.includes(id)) throw new ProfileError(at);
  const o = obj(files[id], at);
  const from = o.extends === undefined ? null : readSource(text(o, 'extends', at), files, [...seen, id]);
  const word = (key: 'maker' | 'label' | 'name' | 'chart') => {
    const v = o[key] === undefined && from ? from[key] : text(o, key, at, 40);
    if (!v) throw new ProfileError(`${at}.${key}`);
    return v;
  };
  const consumable = o.consumable ?? from?.consumable;
  if (consumable !== 'cartridge' && consumable !== 'nozzle') throw new ProfileError(`${at}.consumable`);
  // Its own come first: the strongest cartridge is the one it is bought for.
  const consumables = readConsumables([...((o.consumables as unknown[] | undefined) ?? []), ...(from?.consumables ?? [])], `${at}.consumables`);
  const keys = consumableKeys(consumables);
  const torches = o.torches === undefined ? [...new Set(from?.rows.map((r) => r.torch) ?? [OWN_TORCH])] : o.torches;
  if (!Array.isArray(torches) || !torches.every((t) => t === 'Maschinenbrenner' || t === 'Handbrenner')) throw new ProfileError(`${at}.torches`);
  const tables = o.tables ?? [];
  if (!Array.isArray(tables)) throw new ProfileError(`${at}.tables`);
  const rows = [...tables.flatMap((t, i) => readTable(t, keys, torches, `${at}.tables[${i + 1}]`)), ...(from?.rows ?? [])];
  const twice = rows.find((r, i) => rows.findIndex((x) => x.torch === r.torch && sameRow(x, r)) !== i);
  if (twice || !rows.length) throw new ProfileError(`${at}.tables: ${twice ? `${twice.cartridge}, ${twice.material} ${twice.thickness} mm` : ''}`);
  return {
    id,
    maker: word('maker'),
    label: word('label'),
    name: word('name'),
    chart: word('chart'),
    consumable,
    consumables,
    keepCartridge: o.keepCartridge === undefined ? (from?.keepCartridge ?? false) : o.keepCartridge === true,
    marking: o.marking === undefined && from ? from.marking : readMarking(o.marking, consumables, `${at}.marking`),
    rows,
  };
}

const FILES = Object.fromEntries(
  Object.entries(import.meta.glob<unknown>('./sources/*.json', { eager: true, import: 'default' })).map(([path, raw]) => [path.replace(/^.*\/|\.json$/g, ''), raw]),
);

/** All of them by maker and model, the smaller model first. */
export const SOURCES: readonly PlasmaSource[] = Object.keys(FILES)
  .map((id) => readSource(id, FILES))
  .sort((a, b) => a.maker.localeCompare(b.maker) || a.label.localeCompare(b.label, 'en', { numeric: true }));

export const sourceOf = (id: string | null): PlasmaSource | null => SOURCES.find((s) => s.id === id) ?? null;
/** "Hypertherm Powermax45 SYNC" */
export const sourceTitle = (s: PlasmaSource): string => `${s.maker} ${s.label}`;
