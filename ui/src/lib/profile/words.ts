/**
 * Texts that depend on the machine: what the plasma source is called, what is fitted to the torch,
 * and whether a laser crosshair or the torch tip finds a point.
 */
import { kindOf, partNo } from '../cam/cut-overrides';
import type { Fitting } from '../i18n/fitting';
import { dataName, m } from '../i18n/i18n.svelte';
import { hasLaser } from '../machine-limits';
import type { MachineProfile } from './profile';
import { profiles } from './profile.svelte';

/** "am Powermax", "am Plasmaschneider". */
export const sourceName = () => profiles.active.plasma.name || m().cut.material.source;

/** A profile's name, also while it has none. */
export const profileName = (p: MachineProfile) => p.name || m().settings.profile.newName;

/** What the cut table key `key` needs fitted, for the texts. */
export function fitting(key: string): Fitting {
  const k = kindOf(key);
  return { name: dataName(k), part: partNo(k), nozzle: profiles.active.plasma.consumable === 'nozzle' };
}

/** The texts of the step "Teil" (hole pattern): with the laser crosshair, or with the torch tip. */
export function partText() {
  const t = m().machine.part;
  return hasLaser() ? t : { ...t, ...t.torch };
}

/** The texts of the free sheet shape, likewise. */
export function formText() {
  const t = m().machine.form;
  return hasLaser() ? t : { ...t, ...t.torch };
}
