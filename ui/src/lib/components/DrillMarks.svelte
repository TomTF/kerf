<script lang="ts">
  import Button from './Button.svelte';
  import { drillMarks, drillText } from '../drill-marks.svelte';
  import { dotSeconds } from '../drill-marks';
  import { dataName, m } from '../i18n/i18n.svelte';
  import { hasLaser } from '../machine-limits';
  import { sourceName } from '../profile/words';
  import { num } from '../i18n/format';
  import { nav } from '../nav.svelte';
  import { sheetForm } from '../sheet-form.svelte';

  /**
   * The open area under the row "Bohrpunkte markieren" (Entwurf M11, calmer in M11d): one
   * sentence, one line of values, the tick, one button. The Plasma | Laserkreuz switch only when
   * there is a choice (a laser offset). Hints stand where they apply: cartridge and current back
   * in the done state. Hangs under the row, indented with a line at the left, no box (rule 1).
   */
  const t = $derived(drillText());
  const n = $derived(drillMarks.points.length);
  /** Under a minute in seconds ("etwa 10 s"), else minutes. */
  const clock = (s: number) => (s < 60 ? `${Math.round(s)}\u00a0s` : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}\u00a0min`);
  const at = $derived(drillMarks.at);
  const going = $derived(drillMarks.going);
  /** The point "Weiter" goes to: where the tour starts or goes on, the next one, none at the last. */
  const nextI = $derived(at === null ? drillMarks.resumeAt : at + 1 < n ? at + 1 : null);
  const nextBlock = $derived(nextI === null ? null : drillMarks.laserBlock(nextI));
  /** After the plasma run: what to do now, instead of the form (until "Nochmal markieren"). */
  const plasmaDone = $derived(drillMarks.marked && !drillMarks.again && !drillMarks.marking);
  /** Every point punched and the tour ended. */
  const laserDone = $derived(n > 0 && drillMarks.punched.length === n && at === null && going === null);
  const busy = $derived(drillMarks.marking || going !== null);
  const pct = $derived(n ? ((drillMarks.markingAt - 0.5) / n) * 100 : 0);
</script>

<div class="open" role="group" aria-label={t.name}>
  {#if sheetForm.laserSet && drillMarks.marks && !busy}
    <div class="seg way" role="radiogroup" aria-label={t.name}>
      {#each [['plasma', t.plasma], ['laser', t.laser]] as const as [w, label] (w)}
        <button type="button" role="radio" aria-checked={drillMarks.way === w} class:sel={drillMarks.way === w} onclick={() => drillMarks.setWay(w)}
          >{label}</button
        >
      {/each}
    </div>
  {/if}

  {#if drillMarks.way === 'plasma'}
    {#if drillMarks.marking}
      <p class="say">{t.running(drillMarks.markingAt, n)}</p>
      <div class="bar" aria-hidden="true"><i style:width="{Math.max(4, pct)}%"></i></div>
      <p class="meta">{t.runningKeys}</p>
    {:else if plasmaDone}
      <p class="head">{t.doneHead}</p>
      <ul class="todo">
        {#if drillMarks.jobFitting}<li>{t.doneCartridge(drillMarks.jobFitting)}</li>{/if}
        <li>{t.doneAmps(drillMarks.amps, sourceName())}</li>
      </ul>
      <p class="meta">{t.moved}</p>
      <div><Button variant="text" onclick={() => (drillMarks.again = true)}>{t.again}</Button></div>
    {:else if drillMarks.marks}
      {@const mark = drillMarks.marks}
      <p class="say">{t.plasmaSay(n)}</p>
      <p class="facts">{t.plasmaValues(drillMarks.markFitting ? dataName(mark.consumable) : '', num(mark.amps, 0), num(mark.height, 1), clock(dotSeconds(n)))}</p>
      <label class="tick">
        <input type="checkbox" checked={drillMarks.ticked} onchange={(e) => (drillMarks.ticked = e.currentTarget.checked)} />
        <span>{t.tick(drillMarks.markFitting, num(mark.amps, 0), sourceName())}</span>
      </label>
      <Button variant="primary" disabled={!!drillMarks.plasmaBlock} onclick={() => void drillMarks.mark()}><span class="moves-dot"></span>{t.markAll(n)}</Button>
      <!-- Why it waits, when it is not the tick right above (which says it itself). -->
      {#if drillMarks.plasmaBlock && drillMarks.plasmaBlock !== drillMarks.needTick}<p class="meta">{drillMarks.plasmaBlock}</p>{/if}
      {#if hasLaser() && !sheetForm.laserSet}
        <p class="meta">{t.noLaser} <button type="button" class="to" onclick={() => (nav.settings = 'laser')}>{t.toOptions}</button></p>
      {/if}
    {/if}
  {:else if !sheetForm.laserSet}
    <p class="meta">{t.needLaser} <button type="button" class="to" onclick={() => (nav.settings = 'laser')}>{t.toOptions}</button></p>
  {:else if laserDone}
    <p class="say">{t.allPunched(n)}</p>
    <p class="meta">{t.moved}</p>
  {:else}
    {#if at !== null}<p class="meta">{t.where(at + 1, n)}</p>{/if}
    <p class="say">
      {going !== null ? t.moving(going + 1) : at !== null ? t.there(at + 1) : t.first((nextI ?? 0) + 1)}
    </p>
    <div class="pair" class:solo={going !== null || at === null || at === 0}>
      {#if going !== null}
        <Button variant="danger-rim" onclick={() => drillMarks.halt()}>{t.halt}</Button>
      {:else}
        <!-- Back only when there is a point before this one. -->
        {#if at !== null && at > 0}
          <Button variant="quiet" disabled={!!drillMarks.laserBlock(at - 1)} onclick={() => void drillMarks.go(at - 1)}><span class="moves-dot"></span>{t.back(at)}</Button>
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
</div>

<style>
  .open {
    margin: 0 0 var(--space-2) 22px;
    padding: var(--space-1) 0 var(--space-1) var(--space-3);
    border-left: 2px solid var(--border-strong);
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .way {
    max-width: 300px;
  }
  .say {
    margin: 0;
    font-size: 15px;
    line-height: 1.4;
    color: var(--text);
  }
  /* The values right under the sentence they belong to. */
  .facts {
    margin: calc(-1 * var(--space-2)) 0 0;
    font-size: 13px;
    color: var(--text-muted);
  }
  .meta {
    margin: 0;
    font-size: 13px;
    line-height: 1.4;
    color: var(--text-muted);
  }
  .head {
    margin: 0;
    font-size: 15px;
    font-weight: 600;
    color: var(--text);
  }
  .todo {
    margin: calc(-1 * var(--space-1)) 0 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    font-size: 14px;
    color: var(--text);
  }
  .todo li {
    display: flex;
    gap: var(--space-3);
  }
  .todo li::before {
    content: '';
    flex: none;
    width: 6px;
    height: 6px;
    margin-top: 7px;
    border-radius: 50%;
    background: var(--text-muted);
  }
  /* The run: a thin bar in the torch's orange. */
  .bar {
    height: 4px;
    border-radius: 2px;
    background: var(--button);
    overflow: hidden;
  }
  .bar i {
    display: block;
    height: 100%;
    background: var(--arc);
    transition: width 300ms var(--ease-out);
  }
  /* Text actions ("Nochmal markieren ›", "Beenden ›") start on the text's edge. */
  .open > div > :global(.btn.text) {
    padding-inline: 0;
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
  /* "Optionen ›" in the quiet line: text, 48 px to tap. */
  .meta .to {
    position: relative;
    padding: 0;
    border: none;
    background: none;
    font: inherit;
    font-weight: 600;
    color: var(--text-2);
    cursor: pointer;
  }
  .to::after {
    content: '';
    position: absolute;
    inset: -14px -6px;
  }
</style>
