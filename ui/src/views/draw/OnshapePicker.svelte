<script lang="ts">
  /**
   * Zeichnen › Datei, from Onshape: the documents (or a link), then the Part Studios of one. A tap
   * on a Part Studio fetches its flat parts, and the drawing takes this place.
   */
  import Button from '../../lib/components/Button.svelte';
  import OnshapeFailure from './OnshapeFailure.svelte';
  import LinkState from '../../lib/components/LinkState.svelte';
  import { m } from '../../lib/i18n/i18n.svelte';
  import { nav } from '../../lib/nav.svelte';
  import { onshape } from '../../lib/onshape/onshape.svelte';

  let { onfile, error }: { onfile: () => void; /** Why the file chosen here cannot be read. */ error: string | null } = $props();

  const t = $derived(m().onshape);
  let text = $state('');
  const settings = () => (nav.settings = 'onshape');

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
  }
  function all() {
    text = '';
    void onshape.documents('');
  }
  const waiting = $derived(onshape.busy === 'studio' ? t.fetching : onshape.busy && onshape.busy !== 'more' ? t.loading : null);
</script>

{#snippet row(name: string, note: string, run: () => void)}
  <li>
    <button type="button" disabled={onshape.busy !== null && onshape.busy !== 'more'} onclick={run}>
      <span class="name">{name}</span>{#if note}<span class="note">{note}</span>{/if}<span class="go" aria-hidden="true">›</span>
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
      <form onsubmit={(e) => (e.preventDefault(), void onshape.search(text))}>
        <input bind:value={text} aria-label={t.search} placeholder={t.searchHint} spellcheck="false" autocomplete="off" />
        <Button type="submit" disabled={!text.trim() || onshape.busy !== null}>{t.go}</Button>
      </form>

      <!-- Its room is always there, so the rows below do not move under the finger. -->
      <div class="tell">
        {#if waiting}
          <div class="wait" role="status"><LinkState text={waiting} tone="busy" /><Button variant="text" onclick={() => onshape.stop()}>{m().common.cancel}</Button></div>
        {:else if onshape.failure}
          <OnshapeFailure />
        {:else if onshape.nothing}
          <div class="none" role="status">
            <p><strong>{t.nothing(onshape.nothing.name)}</strong> {t.nothingHow}</p>
            {#each onshape.nothing.why as w (w)}<p>{w}</p>{/each}
          </div>
        {/if}
      </div>

      <div class="lists">
        {#if onshape.document}
          {@const d = onshape.document}
          <div class="head">
            <h3>{d.name ? `${d.name} · ${t.studios}` : t.studios}</h3>
          </div>
          {#if onshape.otherTab && d.tabs.length}<p class="say">{t.otherTab}</p>{/if}
          {#if d.tabs.length}
            <ul>{#each d.tabs as x (x.id)}{@render row(x.name, '', () => onshape.openTab(x))}{/each}</ul>
          {:else}
            <p class="say">{t.noStudios}</p>
          {/if}
        {:else}
          {#if onshape.recent.length && !onshape.found?.find}
            <div class="head"><h3>{t.recent}</h3></div>
            <ul>{#each onshape.recent as r (`${r.document}${r.at.id}${r.tab}`)}{@render row(r.title || r.name, r.title ? r.name : '', () => onshape.get(r))}{/each}</ul>
          {/if}
          {#if onshape.found}
            {@const f = onshape.found}
            <div class="head">
              <h3>{f.find ? t.results(f.find) : t.documents}</h3>
              <Button variant="text" disabled={onshape.busy !== null} onclick={all}>{f.find ? t.all : t.refresh} ›</Button>
            </div>
            {#if f.documents.length}
              <ul>{#each f.documents as x (x.id)}{@render row(x.name, date(x.modified), () => onshape.openDocument(x))}{/each}</ul>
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
    justify-content: center;
    margin: var(--space-4) var(--space-6) var(--space-5);
  }
  .in {
    width: 100%;
    max-width: 680px;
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
  form {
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
  .say,
  .none p {
    margin: 0;
    line-height: 1.45;
    color: var(--text-2);
  }
  .none strong {
    color: var(--warn);
  }
  .tell {
    min-height: var(--touch);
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
  }
  /* Rows with a line between them, as in the settings. */
  li {
    border-top: 1px solid var(--border);
  }
  li:last-child {
    border-bottom: 1px solid var(--border);
  }
  li button {
    width: 100%;
    min-height: 52px;
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: 0;
    border: none;
    background: transparent;
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  li button:hover:enabled {
    background: var(--hover);
  }
  li button:disabled {
    cursor: default;
    color: var(--text-muted);
  }
  .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .note {
    flex: none;
    max-width: 45%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 14px;
    color: var(--text-muted);
  }
  .go {
    color: var(--text-muted);
  }
</style>
