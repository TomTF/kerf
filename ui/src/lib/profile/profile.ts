/**
 * The machine profile: everything Kerf has to know about one machine and its plasma source. CAM,
 * UI and simulator read the same one. A template (templates/*.json) is where a profile starts from.
 *
 * What is measured at the machine (the laser offset, the last address, the operator's own cut
 * values) is not in here: it stays on the device, kept per profile (see `profiles.key`).
 * README.md in this folder explains the fields.
 */
import type { CutParams } from '../cam/types';
import { LIMITS, ProfileError, bool, cleanText, consumableKeys, number, obj, readConsumables, readMarking, readRow, sameRow, text, type Consumable, type Marking, type Obj } from './read';
import { sourceOf } from './sources';
import corgi from './templates/corgi-powermax45.json';
import own from './templates/own.json';

export * from './read';

export type Range = readonly [number, number];
export type AxisName = 'x' | 'y' | 'z';
export type PerAxis<T> = Record<AxisName, T>;

export interface MachineProfile {
  format: 1;
  id: string;
  /** '' for the own-machine template: the UI names it. */
  name: string;
  controller: {
    type: 'fluidnc';
    /** The address suggested until another was used; '' = none known. */
    url: string;
  };
  machine: {
    /** Travel in machine coordinates (mm). */
    travel: PerAxis<Range>;
    /** max_rate_mm_per_min of the controller. */
    maxRate: PerAxis<number>;
    /** acceleration_mm_per_sec2. */
    accel: PerAxis<number>;
    /** steps_per_mm. */
    stepsPerMm: PerAxis<number>;
    /** junction_deviation_mm. */
    junctionDeviation: number;
    /** Jog rates (mm/min): one step, and while a key is held. */
    jog: Record<'xy' | 'z', { step: number; hold: number }>;
  };
  equipment: {
    /** A torch height controller Kerf can talk to. */
    thc: boolean;
    thcUrl: string;
    /** Digital output that enables the THC (M62/M63 P…). */
    thcOutput: number;
    /** A laser crosshair on the torch. */
    laser: boolean;
    /** The plasma source reports the arc: M3 waits for it. Without, the pierce delay covers the ignition. */
    arcOk: boolean;
    /** Ohmic sensing: the shield of the torch is a second probe contact, on `toolsetter_pin`. */
    ohmic: boolean;
    /** Way of the probe switch from the touch until it triggers (mm). */
    probeOffset: number;
    probeFeed: number;
    /** Radius of the torch with its holder (mm). */
    torchRadius: number;
    /** Distance of the table slats (mm). */
    slatSpacing: number;
  };
  /** With a `source`, only that and `rows` count: the rest is as its preset says. */
  plasma: {
    /** A plasma source Kerf has a preset for (sources.ts); null: another one, described here. */
    source: string | null;
    /** As the texts name it: "am Powermax einstellen"; '' = "Plasmaschneider". */
    name: string;
    /** Rows of the operator's own, beside the chart of the preset. */
    rows: CutParams[];
    /** What the consumables are called. */
    consumable: 'cartridge' | 'nozzle';
    /** The first one is fitted by default. With only one, nothing asks for it. */
    consumables: Consumable[];
    /** null: the source cannot mark. */
    marking: Marking | null;
  };
}

/** The keys of `equipment` that are CAM options too (`CamOptions`). */
export const CAM_KEYS = ['probeOffset', 'probeFeed', 'torchRadius', 'slatSpacing'] as const;
export type CamKey = (typeof CAM_KEYS)[number];

/** What a nozzle is taken for until its current is entered. */
export const NOZZLE_AMPS = 45;

/** The machine Kerf was built for; also what holds while nothing was chosen. */
export const HOME_ID = 'corgi-powermax45';
export const OWN_ID = 'own';

/** The templates, the built-in machine first. */
export const TEMPLATES: readonly MachineProfile[] = [corgi, own].map(readProfile);
export const templateOf = (id: string): MachineProfile | undefined => TEMPLATES.find((t) => t.id === id);

/** An address of a WebSocket, or '' for none. */
function address(o: Obj, key: string, at: string): string {
  const v = text(o, key, at, 200);
  if (v && !/^wss?:\/\/[^/\s]+/i.test(v)) throw new ProfileError(`${at}.${key}`);
  return v;
}

function range(o: Obj, key: AxisName, at: string): Range {
  const v = o[key];
  const ok = Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= LIMITS.travel.max);
  if (!ok || v[1] - v[0] < 10) throw new ProfileError(`${at}.${key}`);
  return [v[0] as number, v[1] as number];
}

