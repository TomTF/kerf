<script lang="ts">
  /**
   * Zeichnen › Datei, from Onshape: the documents (or a link), then the Part Studios of one, each
   * with Onshape's picture. A tap on a Part Studio fetches its parts (ModelPanel.svelte).
   */
  import Button from '../../lib/components/Button.svelte';
  import OnshapeFailure from './OnshapeFailure.svelte';
  import OnshapePicture from './OnshapePicture.svelte';
  import LinkState from '../../lib/components/LinkState.svelte';
  import { m } from '../../lib/i18n/i18n.svelte';
  import { nav } from '../../lib/nav.svelte';
  import { model } from '../../lib/models/parts.svelte';
  import { called } from '../../lib/onshape/link';
  import { onshape, type Recent } from '../../lib/onshape/onshape.svelte';

  let { onfile, error }: { onfile: () => void; /** Why the file chosen here cannot be read. */ error: string | null } = $props();

  const t = $derived(m().onshape);
  let text = $state('');
  const settings = () => (nav.settings = 'interfaces');

  function date(iso: string): string {
    const d = new Date(iso);
    return iso && !Number.isNaN(d.getTime()) ? m().cut.day(d) : '';
  }
  /** From the Part Studios to the documents, from there out. */
  function back() {
    if (onshape.hint && onshape.document) {
      onshape.stop();
      onshape.clear();
      onshape.document = null;
      if (!onshape.found) all();
      return;
    }
    onshape.stop();
    onshape.clear();
    onshape.open = false;
    // A model from a file shows again.
    model.open = model.from?.kind === 'file';
  }
  function all() {
    text = '';
    void onshape.documents('');
  }
  /** Under a Part Studio fetched before: its document, or its own name where that one stands above. */
  const besides = (r: Recent) => (!r.title ? '' : called(r) === r.title ? (r.name === r.title ? '' : r.name) : r.title);
  const waiting = $derived(onshape.busy === 'studio' ? t.fetching : onshape.busy && onshape.busy !== 'more' ? t.loading : null);
</script>

