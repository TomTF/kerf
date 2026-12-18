<script lang="ts">
  import Button from './Button.svelte';
  import Card from './Card.svelte';
  import { RATINGS, type CutRating } from '../finish';
  import { finish, materialName } from '../finish-state.svelte';
  import { num } from '../i18n/format';
  import { m } from '../i18n/i18n.svelte';
  import { job } from '../job/job.svelte';
  import { clockTime } from '../job/preflight';
  import { endWord } from '../job/run';

  /**
   * The phase Fertig (Design-Konzept M3): the run in one line, the three ways on in a fixed order
   * ("Nächstes Blech, gleicher Anschlag" always the blue one), "Wie war der Schnitt?" with pictures
   * of the cut edge, and, when the feed override was not at 100 %, the feed to keep in the
   * material. `onsheet` goes to Schneiden (more parts, the cut data). Its height comes from its
   * column, never from its content (rule 6: the page does not scroll); where that is low, the
   * descriptions go first, then the pictures lie flat, then the rest scrolls inside.
   */
  let { onsheet }: { onsheet: () => void } = $props();

  const t = $derived(m().machine.finished);
  const outcome = $derived(job.outcome);
  const done = $derived(outcome?.kind !== 'stopped' && outcome?.kind !== 'aborted');
  const at = $derived(job.stamps.doneAt !== null ? clockTime(job.stamps.doneAt) : null);
  /** Why the end reads other than "Fertig" (a stop after the last contour, an SD job Kerf lost sight of). */
  const reason = $derived(outcome && job.note && job.note.kind !== 'done' ? outcome.reason : null);
  const hint = $derived(finish.hint);
</script>

