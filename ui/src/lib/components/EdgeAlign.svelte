<script lang="ts">
  import Button from './Button.svelte';
  import SpotTarget from './SpotTarget.svelte';
  import { isTauri } from '../backend';
  import { job } from '../job/job.svelte';
  import { edgeAngle, edgeErrorText, MIN_EDGE_DISTANCE, type EdgeError } from '../job/transform';
  import { zeroHere } from '../jog';
  import { machine } from '../machine.svelte';
  import { num } from '../i18n/format';
  import { m } from '../i18n/i18n.svelte';
  import { phase } from '../phase-state.svelte';
  import { zeroing } from '../zeroing.svelte';

  /**
   * `ready`: jogging and zeroing are allowed (machine idle, connected, no job).
   * `active`: the flow is open; the view locks the other zero buttons meanwhile, because
   * moving the zero between the two points would spoil the measurement.
   * `onzero`: the plain "zero X/Y here", shown beside the flow's button while it is closed.
   * `primary`: "Nullpunkt X/Y" is the step to do now (the Set up card).
   */
  let {
    ready,
    active = $bindable(false),
    onzero,
    primary = false,
  }: { ready: boolean; active?: boolean; onzero: () => void; primary?: boolean } = $props();

  // Browser preview only: `?edge=1`/`?edge=2` opens a step, `?edge=3` step 2 too close (screenshots).
  // No `location` when rendered in a unit test.
  const previewStep = Number(isTauri || typeof location === 'undefined' ? 0 : new URLSearchParams(location.search).get('edge'));
  let step = $state<0 | 1 | 2>(previewStep === 1 ? 1 : previewStep >= 2 ? 2 : 0);
  let p1 = $state<[number, number] | null>(previewStep === 2 ? [180, 120] : previewStep === 3 ? [440, 230] : null);
  let error = $state<EdgeError | null>(null);

  const here = $derived<[number, number] | null>(machine.status?.mpos ? [machine.status.mpos.x, machine.status.mpos.y] : null);
  const distance = $derived(p1 && here ? Math.hypot(here[0] - p1[0], here[1] - p1[1]) : 0);
  const deg = (v: number) => num(Math.abs(v), 2);
  const t = $derived(m().machine.edge);
  const tooClose = $derived(step === 2 && distance < MIN_EDGE_DISTANCE);
  $effect(() => {
    active = step !== 0;
  });
  // Folded or gone mid-way (the start confirmation, a step that closes): the flow ends with it,
  // so nothing stays locked by "Ausrichten läuft".
  $effect(() => () => {
    active = false;
  });

  function open() {
    error = null;
    p1 = null;
    step = 1;
  }

  function takeFirst() {
    // An interrupted job keeps its corner and angle (the machine store refuses the zero anyway).
    if (!here || zeroing.refused()) return;
    p1 = here;
    error = null;
    // The corner becomes the X/Y zero; the rotation turns the job around it. Until point 2 is
    // taken, the old sheet's rotation no longer applies.
    job.setRotation(0);
    machine.setOffset(zeroHere(['x', 'y']));
    step = 2;
  }

  function takeSecond() {
    if (!here || !p1 || zeroing.refused()) return;
    const r = edgeAngle(p1, here);
    if (r.error) {
      error = r.error;
      return;
    }
    job.setRotation(r.deg);
    step = 0;
  }
</script>

{#if step === 0}
  <div class="pair">
    <SpotTarget id="zero"><Button variant={primary ? 'primary' : 'secondary'} disabled={!ready} onclick={onzero}>{t.zeroXY}</Button></SpotTarget>
    <Button disabled={!ready} onclick={open}>{t.align}</Button>
  </div>
  {#if job.rotation}
    <div class="rot">
      <span>{t.rotated} <strong>{deg(job.rotation)}°</strong> {job.rotation > 0 ? t.ccw : t.cw}</span>
      <Button disabled={job.busy || !!phase.zeroLock} label={t.clearLabel} onclick={() => job.setRotation(0)}>{t.clear}</Button>
    </div>
  {/if}
{:else}
  <div class="flow" role="group" aria-label={t.flow}>
    <span class="title">{t.step(step)}</span>
    {#if step === 1}
      <p>{t.step1(num(0.1))}</p>
    {:else}
      <p>{t.step2(MIN_EDGE_DISTANCE)}</p>
      <p class="dist">
        {t.distance} <span class="mono">{Math.round(distance)} mm</span>{#if tooClose}<span class="note">&nbsp;· {t.tooClose}</span>{/if}
      </p>
    {/if}
    {#if error}<p class="err">{edgeErrorText(error)}</p>{/if}
    <div class="pair">
      <Button onclick={() => (step = 0)}>{m().common.cancel}</Button>
      {#if step === 1}
        <Button variant="primary" disabled={!ready || !here} onclick={takeFirst}>{t.point1}</Button>
      {:else}
        <Button variant="primary" disabled={!ready || !here || machine.offsetPending || tooClose} onclick={takeSecond}>{t.point2}</Button>
      {/if}
    </div>
  </div>
{/if}

<style>
  .rot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    padding: 4px 4px 4px 12px;
    border-radius: var(--radius-s);
    background: var(--chip);
    font-size: 13px;
  }
  .flow {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-3);
    border: 1px solid var(--accent);
    border-radius: var(--radius-m);
  }
  .title {
    font-size: 13px;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--text-muted);
  }
  .flow p {
    margin: 0;
    font-size: 14px;
    line-height: 1.45;
  }
  .dist {
    color: var(--text-2);
  }
  .err {
    color: var(--danger);
  }
  .note {
    color: var(--text-muted);
  }
  .pair :global(button) {
    padding-inline: 10px;
    white-space: nowrap;
  }
  .flow .pair {
    grid-template-columns: auto 1fr;
  }
  .pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-2);
  }
</style>
