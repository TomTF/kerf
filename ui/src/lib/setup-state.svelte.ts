import { plate } from './cam/plate.svelte';
import { m } from './i18n/i18n.svelte';
import { zeroZAtTop } from './job/checks';
import { job } from './job/job.svelte';
import { frameBlock, preflight, restTimes, zeroState, zeroUnhomed, type ZeroFacts } from './job/preflight';
import { jogBlock, probeTest, probeZero } from './jog';
import { machine } from './machine.svelte';
import { notice } from './notice.svelte';
import { phase } from './phase-state.svelte';
import { setupSteps } from './setup';
import { thc } from './thc.svelte';
import { jobThcTarget } from './thc-format';
import { zeroing } from './zeroing.svelte';

/**
 * The live state of the card "Ablauf" and of the start confirmation: the list "Vor dem Start"
 * (preflight) and the steps made from it (setupSteps), and the actions of the steps.
 */
class SetupState {
  /** The sheet-edge flow is open: other zero buttons stay locked. */
  aligning = $state(false);
  /** The inputs card is open (step 1 opens it for triggered limit switches). */
  inputsOpen = $state(false);
  /** Why jogging and zeroing are locked now; null when they can run. */
  jog = $derived(jogBlock({ connected: machine.link === 'connected', stale: machine.stale, run: job.run, state: machine.status?.state.kind }));
  /**
   * A rest job goes on with the zero of the run it continues: no "schon geschnitten" for that run,
   * only for a run of the rest job itself (see restTimes).
   */
  rest = $derived(restTimes(job.stamps.doneAt, job.restMade));
  zeroFacts = $derived<ZeroFacts>({
    zTop: job.wco !== null && zeroZAtTop(job.wco[2]),
    zero: machine.zeroTimes,
    unhomed: zeroUnhomed(machine.zero, machine.status?.wco),
    // A rest job goes on with the zero of the run it continues: only its own runs count.
    cutAt: job.restMade ? this.rest.doneAt : machine.cutAt,
    doneAt: this.rest.doneAt,
    restAfter: this.rest.restAfter,
  });
  /** Limit switches that report "triggered", e.g. `X, Y`. */
  limits = $derived(
    (['X', 'Y', 'Z'] as const).filter((a) => machine.status?.pins[`limit${a}`]).join(', '),
  );
  /** Why "Umriss abfahren" is locked (also without a connection: the button must not look ready). */
  frame = $derived.by(() => {
    const idle = machine.link === 'connected' && machine.status?.state.kind === 'idle' && !machine.stale;
    return frameBlock({
      connected: machine.link === 'connected',
      idle,
      running: job.run === 'running',
      travelOk: job.checks?.xyTravelOk ?? false,
      offsetPending: machine.offsetPending,
    });
  });
  /** Set point of the job and of the THC, when both are known (the THC line of the list). */
  thcFacts = $derived.by(() => {
    const target = jobThcTarget(job.text);
    return target !== null && thc.link === 'connected' && !thc.stale && thc.status ? { job: target, set: thc.status.target } : null;
  });
  /** "Vor dem Start" of the loaded job; null without one. */
  items = $derived(
    job.program
      ? preflight({
          homed: machine.homed,
          wcoKnown: job.wco !== null,
          ...this.zeroFacts,
          loadedAt: job.stamps.loadedAt,
          previewSeen: job.stamps.previewSeen,
          framedAt: job.stamps.framedAt,
          thc: this.thcFacts,
        })
      : null,
  );
  current = $derived(
    setupSteps({
      connected: machine.link === 'connected',
      busy: job.busy,
      jog: this.jog,
      alarm: machine.status?.state.kind === 'alarm',
      limits: this.limits,
      homed: machine.homed,
      wcoKnown: job.wco !== null,
      ...zeroState(this.zeroFacts),
      zero: machine.zeroTimes,
      unhomed: !!this.zeroFacts.unhomed,
      zeroLock: phase.zeroLock,
      aligning: this.aligning,
      probing: zeroing.probing,
      noRoomProbe: !probeZero(machine.status?.mpos, plate.options.probeOffset),
      noRoomTest: !probeTest(machine.status?.mpos),
    }, {
      name: job.program ? (job.name ?? '') : null,
      items: this.items,
      errors: job.errors.length,
      hints: job.hints.length,
      frame: this.frame,
    }),
  );

  home() {
    void machine.send('$H');
  }

  /** Unlocks without homing (`$X`): the machine does not learn where it is. */
  unlock() {
    void machine.send('$X');
  }

  /** "Z antasten" at the current X/Y; its undo stays on the step's done line (no notice). */
  probeZ() {
    void zeroing.probeZ(plate.options.probeOffset, true);
  }

  /** "Nullpunkt X/Y" here; its undo stays on the step's done line (no notice). */
  zeroXY() {
    void zeroing.zero(['x', 'y'], true);
  }

  /** Opens a G-code file as the job ("Datei öffnen", "Anderer Job"). */
  /** Loads the picked file; a refusal says why instead of doing nothing. */
  async #loadFile(file: File) {
    if (await job.loadFile(file)) return;
    const t = m().jobRun.refuse;
    notice.show(job.stopPoint ? t.interrupted : t.stillRunning, null, 'warn');
  }

  pickFile() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.nc,.gcode,.ngc,.tap,.txt';
    input.onchange = () => {
      const file = input.files?.[0];
      if (file) void this.#loadFile(file);
    };
    input.click();
  }

  /** Down until the float switch triggers and back up; sets nothing. */
  testProbe() {
    const lines = probeTest(machine.status?.mpos);
    if (lines) void job.testProbe(lines);
  }
}

export const setup = new SetupState();
