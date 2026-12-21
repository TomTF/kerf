<script lang="ts">
  import Button from './Button.svelte';
  import { drillMarks, FINECUT_PART, STANDARD_PART } from '../drill-marks.svelte';
  import { MARK_AMPS, MARK_HEIGHT, dotSeconds } from '../drill-marks';
  import { m } from '../i18n/i18n.svelte';
  import { num } from '../i18n/format';
  import { sheetForm } from '../sheet-form.svelte';

  /**
   * The open area under the row "Bohrpunkte markieren" (Entwurf M11): Plasma | Laserkreuz, then
   * either the run of plasma dots or the crosshair from point to point. Hangs under the row,
   * indented with a line at the left, no box of its own (rule 1).
   */
  const t = $derived(m().machine.drills);
  const n = $derived(drillMarks.points.length);
  const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')} min`;
  const at = $derived(drillMarks.at);
  const going = $derived(drillMarks.going);
  /** The point "Weiter" goes to: B1 at the start, the next one, none at the last. */
  const nextI = $derived(at === null ? drillMarks.resumeAt : at + 1 < n ? at + 1 : null);
  /** After the plasma run: what to do now instead of the form (until "Nochmal markieren"). */
  const plasmaDone = $derived(drillMarks.marked && !drillMarks.again && !drillMarks.marking);
  const nextBlock = $derived(nextI === null ? null : drillMarks.laserBlock(nextI));
</script>

<div class="open" role="group" aria-label={t.name}>
  <div class="seg way" role="radiogroup" aria-label={t.name}>
    {#each [['plasma', t.plasma], ['laser', t.laser]] as const as [w, label] (w)}
      <button
        type="button"
        role="radio"
        aria-checked={drillMarks.way === w}
        class:sel={drillMarks.way === w}
        disabled={(w === 'laser' && !sheetForm.laserSet) || drillMarks.marking || going !== null}
        onclick={() => drillMarks.setWay(w)}>{label}</button
      >
    {/each}
  </div>
  {#if !sheetForm.laserSet}<p class="meta">{t.noLaser}</p>{/if}

  {#if drillMarks.way === 'plasma' && plasmaDone}
    <p class="say">{t.doneSay(n, STANDARD_PART)}</p>
    <div><Button variant="quiet" onclick={() => (drillMarks.again = true)}>{t.again}</Button></div>
  {:else if drillMarks.way === 'plasma'}
    <p class="say">{t.plasmaSay}</p>
    <p class="meta">{t.plasmaValues(num(MARK_AMPS, 0), num(MARK_HEIGHT, 1), clock(dotSeconds(n)))}</p>
    <label class="tick">
      <input type="checkbox" checked={drillMarks.ticked} disabled={drillMarks.marking} onchange={(e) => (drillMarks.ticked = e.currentTarget.checked)} />
      <span>{t.tick(FINECUT_PART, num(MARK_AMPS, 0))}</span>
    </label>
    <Button variant="primary" disabled={!!drillMarks.plasmaBlock} onclick={() => void drillMarks.mark()}><span class="moves-dot"></span>{t.markAll(n)}</Button>
    <!-- Why it waits, when it is not the tick right above (which says it itself). -->
    {#if drillMarks.plasmaBlock && drillMarks.plasmaBlock !== t.needTick && !drillMarks.marking}<p class="meta">{drillMarks.plasmaBlock}</p>{/if}
    <p class="meta">{t.after(STANDARD_PART)}</p>
  {:else}
    {#if at !== null}<p class="meta">{t.where(at + 1, n)}</p>{/if}
    <p class="say">
      {going !== null ? t.moving(going + 1) : at !== null ? t.there(at + 1) : t.first((nextI ?? 0) + 1)}
    </p>
    <div class="pair" class:solo={going === null && (at === null || at === 0)}>
      {#if going !== null}
        <span></span>
        <Button variant="danger-rim" onclick={() => drillMarks.halt()}>{t.halt}</Button>
      {:else}
        <!-- Back only when there is a point before this one. -->
        {#if at !== null && at > 0}
          <Button disabled={!!drillMarks.laserBlock(at - 1)} onclick={() => void drillMarks.go(at - 1)}>{t.back(at)}</Button>
        {/if}
        {#if nextI === null}
          <Button variant="primary" onclick={() => drillMarks.finish()}>{t.last}</Button>
        {:else}
          <Button variant="primary" disabled={!!nextBlock} onclick={() => drillMarks.next()}><span class="moves-dot"></span>{at === null ? t.goTo(nextI + 1) : t.next(nextI + 1)}</Button>
        {/if}
      {/if}
    </div>
    {#if nextBlock && going === null}<p class="meta">{nextBlock}</p>{/if}
    <p class="meta">{t.slow}</p>
    {#if at !== null && going === null}<div><Button variant="text" onclick={() => drillMarks.end()}>{t.end}</Button></div>{/if}
  {/if}
  <p class="meta">{t.moved}</p>
</div>

<style>
  .open {
    margin: 0 0 var(--space-2) 22px;
    padding: var(--space-1) 0 var(--space-1) var(--space-3);
    border-left: 2px solid var(--border-strong);
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .way {
    max-width: 320px;
  }
  .say {
    margin: 0;
    font-size: 16px;
    line-height: 1.35;
    color: var(--text);
  }
  .meta {
    margin: 0;
    font-size: 13px;
    line-height: 1.4;
    color: var(--text-muted);
  }
  .pair {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: var(--space-2);
  }
  .pair.solo {
    grid-template-columns: 1fr;
  }
  .tick {
    min-height: var(--touch);
    display: flex;
    align-items: center;
    gap: var(--space-3);
    font-size: 14px;
    color: var(--text);
    cursor: pointer;
  }
  .tick input {
    flex: none;
    width: 24px;
    height: 24px;
  }
</style>
