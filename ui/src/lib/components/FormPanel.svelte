<script lang="ts">
  import Button from './Button.svelte';
  import { formText } from '../profile/words';
  import FormPicture from './FormPicture.svelte';
  import NumberField from './NumberField.svelte';
  import { plate } from '../cam/plate.svelte';
  import { job } from '../job/job.svelte';
  import { num } from '../i18n/format';
  import { m } from '../i18n/i18n.svelte';
  import { hasLaser } from '../machine-limits';
  import { nav } from '../nav.svelte';
  import { sheetForm } from '../sheet-form.svelte';

  /**
   * Maschine › Job while the free sheet shape is traced and checked (Design-Konzept 4a, M9, M9b,
   * M9c, M9d): the shape large, its state in one line and what to do about it, the laser offset
   * it is measured with ("Ändern" opens the setting), and once closed the margin.
   */
  const t = $derived(formText());
  const f = sheetForm;
  /** The picture takes the room left over (as the job preview does), so nothing runs out below. */
  let w = $state(360);
  let h = $state(240);
  const laserSet = $derived(f.laser.x !== 0 || f.laser.y !== 0);
  const title = $derived(f.taken && !f.check && job.name ? job.name : t.title);
  /** A Kerf sheet job counts its parts, contours second (4a "Zählen"); a file has contours only. */
  const fromSheet = $derived(job.origin?.kind === 'sheet');
  const jobFacts = $derived.by(() => {
    const n = job.program?.contours.length ?? 0;
    return fromSheet && plate.parts.length ? t.partsContours(plate.parts.length, n) : t.contours(n);
  });
  const shown = $derived(f.taken && !f.check && !!job.program);
  const status = $derived(f.crossing ? t.crossing : !f.closed ? t.open : t.closed);
  const note = $derived(f.crossing ? t.crossNote : !f.closed ? t.openNote(num(f.margin)) : !f.taken ? t.closedNote : null);
  /** The travel and the shape as two lines (review 7): green tick, amber finding. */
  const travelOk = $derived(job.checks?.xyTravelOk ?? null);
</script>

<div class="panel">
  <h3 title={title}>{title}</h3>
  <div class="pic" bind:clientWidth={w} bind:clientHeight={h}>
    {#if w > 0 && h > 0}<FormPicture width={w} height={h} />{/if}
  </div>
  <p class="status">
    {#if shown}{jobFacts}{:else}{t.points(f.points.length)} · {status}{/if}
  </p>
  {#if f.picking}<p class="note">{t.pickHint}</p>{:else if note}<p class="note">{note}</p>{/if}
  {#if shown && f.outside}
    {#if travelOk}<p class="ok">✓ {t.inTravel}</p>{/if}
    {#if f.outsideCount}
      <p class="warn">{fromSheet ? t.outsideState(f.outsideCount) : t.outsideContours(f.outsideCount)}</p>
    {:else}
      <p class="ok">✓ {t.allInside}</p>
    {/if}
  {/if}
  <div class="rule"></div>
  {#if f.closed}
    <NumberField label={t.margin} value={f.margin} min={0} max={50} onchange={(v) => f.setMargin(v)} />
    <p class="note">{t.marginWhat}</p>
  {:else}
    <div class="laser">
      <span>{laserSet ? t.laser : t.noLaser}</span>
      {#if hasLaser()}<Button variant="quiet" onclick={() => (nav.settings = 'laser')}>{t.change}</Button>{/if}
    </div>
  {/if}
</div>

<style>
  .panel {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    min-width: 0;
    overflow-y: auto;
  }
  .panel > * {
    flex: none;
  }
  /* Takes the room left over, never less than a readable picture. */
  .panel > .pic {
    position: relative;
    flex: 1 1 200px;
    min-height: 150px;
    overflow: hidden;
  }
  .pic > :global(svg) {
    position: absolute;
    inset: 0;
  }
  h3 {
    margin: 0;
    font-size: 16px;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .status {
    margin: var(--space-1) 0 0;
    font-family: var(--font-mono);
    font-size: 15px;
    font-weight: 600;
  }
  p {
    margin: 0;
  }
  .note,
  .laser {
    font-size: 13px;
    line-height: 1.4;
    color: var(--text-muted);
  }
  .ok {
    font-size: 13px;
    color: var(--text-2);
  }
  .warn {
    font-size: 13px;
    font-weight: 600;
    color: var(--warn);
  }
  .rule {
    border-top: 1px solid var(--border);
    margin: var(--space-1) 0;
  }
  .laser {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  .laser span {
    flex: 1;
    min-width: 0;
  }
</style>
