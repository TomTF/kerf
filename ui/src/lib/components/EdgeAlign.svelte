<script lang="ts">
  import Button from './Button.svelte';
  import SpotTarget from './SpotTarget.svelte';
  import { isTauri } from '../backend';
  import { job } from '../job/job.svelte';
  import { edgeAngle, MIN_EDGE_DISTANCE } from '../job/transform';
  import { zeroHere } from '../jog';
  import { machine } from '../machine.svelte';

  /**
   * `ready`: jogging and zeroing are allowed (machine idle, connected, no job).
   * `active`: the flow is open; the view locks the other zero buttons meanwhile, because
   * moving the zero between the two points would spoil the measurement.
   * `onzero`: the plain "zero X/Y here", shown beside the flow's button while it is closed.
   */
  let {
    ready,
    active = $bindable(false),
    onzero,
  }: { ready: boolean; active?: boolean; onzero: () => void } = $props();

  // Browser preview only: `?edge=1`/`?edge=2` opens a step, `?edge=3` step 2 too close (screenshots).
  const previewStep = Number(isTauri ? 0 : new URLSearchParams(location.search).get('edge'));
  let step = $state<0 | 1 | 2>(previewStep === 1 ? 1 : previewStep >= 2 ? 2 : 0);
  let p1 = $state<[number, number] | null>(previewStep === 2 ? [180, 120] : previewStep === 3 ? [440, 230] : null);
  let error = $state<string | null>(null);

  const here = $derived<[number, number] | null>(machine.status?.mpos ? [machine.status.mpos.x, machine.status.mpos.y] : null);
  const distance = $derived(p1 && here ? Math.hypot(here[0] - p1[0], here[1] - p1[1]) : 0);
  const deg = (v: number) => Math.abs(v).toLocaleString('de-AT', { maximumFractionDigits: 2 });
  const tooClose = $derived(step === 2 && distance < MIN_EDGE_DISTANCE);
  $effect(() => {
    active = step !== 0;
  });

  function open() {
    error = null;
    p1 = null;
    step = 1;
  }

  function takeFirst() {
    if (!here) return;
    p1 = here;
    error = null;
    // The corner becomes the X/Y zero; the rotation turns the job around it. Until point 2 is
    // taken, the old sheet's rotation no longer applies.
    job.setRotation(0);
    machine.setOffset(zeroHere(['x', 'y']));
    step = 2;
  }

  function takeSecond() {
    if (!here || !p1) return;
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
    <SpotTarget id="zero"><Button disabled={!ready} onclick={onzero}>Nullpunkt X/Y</Button></SpotTarget>
    <Button disabled={!ready} onclick={open}>Blech ausrichten</Button>
  </div>
  {#if job.rotation}
    <div class="rot">
      <span>Gedreht <strong>{deg(job.rotation)}°</strong> {job.rotation > 0 ? 'gegen Uhrzeigersinn' : 'im Uhrzeigersinn'}</span>
      <Button disabled={job.busy} label="Drehung löschen" onclick={() => job.setRotation(0)}>Löschen</Button>
    </div>
  {/if}
{:else}
  <div class="flow" role="group" aria-label="Blechkante ausrichten">
    <span class="title">Blechkante · Schritt {step} von 2</span>
    {#if step === 1}
      <p>Brenner genau auf die Blechecke unten links fahren (zum Schluss mit 0,1 mm). Punkt 1 wird zum Nullpunkt X/Y.</p>
    {:else}
      <p>Entlang der unteren Kante nach rechts, bis der Brenner wieder genau auf der Kante steht. Mindestens {MIN_EDGE_DISTANCE} mm, besser 300 mm.</p>
      <p class="dist">
        Abstand zu Punkt 1: <span class="mono">{Math.round(distance)} mm</span>{#if tooClose}<span class="note">&nbsp;· noch zu nah</span>{/if}
      </p>
    {/if}
    {#if error}<p class="err">{error}</p>{/if}
    <div class="pair">
      <Button onclick={() => (step = 0)}>Abbrechen</Button>
      {#if step === 1}
        <Button variant="primary" disabled={!ready || !here} onclick={takeFirst}>Punkt 1 setzen</Button>
      {:else}
        <Button variant="primary" disabled={!ready || !here || machine.offsetPending || tooClose} onclick={takeSecond}>Punkt 2 setzen</Button>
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
