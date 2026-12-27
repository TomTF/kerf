<script lang="ts">
  /** Bibliothek › Verlauf: the jobs or the parts found at the left, the one chosen at the right. */
  import { untrack } from 'svelte';
  import JobSide from './JobSide.svelte';
  import PartSide from './PartSide.svelte';
  import PastList from './PastList.svelte';
  import SheetQuestion from './SheetQuestion.svelte';
  import { history } from '../../lib/history/history.svelte';
  import { onTable } from '../../lib/history/on-table.svelte';
  import { pastView } from '../../lib/history/view.svelte';
  import { m } from '../../lib/i18n/i18n.svelte';

  let { ondraw, onopensheet, onmachine }: { ondraw: () => void; onopensheet: () => void; onmachine: () => void } = $props();

  const t = $derived(m().history);
  const j = $derived(pastView.job);
  const row = $derived(pastView.row);
  const s = $derived(j && pastView.shape !== null ? (j.shapes[pastView.shape] ?? null) : null);
  /** How many of a part found were in its last job. */
  const rowShape = $derived(row ? row.jobs[0]!.shapes.indexOf(row.jobs[0]!.shapes.find((x) => x.name === row.shape.name && JSON.stringify(x.template) === JSON.stringify(row.shape.template))!) : -1);
  // The question is about what was chosen: another choice, search or sheet takes it back.
  const chosen = $derived(`${row?.id}|${j?.id}|${pastView.shape}|${pastView.find}|${pastView.sheet}`);
  $effect(() => {
    void chosen;
    untrack(() => onTable.asked?.inline && onTable.back());
  });
  $effect(() => () => {
    if (onTable.asked?.inline) onTable.back();
  });
</script>

{#if history.ready && !history.jobs.length}
  <div class="empty"><p>{t.empty}</p><p class="muted">{t.emptyHint}</p></div>
{:else}
  <div class="page">
    <section class="list" aria-label={t.tabs.past}><PastList /></section>
    <section class="side">
      {#if onTable.asked?.inline}
        <SheetQuestion />
      {:else if row}
        {@const last = row.jobs[0]!}
        <PartSide shape={row.shape} cut={row.cut} at={last.at} again={rowShape < 0 ? null : { job: last, shape: rowShape }} count={rowShape < 0 ? 1 : pastView.counts(last)[rowShape]!} oncount={(n) => pastView.setCount(last, rowShape, n)} {ondraw} {onopensheet} />
      {:else if j && s}
        <PartSide shape={s} cut={j.cut} at={j.at} again={{ job: j, shape: j.shapes.indexOf(s) }} count={pastView.counts(j)[pastView.shape!]!} oncount={(n) => pastView.shape !== null && pastView.setCount(j, j.shapes.indexOf(s), n)} onback={() => (pastView.shape = null)} {ondraw} {onopensheet} />
      {:else if j}
        <JobSide {j} {ondraw} {onopensheet} {onmachine} />
      {/if}
    </section>
  </div>
{/if}

<style>
  .page {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: minmax(0, 1fr) 380px;
    grid-template-rows: minmax(0, 1fr);
    gap: var(--space-5);
    padding: var(--space-3) var(--space-6) var(--space-5);
  }
  @media (max-width: 1099px) {
    .page {
      grid-template-columns: minmax(0, 1fr) 360px;
      padding: var(--space-3) var(--space-5) var(--space-4);
    }
  }
  .list,
  .side {
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  /* Beside the tabs, which only stand over the list. */
  .side {
    margin-top: calc(-1 * var(--touch) - var(--space-3) - 10px);
    /* Room for the button in the heading, which stands higher than its text. */
    padding-top: 10px;
    /* The scrollbar of the parts stands beside them. */
    margin-right: calc(-1 * var(--space-2));
    padding-right: var(--space-2);
    overflow: hidden auto;
  }
  .empty {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-3);
    padding: var(--space-6);
    text-align: center;
  }
  .empty p {
    margin: 0;
    max-width: 460px;
    font-size: 16px;
    line-height: 1.5;
    color: var(--text-2);
  }
  .empty .muted {
    color: var(--text-muted);
  }
</style>
