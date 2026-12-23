import { job } from './job/job.svelte';
import { machine } from './machine.svelte';
import { profiles } from './profile/profile.svelte';

/** A sheet the shield never gets through to, for the simulator (mm it would have to press on). */
const NEVER = 1000;

/**
 * Ohmic sensing at the machine connected now: whether the controller has the input for it, and in
 * the simulator the contact itself. While it is switched off nothing is asked and nothing is sent.
 */
class Ohmic {
  /** Simulator only: the shield finds no contact, as on paint or scale. */
  simFails = $state(false);
  /** The last line sent, with its session. */
  #told = '';

  /** Called whenever something it reads changes (App). */
  follow() {
    const { ohmic, probeOffset } = profiles.active.equipment;
    const sim = machine.targetKind === 'simulator';
    const line = !sim ? '$/probe/toolsetter_pin' : ohmic ? `$Sim/Ohmic=${this.simFails ? NEVER : 0},${probeOffset}` : '$Sim/Ohmic=off';
    const state = machine.status?.state.kind;
    if (machine.link !== 'connected' || job.busy || (state !== 'idle' && state !== 'alarm')) return;
    const { session } = machine;
    if (this.#told === `${session} ${line}`) return;
    if (!ohmic && !(sim && this.#told.startsWith(`${session} `))) return;
    this.#told = `${session} ${line}`;
    void machine.send(line);
  }
}

export const ohmic = new Ohmic();
