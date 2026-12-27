<script lang="ts">
  /** The left of the history (V1–V3): search and sheet, then the jobs by day, or the parts found. */
  import Button from '../../lib/components/Button.svelte';
  import Icon from '../../lib/components/Icon.svelte';
  import HolePicture from '../../lib/components/HolePicture.svelte';
  import PartThumb from '../../lib/components/PartThumb.svelte';
  import ScrollArea from '../../lib/components/ScrollArea.svelte';
  import FileMini from './FileMini.svelte';
  import { templateSize } from '../../lib/cam/catalog';
  import { materialName } from '../../lib/finish-state.svelte';
  import { countOf, kindOf, type PastJob } from '../../lib/history/entry';
  import { sheetKey, titleOf, type PartRow } from '../../lib/history/list';
  import { pastView } from '../../lib/history/view.svelte';
  import { dayText } from '../../lib/i18n/day';
  import { m } from '../../lib/i18n/i18n.svelte';
  import { clockTime } from '../../lib/job/preflight';

  const t = $derived(m().history);
  /** The only sheets shown. */
  const sheet = $derived(pastView.sheets.find((c) => sheetKey(c) === pastView.sheet));
  let width = $state(1280);
  const room = $derived(width < 1100 ? 2 : 3);

  function endOf(j: PastJob): string {
    if (j.end === 'running') return t.running;
    if (j.end === 'unseen') return t.unseen;
    if (j.end === 'done') return j.runs > 1 ? t.times(j.runs) : '';
    return j.parts.length ? t.stoppedParts(j.parts.filter((p) => p.done).length, j.parts.length) : t.stopped;
  }
  function lineOf(j: PastJob, day: boolean): string {
    const kind = kindOf(j);
    const all = countOf(j).reduce((n, c) => n + c.all, 0);
    const end = endOf(j);
    const what = kind === 'sheet' ? (j.end === 'stopped' ? '' : t.parts(all)) : kind === 'holes' ? t.holes(j.holes!.shape.holes.length || j.contours) : t.contours(j.contours);
    return [day ? dayText(j.at, 'brief') : '', clockTime(j.at), kind === 'file' ? t.file : j.cut ? materialName(j.cut) : '', what, end].filter(Boolean).join(' · ');
  }
  const rowLine = (r: PartRow) => [templateSize(r.shape.template), r.differs, r.cut ? materialName(r.cut) : '', `${t.last(dayText(r.jobs[0]!.at, 'brief', Date.now(), true))}, ${t.jobs(r.jobs.length)}`].filter(Boolean).join(' · ');
</script>

<svelte:window bind:innerWidth={width} />