function perAxis(o: Obj, key: 'maxRate' | 'accel' | 'stepsPerMm'): PerAxis<number> {
  const at = `machine.${key}`;
  const a = obj(o[key], at);
  return { x: number(a, 'x', at, LIMITS[key]), y: number(a, 'y', at, LIMITS[key]), z: number(a, 'z', at, LIMITS[key]) };
}

/** Reads a stored or imported profile; anything missing or out of range throws a ProfileError. */
export function readProfile(raw: unknown): MachineProfile {
  const p = obj(raw, '');
  if (p.format !== 1) throw new ProfileError('');
  const id = text(p, 'id', '', 60);
  if (!/^[\w-]+$/.test(id)) throw new ProfileError('id');

  const c = obj(p.controller, 'controller');
  if (c.type !== 'fluidnc') throw new ProfileError('controller.type');
  const mc = obj(p.machine, 'machine');
  const tr = obj(mc.travel, 'machine.travel');
  const jog = obj(mc.jog, 'machine.jog');
  const jogOf = (k: 'xy' | 'z') => {
    const at = `machine.jog.${k}`;
    const j = obj(jog[k], at);
    return { step: number(j, 'step', at, LIMITS.jog), hold: number(j, 'hold', at, LIMITS.jog) };
  };
  const e = obj(p.equipment, 'equipment');
  const eq = (key: 'thcOutput' | CamKey) => number(e, key, 'equipment', LIMITS[key]);
  const thcOutput = eq('thcOutput');
  if (!Number.isInteger(thcOutput)) throw new ProfileError('equipment.thcOutput');

  const s = obj(p.plasma, 'plasma');
  const source = s.source ?? null;
  const preset = typeof source === 'string' ? sourceOf(source) : null;
  // Also a preset this version of Kerf does not have.
  if (source !== null && !preset) throw new ProfileError('plasma.source');
  const consumable = preset?.consumable ?? s.consumable;
  if (consumable !== 'cartridge' && consumable !== 'nozzle') throw new ProfileError('plasma.consumable');
  const consumables = preset?.consumables ?? readConsumables(s.consumables).map((c) => ({ ...c, amps: c.amps ?? NOZZLE_AMPS }));
  const keys = consumableKeys(consumables);
  if (!Array.isArray(s.rows) || s.rows.length > 1000) throw new ProfileError('plasma.rows');
  const rows = s.rows.map((r, i) => readRow(r, keys, `plasma.rows[${i + 1}]`));
  rows.forEach((r, i) => {
    if (rows.findIndex((o) => sameRow(o, r)) !== i) throw new ProfileError(`plasma.rows[${i + 1}]`);
  });

  return {
    format: 1,
    id,
    name: text(p, 'name', ''),
    controller: { type: 'fluidnc', url: address(c, 'url', 'controller') },
    machine: {
      travel: { x: range(tr, 'x', 'machine.travel'), y: range(tr, 'y', 'machine.travel'), z: range(tr, 'z', 'machine.travel') },
      maxRate: perAxis(mc, 'maxRate'),
      accel: perAxis(mc, 'accel'),
      stepsPerMm: perAxis(mc, 'stepsPerMm'),
      junctionDeviation: number(mc, 'junctionDeviation', 'machine', LIMITS.junctionDeviation),
      jog: { xy: jogOf('xy'), z: jogOf('z') },
    },
    equipment: {
      thc: bool(e, 'thc', 'equipment'),
      thcUrl: address(e, 'thcUrl', 'equipment'),
      thcOutput,
      laser: bool(e, 'laser', 'equipment'),
      arcOk: bool(e, 'arcOk', 'equipment'),
      // Profiles from before there was ohmic sensing do not have it.
      ohmic: e.ohmic === undefined ? false : bool(e, 'ohmic', 'equipment'),
      probeOffset: eq('probeOffset'),
      probeFeed: eq('probeFeed'),
      torchRadius: eq('torchRadius'),
      slatSpacing: eq('slatSpacing'),
    },
    plasma: { source: preset?.id ?? null, name: preset?.name ?? text(s, 'name', 'plasma', 40), rows, consumable, consumables, marking: preset ? preset.marking : readMarking(s.marking, consumables) },
  };
}

/** A free id for a profile called `name`. */
export function freeId(name: string, taken: readonly string[]): string {
  const base =
    cleanText(name)
      .toLowerCase()
      .replace(/ä/g, 'ae')
      .replace(/ö/g, 'oe')
      .replace(/ü/g, 'ue')
      .replace(/ß/g, 'ss')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'machine';
  if (!taken.includes(base)) return base;
  for (let i = 2; ; i++) if (!taken.includes(`${base}-${i}`)) return `${base}-${i}`;
}
