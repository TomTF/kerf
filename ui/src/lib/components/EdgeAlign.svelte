<script lang="ts">
  import Button from './Button.svelte';
  import SheetPicture from './SheetPicture.svelte';
  import { plate } from '../cam/plate.svelte';
  import { edgeErrorText, MIN_EDGE_DISTANCE } from '../job/transform';
  import { machine } from '../machine.svelte';
  import { num } from '../i18n/format';
  import { m } from '../i18n/i18n.svelte';
  import { setup } from '../setup-state.svelte';
  import { sheetForm } from '../sheet-form.svelte';

  /**
   * "Ausrichten" (Design-Konzept M6), inside the step "Blech" while setup.align is open: point 1 on
   * the front left corner, point 2 further right on the front edge. An edge steeper than usual is
   * a question in the same box ("Übernehmen" / "Neu messen"), never a refusal.
   * `ready`: jogging and zeroing are allowed (machine idle, connected, no job). `picture`: the
   * question shows the sheet with both points and the angle (where no picture stands beside it).
   */
  let { ready, picture = false }: { ready: boolean; picture?: boolean } = $props();

  const a = $derived(setup.align);
  const here = $derived<[number, number] | null>(machine.status?.mpos ? [machine.status.mpos.x, machine.status.mpos.y] : null);
  const distance = $derived(a && a.step === 2 && here ? Math.hypot(here[0] - a.p1[0], here[1] - a.p1[1]) : 0);
  const t = $derived(m().machine.edge);
  const tooClose = $derived(a?.step === 2 && distance < MIN_EDGE_DISTANCE);
  /** Jogging or an offset under way: the points wait, and say so. */
  const wait = $derived(ready ? setup.alignWait : null);
</script>

{#if a?.step === 'ask'}
  <!-- More than usual: asked in the same box, with both ways on. -->
  <div class="flow ask" role="group" aria-label={t.flow}>
    <div class="askrow">
      {#if picture}
        <SheetPicture
          sheet={plate.sheet}
          job={setup.jobBounds}
          rotation={a.deg}
          point2={Math.hypot(a.p2[0] - a.p1[0], a.p2[1] - a.p1[1])}
          width={140}
          height={104}
        />
      {/if}
      <p><strong>{t.ask(num(Math.abs(a.deg), 1), a.deg > 0)}</strong> <span class="more">{t.askMore}</span></p>
    </div>
    <div class="pair even">
      <Button variant="primary" disabled={!ready} onclick={() => setup.alignAccept()}>{t.accept}</Button>
      <Button onclick={() => setup.alignAgain()}>{t.again}</Button>
    </div>
  </div>
{:else if a}
  <div class="flow" role="group" aria-label={t.flow}>
    <span class="title">{t.step(a.step)}</span>
    {#if a.step === 1}
      <p>{t.step1(num(0.1), sheetForm.cornerWithLaser)}</p>
    {:else}
      <p>{t.step2(MIN_EDGE_DISTANCE, sheetForm.cornerWithLaser)}</p>
      <p class="dist">
        {t.distance} <span class="mono">{Math.round(distance)} mm</span>{#if tooClose}<span class="note">&nbsp;· {t.tooClose}</span>{/if}
      </p>
      {#if a.error}<p class="err">{edgeErrorText(a.error)}</p>{/if}
    {/if}
    {#if wait}<p class="note">{wait}</p>{/if}
    <div class="pair">
      <Button onclick={() => setup.alignCancel()}>{m().common.cancel}</Button>
      {#if a.step === 1}
        <Button variant="primary" disabled={!ready || !here || !!wait} onclick={() => void setup.alignPoint1()}>{t.point1}</Button>
      {:else}
        <Button variant="primary" disabled={!ready || !here || !!wait || tooClose} onclick={() => setup.alignPoint2()}>{t.point2}</Button>
      {/if}
    </div>
  </div>
{/if}

<style>
  .flow {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-3);
    border: 1px solid var(--accent);
    border-radius: var(--radius-m);
  }
  /* The question: amber, a finding that waits for an answer. */
  .flow.ask {
    border-color: var(--warn);
  }
  .askrow {
    display: flex;
    align-items: flex-start;
    gap: var(--space-3);
  }
  .title {
    font-size: 13px;
    font-weight: 600;
    color: var(--text-muted);
  }
  .flow p {
    margin: 0;
    font-size: 14px;
    line-height: 1.45;
  }
  .more,
  .dist {
    color: var(--text-2);
  }
  .err {
    color: var(--danger);
  }
  .note {
    color: var(--text-muted);
  }
  .pair {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: var(--space-2);
  }
  .pair.even {
    grid-template-columns: 1fr 1fr;
  }
  .pair :global(button) {
    padding-inline: 10px;
    white-space: nowrap;
  }
</style>