{#snippet when()}
  {#if at}<span class="time">{at}</span>{/if}
{/snippet}

<!-- The cut edge in section: metal grey, dross in the torch colour. -->
{#snippet edge(r: CutRating)}
  <svg width="44" height="24" viewBox="0 0 70 40" aria-hidden="true">
    {#if r === 'good'}
      <rect class="metal" x="4" y="10" width="62" height="20" />
    {:else if r === 'drossBelow'}
      <rect class="metal" x="4" y="6" width="62" height="16" />
      <path class="dross" d="M8 22c4 10 8 10 12 0c4 12 9 12 13 0c4 10 9 10 13 0c3 9 8 9 12 0" />
    {:else if r === 'drossAbove'}
      <path class="dross" d="M8 18c4-10 8-10 12 0c4-9 9-9 13 0c4-10 9-10 13 0c3-8 8-8 12 0" />
      <rect class="metal" x="4" y="18" width="62" height="16" />
    {:else if r === 'bevel'}
      <path class="metal" d="M4 8h40l12 26H4z" />
    {:else}
      <rect class="metal" x="4" y="12" width="62" height="18" />
      <path class="gap" d="M30 12h8v10h-8z" />
    {/if}
  </svg>
{/snippet}

<div class="finished" class:done>
  <Card title={done ? t.label : outcome ? endWord(outcome.kind) : t.label} aside={when}>
    <div class="body">
      <div>
        <p class="title">{finish.title}</p>
        {#if reason}<p class="sub">{reason}</p>{/if}
      </div>
      <span class="klabel">{t.ways}</span>
      <div class="ways">
        <Button variant="primary" size="l" onclick={() => finish.next()}>
          <span class="way"><span class="wt">{t.next}</span><small>{t.nextSub}</small></span>
        </Button>
        <Button size="l" onclick={() => finish.more(onsheet)}>
          <span class="way"><span class="wt">{t.more}</span><small>{t.moreSub}</small></span>
        </Button>
        <Button size="l" onclick={() => finish.fresh()}>
          <span class="way"><span class="wt">{t.fresh}</span><small>{t.freshSub}</small></span>
        </Button>
      </div>
      <span class="klabel rule">{t.rate}</span>
      <div class="tiles" role="group" aria-label={t.rate}>
        {#each RATINGS as r (r)}
          <button type="button" class="tile" class:sel={finish.rating === r} aria-pressed={finish.rating === r} onclick={() => finish.rate(r, onsheet)}>
            {@render edge(r)}<span>{t.ratings[r]}</span>
          </button>
        {/each}
      </div>
      {#if hint}
        <!-- The finding and its fix in one box (rule 3); a file from elsewhere says where instead. -->
        <div class="feed" role="status">
          <span>
            {t.feedRan} <b class="mono">{hint.pct}&nbsp;%</b>{#if hint.since}{' '}{t.feedFrom(hint.since)}{/if}.
            {#if hint.feed === null}
              <span class="muted">{hint.cut ? t.noEntry(materialName(hint.cut)) : t.noMaterial}</span>
            {/if}
          </span>
          {#if hint.entry && hint.feed !== null}
            {#if hint.written}
              <span class="saved">
                <span class="ok">{t.saved}</span>{#if finish.written?.retaken}<span class="muted">{t.savedJob}</span>{/if}
                <Button variant="quiet" onclick={() => finish.undo()}>{m().common.undo}</Button>
              </span>
            {:else}
              <Button label={t.rememberLabel(num(hint.feed, 0), materialName(hint.entry))} onclick={() => finish.writeFeed()}>
                {t.remember(materialName(hint.entry))}
              </Button>
            {/if}
          {/if}
        </div>
      {/if}
    </div>
  </Card>
</div>

<style>
  /* Fills its column (or the tab "Ablauf"); the content scrolls inside if a screen is too low. */
  /* Sized by its column (size containment): the content never makes the page taller. */
  .finished {
    display: flex;
    flex-direction: column;
    min-height: 0;
    container: finished / size;
  }
  .finished > :global(.card) {
    flex: 1 1 auto;
    min-height: 0;
  }
  .finished > :global(.card > header h2) {
    color: var(--warn);
    font-weight: 700;
  }
  .finished.done > :global(.card > header h2) {
    color: var(--ok);
  }
  .body {
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    overflow-y: auto;
    scrollbar-color: var(--border-strong) transparent;
  }
  .time {
    font-size: 13px;
    font-weight: 600;
    color: var(--text-2);
  }
  p {
    margin: 0;
  }
  .title {
    font-family: var(--font-display);
    font-size: 24px;
    font-weight: 600;
    line-height: 1.25;
  }
  .sub {
    margin-top: 2px;
    font-size: 14px;
    line-height: 1.35;
    color: var(--text-muted);
  }
  .klabel {
    font-size: 13px;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--text-muted);
  }
  .klabel.rule {
    padding-top: var(--space-2);
    border-top: 1px solid var(--border);
  }
  .ways {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  /* Name and what it does, left-aligned; the full width of the column. */
  .ways :global(.btn) {
    width: 100%;
    justify-content: flex-start;
    padding: var(--space-2) var(--space-4);
    text-align: left;
  }
  .way {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .wt {
    font-size: 16px;
    font-weight: 700;
  }
  .way small {
    font-size: 13px;
    font-weight: 400;
    line-height: 1.35;
    opacity: 0.85;
  }
  .tiles {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: var(--space-2);
  }
  .tile {
    min-height: 56px;
    padding: var(--space-1) var(--space-1);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-1);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-m);
    background: var(--surface-2);
    color: var(--text);
    font-size: 14px;
    font-weight: 600;
    line-height: 1.2;
    text-align: center;
    cursor: pointer;
  }
  .tile.sel {
    border-color: var(--accent);
    background: var(--accent-bg-strong);
  }
  .tile svg {
    flex: none;
  }
  .metal {
    fill: var(--text-muted);
  }
  .dross {
    fill: var(--arc);
  }
  .gap {
    fill: var(--canvas);
  }
  /* The line, then its button across the box: the button names value and material. */
  .feed {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-m);
    font-size: 15px;
    line-height: 1.35;
  }
  .feed > :global(.btn) {
    white-space: normal;
  }
  .saved {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    column-gap: var(--space-3);
  }
  .saved .ok {
    font-weight: 700;
    color: var(--ok);
  }
  .saved :global(.btn) {
    margin-left: auto;
  }
  .muted {
    display: block;
    font-size: 13px;
    color: var(--text-muted);
  }
  /* Not room for all (1280 × 720, the tab at 1024 × 768): the ways in one line each. */
  @container finished (max-height: 600px) {
    .finished > :global(.card) {
      gap: var(--space-2);
    }
    .body {
      gap: var(--space-2);
    }
    .title {
      font-size: 21px;
    }
    .way small {
      display: none;
    }
    .ways :global(.btn) {
      min-height: var(--touch);
      padding-block: 0;
    }
  }
  /* Lower still: the pictures beside their names. */
  @container finished (max-height: 580px) {
    .tile {
      min-height: var(--touch);
      flex-direction: row;
      gap: var(--space-2);
    }
    .tile svg {
      width: 32px;
      height: 18px;
    }
  }
  /* 1024 px: the tab is wide and low, all five pictures in one row. */
  @media (max-width: 1180px) {
    .tiles {
      grid-template-columns: repeat(5, minmax(0, 1fr));
    }
    .tile {
      flex-direction: column;
      gap: 2px;
      min-height: 56px;
      font-size: 13px;
    }
  }
</style>
