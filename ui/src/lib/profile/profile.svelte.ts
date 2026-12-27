/**
 * The machine profile in use, and the ones kept on this device. Everything that depends on the
 * machine reads `profiles.active` (mostly through machine-limits.ts), so a change follows at once.
 *
 * Data from before there were profiles belongs to the machine Kerf was built for: whoever has it
 * keeps that machine without being asked, with the values they had set.
 */
import { SOURCES } from './sources';
import { CAM_KEYS, HOME_ID, LIMITS, OWN_ID, TEMPLATES, freeId, readProfile, templateOf, type CamKey, type MachineProfile } from './profile';
import { kept } from '../store/kept';

const KEY = 'kerf.profile';
/** Written by Kerf before it had profiles; one of them means it was used already. */
const LEGACY = [
  'kerf.plate',
  'kerf.cuts',
  'kerf.controllerUrl',
  'kerf.lastTarget',
  'kerf.thcUrl',
  'kerf.laser',
  'kerf.form',
  'kerf.library',
  'kerf.sketch',
  'kerf.interrupted',
];

/** Kept per machine (`profiles.key`). */
export const PER_MACHINE = ['kerf.cuts', 'kerf.controllerUrl', 'kerf.thcUrl', 'kerf.laser', 'kerf.laser.meta'];

interface Saved {
  active: string;
  /** The operator picked a machine (or had one before there were profiles). */
  chosen: boolean;
  /** Profiles that differ from their template, and the operator's own. */
  profiles: MachineProfile[];
}

/** A profile while it is changed. */
type Writable<T> = T extends readonly [number, number] ? [number, number] : T extends object ? { -readonly [K in keyof T]: Writable<T[K]> } : T;
export type ProfileDraft = Writable<MachineProfile>;

function stored(key: string): string | null {
  try {
    return typeof localStorage === 'undefined' ? null : kept.getItem(key);
  } catch {
    return null;
  }
}