{#snippet jobRow(j: PastJob, day = false)}
  {@const on = pastView.job?.id === j.id}
  <button type="button" class="row" class:sel={on} aria-pressed={on} onclick={() => pastView.pick(j)}>
    <span class="thumbs">
      {#if j.file}<span class="th"><FileMini file={j.file} /></span>
      {:else if j.holes}<span class="th"><HolePicture pattern={j.holes} /></span>
      {:else}
        {@const more = j.shapes.length > room}
        {#each j.shapes.slice(0, more ? room - 1 : room) as s, i (i)}<span class="th"><PartThumb template={s.template} /></span>{/each}
        {#if more}<span class="th">+{j.shapes.length - room + 1}</span>{/if}
      {/if}
    </span>
    <span class="text"><b>{titleOf(j)}</b><small>{lineOf(j, day)}</small></span>
    {#if j.sim}<span class="sim">{t.simulator}</span>{/if}
  </button>
{/snippet}

<div class="find">
  <div class="field">
    <Icon name="search" size={20} />
    <input bind:value={pastView.find} placeholder={t.find} aria-label={t.find} spellcheck="false" autocomplete="off" />
    {#if pastView.find}<button type="button" class="clear" aria-label={t.clear} onclick={() => (pastView.find = '')}><Icon name="close" size={18} /></button>{/if}
  </div>
  {#if pastView.sheets.length > 1}
    <select bind:value={pastView.sheet} aria-label={t.sheets}>
      <option value="">{t.allSheets}</option>
      {#each pastView.sheets as c (sheetKey(c))}<option value={sheetKey(c)}>{materialName(c)}</option>{/each}
    </select>
  {/if}
</div>

<ScrollArea>
<div class="days">
  {#if pastView.searching}
    {#if pastView.rows.length}
      <h3>{t.parts(pastView.rows.length)}</h3>
      {#each pastView.rows as r (r.id)}
        {@const on = pastView.row?.id === r.id}
        <button type="button" class="row" class:sel={on} aria-pressed={on} onclick={() => pastView.pickRow(r.id)}>
          <span class="thumbs one"><span class="th"><PartThumb template={r.shape.template} /></span></span>
          <span class="text"><b>{r.shape.name}</b><small>{rowLine(r)}</small></span>
          {#if r.jobs.every((j) => j.sim)}<span class="sim">{t.simulator}</span>{/if}
        </button>
      {/each}
    {/if}
    {#if pastView.others.length}
      <h3>{t.files}</h3>
      {#each pastView.others as j (j.id)}{@render jobRow(j, true)}{/each}
    {/if}
    {#if !pastView.rows.length && !pastView.others.length}
      <div class="none">
        {#if sheet}
          <p>{t.noneIn(materialName(sheet))}</p>
          <Button variant="text" onclick={() => (pastView.sheet = '')}>{t.everywhere} ›</Button>
        {:else}<p>{t.none}</p><p class="muted">{t.noneHint}</p>{/if}
      </div>
    {/if}
  {:else}
    {#each pastView.days as d (d.day)}
      <h3>{dayText(d.day)}</h3>
      {#each d.jobs as j (j.id)}{@render jobRow(j)}{/each}
    {/each}
  {/if}
</div>
</ScrollArea>

<style>
  .find {
    flex: none;
    display: flex;
    gap: var(--space-3);
  }
  .field {
    flex: 1;
    min-width: 0;
    min-height: var(--touch);
    display: flex;
    align-items: center;
    gap: 10px;
    padding-left: 14px;
    border: 1px solid var(--field-border);
    border-radius: var(--radius-m);
    background: var(--field);
    color: var(--text-muted);
  }
  .field:focus-within {
    border-color: var(--accent);
  }
  .field input {
    flex: 1;
    min-width: 0;
    min-height: var(--touch);
    padding: 0;
    border: none;
    outline: none;
    background: none;
    color: var(--text);
    font: inherit;
  }
  .clear {
    flex: none;
    display: grid;
    place-items: center;
    width: var(--touch);
    height: var(--touch);
    border: none;
    background: none;
    color: var(--text-2);
    cursor: pointer;
  }
  select {
    flex: none;
    max-width: 45%;
    min-height: var(--touch);
    padding: 0 14px;
    border: 1px solid transparent;
    border-radius: var(--radius-m);
    background: var(--button-quiet);
    color: var(--text);
    font: inherit;
    font-size: 15px;
    font-weight: 600;
    cursor: pointer;
  }
  .days {
    flex: 1 0 auto;
    display: flex;
    flex-direction: column;
  }
  h3 {
    margin: 0;
    padding: 10px 12px 6px;
    font-size: 14px;
    font-weight: 600;
    color: var(--text-muted);
  }
  .row {
    flex: none;
    display: flex;
    align-items: center;
    gap: 14px;
    width: 100%;
    min-height: 76px;
    padding: var(--space-2) 12px;
    border: 1px solid transparent;
    border-radius: var(--radius-m);
    background: none;
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .row + .row:not(.sel) {
    border-top-color: var(--border);
    border-top-left-radius: 0;
    border-top-right-radius: 0;
  }
  .row.sel + .row {
    border-top-color: transparent;
  }
  .row.sel {
    border-color: var(--accent);
    background: var(--accent-bg);
  }
  .thumbs {
    flex: none;
    display: flex;
    gap: 6px;
    width: 168px;
  }
  .thumbs.one {
    width: 52px;
  }
  .th {
    flex: none;
    display: grid;
    place-items: center;
    width: 52px;
    height: 52px;
    padding: 4px;
    border-radius: var(--radius-s);
    background: var(--surface);
    font-family: var(--font-mono);
    font-size: 14px;
    font-weight: 600;
    color: var(--text-muted);
  }
  .row.sel .th {
    background: var(--accent-bg-strong);
  }
  @media (max-width: 1099px) {
    .thumbs {
      width: 110px;
    }
  }
  .text {
    flex: 1;
    min-width: 0;
  }
  .text b {
    display: block;
    overflow: hidden;
    font-size: 16px;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .text small {
    font-size: 14px;
    color: var(--text-muted);
  }
  .sim {
    flex: none;
    font-size: 14px;
    color: var(--sim);
  }
  .none {
    margin: auto;
    padding: var(--space-6);
    text-align: center;
  }
  .none p {
    margin: 0 0 var(--space-2);
    font-size: 16px;
    color: var(--text-2);
  }
  .none .muted {
    font-size: 15px;
    color: var(--text-muted);
  }
</style>
