<script lang="ts">
  import Button from './Button.svelte';
  import { job } from '../job/job.svelte';
  import { alarmStepsText, blockLine, blockText, resumeBlock, type Outcome } from '../job/run';
  import { m } from '../i18n/i18n.svelte';
  import { machine } from '../machine.svelte';
  import { ring } from '../spot.svelte';

  /**
   * How the last job run ended and, after a stop or abort, the way on: from the contour it hit, or
   * another one picked in the preview (`onpick`). Going on only loads the rest job; the start
   * still goes through the normal confirmation.
   */
  let { outcome, onpick }: { outcome: Outcome; onpick: () => void } = $props();

  let error = $state<string | null>(null);
  /** Going on needs the machine: connected and out of the alarm. */
  const block = $derived(resumeBlock({ connected: machine.link === 'connected', alarm: machine.status?.state.kind === 'alarm' }));

  function resume() {
    if (!outcome.resume) return;
    error = job.resumeFrom(outcome.resume.index);
    if (!error) ring('start');
  }

  /** The preview, at the contour the stop hit. */
  function pick() {
    const c = outcome.resume ? job.program?.contours[outcome.resume.index] : undefined;
    if (c) job.playhead = c.t0;
    onpick();
  }
</script>

<div class="result {outcome.kind}" role="status">
  <strong>{outcome.title}</strong>
  <!-- An alarm is a fault: red, as the status bar. The banner above leaves it to this box. -->
  {#if outcome.reason}<span class="reason" class:alarm={outcome.alarmSteps && machine.alarm === outcome.reason}>{outcome.reason}</span>{/if}
  <!-- Right above the locked button: why it waits, in the line of the steps after an alarm. -->
  {#if outcome.alarmSteps}
    <p class="steps">{#if outcome.resume && block}<span class="why">{blockText(block)}</span>&nbsp;·{' '}{/if}{alarmStepsText(outcome.resume ? block : null)}</p>
  {:else if outcome.resume && blockLine(block, outcome)}
    <span class="why">{blockLine(block, outcome)}</span>
  {/if}
  {#if outcome.resume}
    <div class="pair">
      <Button variant="primary" disabled={block !== null} onclick={resume}>{m().jobRun.resumeAt(outcome.resume.number)}</Button>
      <Button onclick={pick}>{m().jobRun.pickOther}</Button>
    </div>
  {/if}
  {#if error}<span class="reason err">{error}</span>{/if}
</div>

<style>
  .result {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: 10px 12px;
    border: 1px solid var(--warn);
    border-radius: var(--radius-s);
    font-size: 14px;
  }
  .result strong {
    font-size: 17px;
    color: var(--warn);
  }
  .result.done {
    border-color: var(--border-strong);
  }
  .result.done strong {
    color: var(--ok);
  }
  .reason {
    color: var(--text-2);
    line-height: 1.4;
  }
  .reason.alarm {
    color: var(--danger);
    font-weight: 600;
  }
  .why {
    color: var(--warn);
    font-weight: 600;
  }
  /* A resume that could not be loaded ("Job läuft noch") is no fault of the machine. */
  .reason.err {
    color: var(--warn);
  }
  .steps {
    margin: 0;
    line-height: 1.4;
    color: var(--text);
    font-weight: 600;
  }
  /* Side by side where both labels fit in one line, else one below the other. */
  .pair {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
  .pair > :global(.btn) {
    flex: 1 1 auto;
    white-space: nowrap;
  }
</style>