{#snippet tile(name: string, note: string, picture: string | null | undefined, run: () => void)}
  <li>
    <button type="button" disabled={onshape.busy !== null && onshape.busy !== 'more'} onclick={run}>
      <span class="pic"><OnshapePicture address={picture} /></span>
      <span class="words"><span class="name">{name}</span>{#if note}<span class="note">{note}</span>{/if}</span>
    </button>
  </li>
{/snippet}

<section class="panel" aria-label={t.title}>
  <div class="in">
    <div class="head">
      <Button variant="text" onclick={back}>‹ {t.back}</Button>
      <h2>{t.title}</h2>
      <Button variant="text" onclick={onfile}>{m().draw.file.open} ›</Button>
    </div>
    {#if error}<p class="draw-why">{error}</p>{/if}

    {#if onshape.hint === null}
      <p class="say">{t.setUp}</p>
      <div><Button variant="primary" size="l" onclick={settings}>{t.toSetUp}</Button></div>
    {:else if onshape.hint === undefined}
      {#if onshape.failure}<OnshapeFailure />{/if}
    {:else}
      <div class="ask">
        <form onsubmit={(e) => (e.preventDefault(), void onshape.search(text))}>
          <input bind:value={text} aria-label={t.search} placeholder={t.searchHint} spellcheck="false" autocomplete="off" />
          <Button type="submit" disabled={!text.trim() || onshape.busy !== null}>{t.go}</Button>
        </form>
        {#if waiting}<div class="wait" role="status"><LinkState text={waiting} tone="busy" /><Button variant="text" onclick={() => onshape.stop()}>{m().common.cancel}</Button></div>{/if}
      </div>
      {#if !waiting && onshape.failure}<OnshapeFailure />{/if}

      <div class="lists">
        {#if onshape.document}
          {@const d = onshape.document}
          <div class="head">
            <h3>{d.name ? `${d.name} · ${t.studios}` : t.studios}</h3>
          </div>
          {#if onshape.otherTab && d.tabs.length}<p class="say">{t.otherTab}</p>{/if}
          {#if d.tabs.length}
            <ul>{#each d.tabs as x (x.id)}{@render tile(x.name, '', x.picture, () => onshape.openTab(x))}{/each}</ul>
          {:else}
            <p class="say">{t.noStudios}</p>
          {/if}
        {:else}
          {#if onshape.recent.length && !onshape.found?.find}
            <div class="head"><h3>{t.recent}</h3></div>
            <ul class="low">{#each onshape.recent as r (`${r.document}${r.at.id}${r.tab}`)}{@render tile(called(r), besides(r), r.picture, () => onshape.get(r))}{/each}</ul>
          {/if}
          {#if onshape.found}
            {@const f = onshape.found}
            <div class="head">
              <h3>{f.find ? t.results(f.find) : t.documents}</h3>
              <Button variant="text" disabled={onshape.busy !== null} onclick={all}>{f.find ? t.all : t.refresh} ›</Button>
            </div>
            {#if f.documents.length}
              <ul>{#each f.documents as x (x.id)}{@render tile(x.name, date(x.modified), x.picture, () => onshape.openDocument(x))}{/each}</ul>
            {:else}
              <p class="say">{f.find ? t.noneFound(f.find) : t.none}</p>
            {/if}
            {#if f.more}<div><Button variant="text" disabled={onshape.busy !== null} onclick={() => onshape.more()}>{onshape.busy === 'more' ? t.loading : `${t.more} ›`}</Button></div>{/if}
          {:else if !waiting}
            <div><Button variant="text" onclick={all}>{t.documents} ›</Button></div>
          {/if}
        {/if}
      </div>
    {/if}
  </div>
</section>

<style>
  .panel {
    flex: 1;
    min-height: 0;
    display: flex;
    margin: var(--space-3) var(--space-6) 0;
  }
  .in {
    width: 100%;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .in > * {
    flex: none;
  }
  .head {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    min-height: var(--touch);
  }
  .head > h2,
  .head > h3 {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* Text buttons end where the rows end. */
  .head > :global(.btn),
  .wait > :global(.btn),
  .lists > div > :global(.btn) {
    flex: none;
    padding: 0;
  }
  h2 {
    margin: 0;
    font-size: 18px;
    font-weight: 600;
  }
  h3 {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
    color: var(--text-muted);
  }
  .ask {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
  }
  form {
    flex: 0 1 560px;
    display: flex;
    gap: var(--space-2);
  }
  input {
    flex: 1;
    min-width: 0;
    min-height: var(--touch);
    padding: 0 var(--space-3);
    border-radius: var(--radius-s);
    border: 1px solid var(--field-border);
    background: var(--field);
    color: var(--text);
    font: inherit;
    user-select: text;
  }
  .say {
    margin: 0;
    line-height: 1.45;
    color: var(--text-2);
  }
  .wait {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    min-height: var(--touch);
  }
  .in > .lists {
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow-y: auto;
    scrollbar-color: var(--rim) transparent;
    padding-bottom: var(--space-4);
  }
  .lists > * {
    flex: none;
  }
  ul {
    list-style: none;
    margin: 0 0 var(--space-3);
    padding: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
    gap: var(--space-3);
  }
  li {
    min-width: 0;
  }
  li button {
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-3);
    background: var(--surface);
    border: 1px solid transparent;
    border-radius: var(--radius-m);
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  li button:hover:enabled {
    background: var(--hover);
    border-color: var(--border-strong);
  }
  li button:disabled {
    cursor: default;
    color: var(--text-muted);
  }
  .pic {
    height: 104px;
  }
  .words {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  /* Fetched before: low, the picture beside the name. */
  .low button {
    flex-direction: row;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-2) var(--space-3);
  }
  .low .pic {
    flex: none;
    width: 66px;
    height: 44px;
  }
  @media (max-height: 740px) {
    li:not(.low li) .pic {
      height: 76px;
    }
  }
  .name,
  .note {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .name {
    font-weight: 600;
  }
  .note {
    font-size: 13px;
    color: var(--text-muted);
  }
</style>
