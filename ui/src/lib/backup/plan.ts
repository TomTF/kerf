/**
 * What of a backup is not here (Design-Konzept 21b, point 7). Nothing here is ever replaced or
 * deleted: what is missing comes back, what is different comes beside it under a name with its day.
 */
import { hashText, stableText } from '../cam/fingerprint';
import { readItems, type LibraryItem } from '../cam/library.svelte';
import { readJob, type PastJob } from '../history/entry';
import { shapeDiff } from '../history/list';
import { dateText } from '../i18n/day';
import { PER_MACHINE } from '../profile/profile.svelte';
import { HOME_ID, readProfile, templateOf, type MachineProfile } from '../profile/profile';
import type { Body, Head } from './file';

export interface PartOffer {
  /** `gone`: deleted here, so it is only offered. */
  why: 'missing' | 'other' | 'gone';
  /** As it would come: a different one has the day in its name. */
  item: Omit<LibraryItem, 'id'>;
  /** The one here it differs from, and how. */
  here: LibraryItem | null;
  how: string | null;
}

export interface MachineOffer {
  profile: MachineProfile;
  /** One with the same id is here, and so many of its cut values are different. */
  known: boolean;
  cuts: number;
  /** What is kept for each machine, by the key without the machine: `kerf.cuts`, `kerf.cuts@fineCut` … */
  own: Record<string, string>;
}

export interface Offer {
  head: Head;
  parts: PartOffer[];
  jobs: PastJob[];
  goneJobs: PastJob[];
  machines: MachineOffer[];
  texts: Record<string, string>;
  bending: string | null;
}

/** What is here, to compare with. */
export interface Here {
  items: readonly LibraryItem[];
  gone: readonly string[];
  jobs: readonly PastJob[];
  goneJobs: readonly string[];
  profiles: readonly MachineProfile[];
  keys: readonly string[];
  data: (key: string) => string | null;
}

/** `Fußplatte (14. Dez.)`, the name cut so it still fits. */
export function dated(name: string, at: number, max = 40): string {
  const day = Number.isFinite(at) ? ` (${dateText(at, 'brief')})` : ' (2)';
  return name.slice(0, max - day.length).trimEnd() + day;
}

function partOffers(body: Body, here: Here): PartOffer[] {
  const out: PartOffer[] = [];
  const uids = new Set(here.items.map((i) => i.uid));
  for (const { id: _, ...i } of readItems(body.data['kerf.library'])) {
    const same = here.items.find((h) => h.uid === i.uid) ?? here.items.find((h) => h.name === i.name);
    if (!same) {
      out.push({ why: here.gone.includes(i.uid) ? 'gone' : 'missing', item: i, here: null, how: null });
      continue;
    }
    const how = shapeDiff(same.template, i.template);
    if (!how) continue;
    // The same state of the same part is always the same one, so it does not come twice.
    const uid = `${i.uid}-${hashText(stableText(i.template))}`;
    if (uids.has(uid)) continue;
    out.push({ why: 'other', item: { ...i, uid, name: dated(i.name, Date.parse(i.saved)) }, here: same, how });
  }
  return out;
}


/** What `data` holds for the machine `id`. */
function ownOf(keys: readonly string[], get: (key: string) => string | null, id: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const base of PER_MACHINE) {
    const start = id === HOME_ID ? base : `${base}.${id}`;
    for (const k of keys) {
      if (k !== start && !k.startsWith(`${start}@`)) continue;
      const v = get(k);
      if (v !== null) out[base + k.slice(start.length)] = v;
    }
  }
  return out;
}

const cutRows = (own: Record<string, string>) => {
  const out = new Map<string, string>();
  for (const [k, v] of Object.entries(own)) {
    if (k !== 'kerf.cuts' && !k.startsWith('kerf.cuts@')) continue;
    try {
      for (const [row, value] of Object.entries(JSON.parse(v) as object)) out.set(`${k}|${row}`, stableText(value));
    } catch {
      // Damaged: nothing to compare.
    }
  }
  return out;
};

/** How many cut values are not the same in the two. */
function cutDiff(a: Record<string, string>, b: Record<string, string>): number {
  const [x, y] = [cutRows(a), cutRows(b)];
  return [...new Set([...x.keys(), ...y.keys()])].filter((k) => x.get(k) !== y.get(k)).length;
}

function machineOffers(body: Body, here: Here): MachineOffer[] {
  let raw: { active?: unknown; chosen?: unknown; profiles?: unknown };
  try {
    raw = JSON.parse(body.data['kerf.profile'] ?? 'null') ?? {};
  } catch {
    return [];
  }
  const list: MachineProfile[] = [];
  for (const p of Array.isArray(raw.profiles) ? raw.profiles : []) {
    try {
      list.push(readProfile(p));
    } catch {
      // Damaged: nothing to bring back.
    }
  }
  const get = (k: string) => body.data[k] ?? null;
  const keys = Object.keys(body.data);
  // The one that comes with Kerf is only listed there when it was changed.
  if (!list.some((p) => p.id === HOME_ID) && (raw.active === HOME_ID || cutRows(ownOf(keys, get, HOME_ID)).size)) list.unshift(templateOf(HOME_ID)!);
  const out: MachineOffer[] = [];
  for (const profile of list) {
    const own = ownOf(keys, get, profile.id);
    const twin = here.profiles.find((p) => p.id === profile.id);
    const cuts = twin ? cutDiff(own, ownOf(here.keys, here.data, profile.id)) : 0;
    if (twin && !cuts && stableText(twin) === stableText(profile)) continue;
    // Brought back before: the same values under another name.
    const again = here.profiles.some((p) => p !== twin && stableText({ ...p, id: '', name: '' }) === stableText({ ...profile, id: '', name: '' }) && !cutDiff(own, ownOf(here.keys, here.data, p.id)));
    if (!again) out.push({ profile, known: !!twin, cuts, own });
  }
  return out;
}

export function offerOf(head: Head, body: Body, here: Here): Offer {
  const ids = new Set(here.jobs.map((j) => j.id));
  const jobs = Object.values(body.history).flatMap((t) => {
    const j = readJob(t);
    return j && !j.sim && !ids.has(j.id) ? [{ ...j, end: j.end === 'running' ? ('unseen' as const) : j.end }] : [];
  });
  return {
    head,
    parts: partOffers(body, here),
    jobs: jobs.filter((j) => !here.goneJobs.includes(j.id)),
    goneJobs: jobs.filter((j) => here.goneJobs.includes(j.id)),
    machines: machineOffers(body, here),
    texts: body.programs,
    bending: body.data['kerf.bending'] ?? null,
  };
}

export const nothing = (o: Offer) => !o.parts.length && !o.jobs.length && !o.goneJobs.length && !o.machines.length;
