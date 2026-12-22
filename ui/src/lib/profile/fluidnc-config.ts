/**
 * Reads the machine values out of a FluidNC `config.yaml`, so nobody has to type them again. Only
 * what the file says is taken; Kerf reads it and never writes one.
 *
 * FluidNC's YAML is a small subset (nested `key: value` by indentation, no lists), so this needs no
 * YAML library.
 */
import type { AxisName, PerAxis, Range } from './profile';
import type { ProfileDraft } from './profile.svelte';

type Tree = { [key: string]: Tree | string };

/** The nested keys of the file, in lower case (FluidNC does not tell them apart). */
export function readTree(text: string): Tree {
  const root: Tree = {};
  const stack: { indent: number; node: Tree }[] = [{ indent: -1, node: root }];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/(^|\s)#.*$/, '').trimEnd();
    const at = /^(\s*)([^:\s][^:]*):(?:\s+(.*))?$/.exec(line);
    if (!at) continue;
    const indent = at[1]!.replace(/\t/g, '  ').length;
    while (stack.length > 1 && stack.at(-1)!.indent >= indent) stack.pop();
    const key = at[2]!.trim().toLowerCase();
    const value = (at[3] ?? '').trim().replace(/^(['"])(.*)\1$/, '$2');
    const parent = stack.at(-1)!.node;
    if (at[3] === undefined || value === '') {
      const node: Tree = {};
      parent[key] = node;
      stack.push({ indent, node });
    } else parent[key] = value;
  }
  return root;
}

const sub = (t: Tree | undefined, key: string): Tree | undefined => {
  const v = t?.[key];
  return typeof v === 'object' ? v : undefined;
};
const text = (t: Tree | undefined, key: string): string | undefined => {
  const v = t?.[key];
  return typeof v === 'string' ? v : undefined;
};
const number = (t: Tree | undefined, key: string): number | undefined => {
  const v = Number(text(t, key));
  return text(t, key) !== undefined && Number.isFinite(v) ? v : undefined;
};

/** What the file says about the machine; a value it does not have is missing. */
export interface FluidncValues {
  name?: string;
  travel: Partial<PerAxis<Range>>;
  maxRate: Partial<PerAxis<number>>;
  accel: Partial<PerAxis<number>>;
  stepsPerMm: Partial<PerAxis<number>>;
  junctionDeviation?: number;
  /** Whether the plasma spindle waits for an arc OK input; missing without a plasma spindle. */
  arcOk?: boolean;
}

/** null: not a FluidNC configuration with axes. */
export function readFluidnc(file: string): FluidncValues | null {
  const tree = readTree(file);
  const axes = sub(tree, 'axes');
  if (!axes || !['x', 'y', 'z'].every((a) => sub(axes, a))) return null;
  const out: FluidncValues = { travel: {}, maxRate: {}, accel: {}, stepsPerMm: {} };
  const name = text(tree, 'name');
  if (name) out.name = name;
  for (const a of ['x', 'y', 'z'] as AxisName[]) {
    const axis = sub(axes, a);
    const rate = number(axis, 'max_rate_mm_per_min');
    const accel = number(axis, 'acceleration_mm_per_sec2');
    const steps = number(axis, 'steps_per_mm');
    const travel = number(axis, 'max_travel_mm');
    if (rate !== undefined) out.maxRate[a] = rate;
    if (accel !== undefined) out.accel[a] = accel;
    if (steps !== undefined) out.stepsPerMm[a] = steps;
    if (travel !== undefined) {
      // The travel starts at the homing position and goes away from the switch. Without a homing
      // section FluidNC takes the switch at the positive end, position 0.
      const homing = sub(axis, 'homing');
      const pos = number(homing, 'mpos_mm') ?? 0;
      const positive = text(homing, 'positive_direction')?.toLowerCase() !== 'false';
      out.travel[a] = positive ? [pos - travel, pos] : [pos, pos + travel];
    }
  }
  const jd = number(tree, 'junction_deviation_mm');
  if (jd !== undefined) out.junctionDeviation = jd;
  const plasma = sub(tree, 'plasmaspindle');
  if (plasma) {
    const pin = text(plasma, 'arc_ok_pin');
    out.arcOk = pin !== undefined && pin.toUpperCase() !== 'NO_PIN';
  }
  return out;
}

/** Puts those values into a profile. */
export function takeFluidnc(p: ProfileDraft, v: FluidncValues) {
  for (const a of ['x', 'y', 'z'] as AxisName[]) {
    const t = v.travel[a];
    if (t) p.machine.travel[a] = [t[0], t[1]];
    p.machine.maxRate[a] = v.maxRate[a] ?? p.machine.maxRate[a];
    p.machine.accel[a] = v.accel[a] ?? p.machine.accel[a];
    p.machine.stepsPerMm[a] = v.stepsPerMm[a] ?? p.machine.stepsPerMm[a];
  }
  p.machine.junctionDeviation = v.junctionDeviation ?? p.machine.junctionDeviation;
  p.equipment.arcOk = v.arcOk ?? p.equipment.arcOk;
}