function parsed(key: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(stored(key) ?? 'null') as unknown;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** The CAM values of the machine the operator had set in Schneiden, before they were part of a profile. */
function legacyHome(): MachineProfile | null {
  const o = parsed('kerf.plate')?.options as Record<string, unknown> | undefined;
  const home = templateOf(HOME_ID)!;
  const set: Partial<Record<CamKey, number>> = {};
  for (const k of CAM_KEYS) {
    const v = o?.[k];
    if (typeof v === 'number' && v >= LIMITS[k].min && v <= LIMITS[k].max && v !== home.equipment[k]) set[k] = v;
  }
  return Object.keys(set).length ? { ...home, equipment: { ...home.equipment, ...set } } : null;
}

class Profiles {
  #kept = $state.raw<readonly MachineProfile[]>([]);
  #id = $state(HOME_ID);
  /** False on a fresh install until a machine was picked: the start asks for it. */
  chosen = $state(true);
  /** A stored profile could not be read: the machine has to be picked again. */
  damaged = $state(false);

  /** The machine Kerf was built for, as set here, then the operator's own. */
  list = $derived.by((): readonly MachineProfile[] => {
    const home = this.#kept.find((p) => p.id === HOME_ID) ?? templateOf(HOME_ID)!;
    return [home, ...this.#kept.filter((p) => p.id !== HOME_ID)];
  });
  active = $derived(this.list.find((p) => p.id === this.#id) ?? this.list[0]!);
  /** The active one is built in and was changed: it can go back to its template. */
  changed = $derived(templateOf(this.active.id) !== undefined && this.active !== templateOf(this.active.id));

  constructor() {
    const raw = parsed(KEY);
    if (!raw) {
      this.chosen = LEGACY.some((k) => stored(k));
      const home = this.chosen ? legacyHome() : null;
      if (home) this.#kept = [home];
      // Kept at once: the next start must not take what Kerf writes from here on for old data.
      this.#save();
      return;
    }
    const list = Array.isArray(raw.profiles) ? raw.profiles : [];
    const kept: MachineProfile[] = [];
    for (const p of list) {
      try {
        const read = readProfile(p);
        if (!kept.some((k) => k.id === read.id)) kept.push(read);
      } catch {
        // Damaged: left out. The machine in use is asked for again below.
        if ((p as { id?: unknown } | null)?.id === raw.active) this.damaged = true;
      }
    }
    this.#kept = kept;
    const id = typeof raw.active === 'string' ? raw.active : HOME_ID;
    const known = id === HOME_ID || kept.some((p) => p.id === id);
    // Never on with the travel of another machine without a word.
    if (!known) this.damaged = true;
    this.#id = known ? id : HOME_ID;
    this.chosen = raw.chosen !== false && !this.damaged;
  }

  /** The storage key of something kept per machine; the first machine has the one from before. */
  key(base: string): string {
    return this.active.id === HOME_ID ? base : `${base}.${this.active.id}`;
  }

  /**
   * Where the operator's changes to the cut values are kept: they belong to one chart, so another
   * plasma source has its own. The one of the first machine keeps the key from before.
   */
  get cutsKey(): string {
    const { source } = this.active.plasma;
    const first = templateOf(HOME_ID)!.plasma.source;
    return this.key('kerf.cuts') + (source === first ? '' : `@${source ?? OWN_ID}`);
  }

  /** The machine `id` from here on. Use `switchTo` (switch.ts), which takes everything else along. */
  select(id: string) {
    if (!this.list.some((p) => p.id === id)) return;
    this.#id = id;
    this.chosen = true;
    this.damaged = false;
    this.#save();
  }

  /** Adds a profile (imported, or from a template) under a free id; returns it. */
  add(p: MachineProfile): MachineProfile {
    const added = { ...p, id: freeId(p.name, [...TEMPLATES.map((t) => t.id), ...this.list.map((k) => k.id)]) };
    this.#kept = [...this.#kept, added];
    this.#save();
    return added;
  }

  /** A new profile to fill in, from the template for one's own machine. */
  create(name: string): MachineProfile {
    return this.add({ ...templateOf(OWN_ID)!, name });
  }

  /**
   * Changes the active profile. A change that does not give a valid profile is not made: the
   * ProfileError goes to the caller.
   */
  update(change: (p: ProfileDraft) => void) {
    const draft = structuredClone(this.active) as ProfileDraft;
    change(draft);
    const next = readProfile(draft);
    const template = templateOf(next.id);
    // As the template says again: nothing to keep.
    const same = template && JSON.stringify(readProfile(template)) === JSON.stringify(next);
    const others = this.#kept.filter((p) => p.id !== next.id);
    const at = this.#kept.findIndex((p) => p.id === next.id);
    this.#kept = same ? others : at < 0 ? [...others, next] : this.#kept.map((p) => (p.id === next.id ? next : p));
    this.#save();
  }

  /** The built-in machine as its template says again. */
  reset() {
    if (!templateOf(this.active.id)) return;
    this.#kept = this.#kept.filter((p) => p.id !== this.active.id);
    this.#save();
  }

  /** Takes an own profile off this device; not the active one and not the built-in one. */
  remove(id: string) {
    if (id === this.active.id || templateOf(id)) return;
    this.#kept = this.#kept.filter((p) => p.id !== id);
    this.#save();
    // What was kept for it goes too: a new machine with the same name must not find it.
    for (const base of PER_MACHINE) {
      try {
        if (typeof localStorage === 'undefined') continue;
        kept.removeItem(`${base}.${id}`);
        for (const s of [OWN_ID, ...SOURCES.map((x) => x.id)]) kept.removeItem(`${base}.${id}@${s}`);
      } catch {
        // No storage: nothing was kept.
      }
    }
  }

  #save() {
    const s: Saved = { active: this.#id, chosen: this.chosen, profiles: [...this.#kept] };
    try {
      if (typeof localStorage !== 'undefined') kept.setItem(KEY, JSON.stringify(s));
    } catch {
      // Private mode: the profile holds until the app closes.
    }
  }
}

export const profiles = new Profiles();
