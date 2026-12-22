/**
 * Changing the machine: another profile, or other values in the one in use. Everything that keeps
 * something per machine (connection, THC, laser offset, sheet) follows here, in one place.
 */
import { plate } from '../cam/plate.svelte';
import { m } from '../i18n/i18n.svelte';
import { job } from '../job/job.svelte';
import { tableSize } from '../machine-limits';
import { machine } from '../machine.svelte';
import { sheetForm } from '../sheet-form.svelte';
import { thc } from '../thc.svelte';
import { HOME_ID, NOZZLE_AMPS, consumableKeys, templateOf, type MachineProfile } from './profile';
import { profiles, type ProfileDraft } from './profile.svelte';
import { sourceOf } from './sources';

/** Why the machine cannot be changed now; null when it can. */
export function profileBlock(): string | null {
  const t = m().settings.profile.block;
  if (job.busy) return t.job;
  if (job.stopPoint) return t.interrupted;
  return machine.link !== 'disconnected' || machine.reconnect ? t.connected : null;
}

/** Runs `change`; what depends on the machine follows. `other`: it is another machine now. */
function follow(other: boolean, change: () => void) {
  const before = tableSize();
  change();
  if (other) {
    machine.useMachine();
    sheetForm.useMachine();
  }
  thc.useMachine();
  plate.useMachine(before);
}

/** Works with the machine `id` from here on; false when that is not possible now. */
export function switchTo(id: string): boolean {
  if (profileBlock()) return false;
  if (id === profiles.active.id) {
    // The same one: only that it was chosen (first start).
    profiles.select(id);
    return true;
  }
  follow(true, () => profiles.select(id));
  return true;
}

/** Changes the machine in use; false when that is not possible now. Throws a ProfileError for bad values. */
export function editProfile(change: (p: ProfileDraft) => void): boolean {
  if (profileBlock()) return false;
  follow(false, () => profiles.update(change));
  return true;
}

/** The built-in machine as its template says again. */
export function resetProfile(): boolean {
  if (profileBlock()) return false;
  follow(false, () => profiles.reset());
  return true;
}

/** Deletes the own machine in use; the built-in one takes its place. */
export function deleteActive(): boolean {
  const { id } = profiles.active;
  if (templateOf(id) || !switchTo(HOME_ID)) return false;
  profiles.remove(id);
  return true;
}

/** The machine in use as a file: with the addresses used here, so another device finds it too. */
export function exportText(): string {
  const p = profiles.active;
  const out: MachineProfile = {
    ...p,
    controller: { ...p.controller, url: machine.savedUrl || p.controller.url },
    equipment: { ...p.equipment, thcUrl: p.equipment.thc ? thc.url : p.equipment.thcUrl },
  };
  return `${JSON.stringify(out, null, 2)}\n`;
}

/** Cut values, own or changed, that belong to the cartridge or nozzle `key`. */
export const rowsOf = (key: string) => profiles.active.plasma.rows.filter((r) => r.cartridge === key).length;

/** Gives the cartridge or nozzle `from` another name; its cut values and marks go with it. */
export function renameConsumable(from: string, to: string): boolean {
  const chosen = plate.cartridge === from;
  const done = editProfile((p) => {
    for (const c of p.plasma.consumables) {
      if (c.key === from) c.key = to;
      if (c.slow === from) c.slow = to;
    }
    for (const r of p.plasma.rows) if (r.cartridge === from) r.cartridge = to;
    if (p.plasma.marking?.consumable === from) p.plasma.marking.consumable = to;
  });
  if (done) plate.renameCartridge(from, to, chosen);
  return done;
}

/** The current of the nozzle `key`: its estimated cut values are others then, and what was changed in them is gone. */
export function setNozzleAmps(key: string, amps: number): boolean {
  if (profiles.active.plasma.consumables.find((c) => c.key === key)?.amps === amps) return true;
  if (profileBlock()) return false;
  plate.forgetEstimates(key);
  return editProfile((p) => {
    p.plasma.consumables.find((c) => c.key === key)!.amps = amps;
  });
}

/** Own cut values stand in the way of the plasma source `id`: they belong to a cartridge or nozzle it has not. */
export function sourceBlock(id: string | null): string | null {
  const source = sourceOf(id);
  if (!source || id === profiles.active.plasma.source) return null;
  const keys = consumableKeys(source.consumables);
  return profiles.active.plasma.rows.some((r) => !keys.includes(r.cartridge)) ? m().settings.profile.sourceBlock : null;
}

/**
 * The plasma source: one Kerf has a preset for, with its chart, cartridges and marking, or another
 * one with nozzles and cut values of the operator's own (null). Own cut values stay either way.
 */
export function useSource(id: string | null): boolean {
  if (id === profiles.active.plasma.source || sourceBlock(id)) return false;
  return editProfile((p) => {
    // The rest comes from the preset (readProfile).
    p.plasma.source = id;
    if (id !== null) return;
    const used = p.plasma.rows.map((r) => r.cartridge).filter((k) => k !== 'Standard');
    p.plasma = {
      source: null,
      name: '',
      rows: p.plasma.rows,
      consumable: 'nozzle',
      consumables: ['Standard', ...new Set(used)].map((key) => ({ key, amps: NOZZLE_AMPS })),
      marking: null,
    };
  });
}
