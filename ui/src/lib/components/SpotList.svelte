<script lang="ts">
  /**
   * The spots of an opened drawing beside its picture (Design-Konzept 15): what Kerf can repair with
   * one button, what may be meant and is looked at one by one, what is not cut. The spot seen close
   * up opens in place with its two answers. More than a few are listed by kind.
   */
  import Button from './Button.svelte';
  import { drawing, leaveSpot, lookAt, repairAll, repairSpot, spotAt, undoRepairs, undoSpot } from '../cam/file.svelte';
  import { byKind, sections } from '../cam/spots';
  import type { Spot } from '../cam/types';
  import { num } from '../i18n/format';
  import { m } from '../i18n/i18n.svelte';

  const t = $derived(m().draw.file.spots);
  const list = $derived(sections(drawing.result?.spots ?? []));
  const at = $derived(spotAt());
  const open = $derived([...list.auto, ...list.single, ...list.out].map((s) => s.id));

  const mm = (s: Spot) => num(s.size, 1);
  const title = (s: Spot) =>
    s.kind === 'over' ? t.over(mm(s)) : s.kind === 'line' ? t.line(mm(s)) : s.kind === 'run' ? t.run(mm(s)) : s.closes === 'part' ? t.outlineOpen(mm(s)) : t.gap(mm(s));
  const why = (s: Spot) => {
    if (s.kind === 'line') return t.noShape;
    if (s.kind === 'run') return t.notClosed;
    if (s.state === 'left') return s.closes === 'part' ? t.partLeft : t.holeLeft;
    return s.closes === 'part' ? t.partMissing : t.holeMissing;
  };
  /** The open spot in words: what the repair does, or did. */
  const how = (s: Spot) => {
    if (s.fix === 'none' || s.state === 'left') return why(s);
    if (s.state === 'done') return s.kind === 'over' ? t.overDone : t.gapDone;
    const does = s.kind === 'over' ? t.overHow : t.gapHow;
    return s.fix === 'single' ? `${t.maybeMeant} ${does}` : does;
  };
  const kindOf = (g: Spot[]) => ({ gap: t.gaps, over: t.overs, line: t.lines, run: t.runs })[g[0]!.kind](g.length);
  const range = (g: Spot[]) => (g[0]!.state === 'left' ? t.leftOpen : t.upTo)(num(Math.max(...g.map((s) => s.size)), 1));
</script>

{#snippet card(s: Spot)}
  <div class="card">
    <span class="nr" class:done={s.state === 'done'} class:left={s.state === 'left'}>{s.state === 'done' ? '✓' : s.id + 1}</span>
    <span class="what"><strong>{title(s)}</strong><span>{how(s)}</span></span>
    {#if s.fix !== 'none'}
      <div class="pair">
        {#if s.state === 'open'}
          <Button variant="primary" onclick={() => repairSpot(s.id)}>{t.repair}</Button>
          <Button onclick={() => leaveSpot(s.id)}>{t.leave}</Button>
        {:else if s.state === 'done'}
          <Button onclick={() => undoSpot(s.id)}>{t.undo}</Button>
        {:else}
          <Button onclick={() => repairSpot(s.id)}>{t.repairAfterAll}</Button>
        {/if}
      </div>
    {/if}
  </div>
{/snippet}

{#snippet rows(spots: Spot[])}
  <ul>
    {#each list.many ? byKind(spots) : spots.map((s) => [s]) as g (g[0]!.id)}
      {@const s = g[0]!}
      <li class:open={!list.many && at?.id === s.id}>
        {#if !list.many && at?.id === s.id}
          {@render card(s)}
        {:else}
          <button type="button" onclick={() => lookAt(s.id, list.many ? g.map((x) => x.id) : open)}>
            {#if !list.many}<span class="nr" class:left={s.state === 'left'}>{s.id + 1}</span>{/if}
            <span class="what">
              <strong>{g.length > 1 ? kindOf(g) : title(s)}</strong>
              <span>{g.length > 1 ? range(g) : why(s)}</span>
            </span>
            <span aria-hidden="true">›</span>
          </button>
        {/if}
      </li>
    {/each}
  </ul>
{/snippet}

<!-- Among many the open spot stands above the kinds; a repaired one is in no list any more. -->
{#if at && (list.many || at.state === 'done')}{@render card(at)}{/if}

{#if list.auto.length}
  <section>
    <h3>{t.canRepair}</h3>
    <!-- Among many, after a look at one or two the rest follows from here. -->
    {#if !at || list.many}<Button variant={at ? 'secondary' : 'primary'} onclick={repairAll}>{t.repairAll(list.auto.length)}</Button>{/if}
    {@render rows(list.auto)}
  </section>
{/if}
{#if list.single.length}
  <section>
    <h3>{t.single}</h3>
    {@render rows(list.single)}
  </section>
{/if}
{#if list.done.length && !at}
  <section>
    <p class="ok"><span aria-hidden="true">✓</span> {t.done(list.done.length)}</p>
    <div class="pair">
      <Button onclick={() => lookAt(list.done[0]!.id, list.done.map((s) => s.id))}>{t.view}</Button>
      <Button onclick={undoRepairs}>{t.undo}</Button>
    </div>
    <p class="quiet">{t.fileStays}</p>
  </section>
{/if}
{#if list.out.length}
  <section>
    <h3>{t.notCut}</h3>
    {@render rows(list.out)}
  </section>
{/if}

<style>
  section {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  h3 {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
    color: var(--text-muted);
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  li + li {
    border-top: 1px solid var(--border);
  }
  li.open,
  li.open + li {
    border-color: transparent;
  }
  li button {
    width: 100%;
    min-height: 56px;
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-1) 0;
    text-align: left;
    background: none;
    border: 0;
    color: var(--text);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }
  li button:active {
    background: var(--hover);
  }
  .nr {
    flex: none;
    width: 26px;
    height: 26px;
    display: grid;
    place-items: center;
    border: 2px solid var(--warn);
    border-radius: 50%;
    color: var(--warn);
    font-size: 13px;
    font-weight: 700;
  }
  .nr.left {
    border-color: var(--text-muted);
    color: var(--text-muted);
  }
  .nr.done {
    border-color: var(--ok);
    color: var(--ok);
  }
  .what {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .what strong {
    font-weight: 600;
  }
  .what > span {
    font-size: 13px;
    font-weight: 400;
    color: var(--text-muted);
  }
  .card {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
    padding: var(--space-3);
    background: var(--accent-bg);
    border-radius: var(--radius-m);
  }
  .card .what > span {
    font-size: 14px;
    color: var(--text-2);
  }
  /* On the tint a quiet button needs an edge (dark theme). */
  .card :global(.btn.secondary) {
    border-color: var(--text-muted);
  }
  .card .pair {
    flex: 1 0 100%;
  }
  .pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-2);
  }
  .pair > :global(:only-child) {
    grid-column: 1 / -1;
  }
  .ok {
    margin: 0;
    font-weight: 600;
  }
  .ok span {
    color: var(--ok);
  }
  .quiet {
    margin: 0;
    font-size: 14px;
    color: var(--text-muted);
  }
</style>
