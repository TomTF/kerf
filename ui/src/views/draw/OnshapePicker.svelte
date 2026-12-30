<script lang="ts">
  /**
   * Zeichnen › Datei, from Onshape: the documents (or a link), then the Part Studios of one, each
   * with Onshape's picture. A tap on a Part Studio fetches its parts (ModelPanel.svelte).
   */
  import Button from '../../lib/components/Button.svelte';
  import OnshapeFailure from './OnshapeFailure.svelte';
  import OnshapePicture from './OnshapePicture.svelte';
  import FileTile from './FileTile.svelte';
  import PlaceHead from './PlaceHead.svelte';
  import LinkState from '../../lib/components/LinkState.svelte';
  import { m } from '../../lib/i18n/i18n.svelte';
  import { nav } from '../../lib/nav.svelte';
  import { places } from '../../lib/places/places.svelte';
  import { onshape } from '../../lib/onshape/onshape.svelte';

  let { error }: { /** Why the file chosen here cannot be read. */ error: string | null } = $props();

  const t = $derived(m().onshape);
  let text = $state('');
  const settings = () => ((nav.interface = 'onshape'), (nav.settings = 'interfaces'));

  function date(iso: string): string {
    const d = new Date(iso);
    return iso && !Number.isNaN(d.getTime()) ? m().cut.day(d) : '';
  }
  const lists = () => {
    onshape.stop();
    onshape.clear();
    onshape.document = null;
    if (!onshape.found) all();
  };
  const start = () => places.start();
  /** Exactly one step to the left in the path; a search is emptied first. */
  function back() {
    if (onshape.document) return lists();
    if (onshape.found?.find) return all();
    start();
  }
  function all() {
    text = '';
    void onshape.documents('');
  }
  const waiting = $derived(onshape.busy === 'studio' ? t.fetching : onshape.busy && onshape.busy !== 'more' ? t.loading : null);
</script>

{#snippet tile(name: string, note: string, address: string | null | undefined, run: () => void)}
  <FileTile {name} {note} disabled={onshape.busy !== null && onshape.busy !== 'more'} onclick={run}>{#snippet picture()}<OnshapePicture {address} />{/snippet}</FileTile>
{/snippet}

<section class="places" aria-label={t.app}>
  <PlaceHead steps={[{ name: t.app, run: lists }, ...(onshape.document?.name ? [{ name: onshape.document.name, run: () => {} }] : [])]} onback={back} onstart={start}>
    {#snippet right()}
      {#if onshape.hint && !onshape.document && !onshape.failure && (onshape.found || !onshape.busy)}<Button variant="text" onclick={() => onshape.busy === null && (onshape.found?.find ? onshape.documents(onshape.found.find) : all())}>{t.refresh} ›</Button>{/if}
    {/snippet}
  </PlaceHead>
  {#if error}<p class="draw-why">{error}</p>{/if}

  {#if onshape.hint === null}
    <p class="say">{t.setUp}</p>
    <div><Button variant="primary" size="l" onclick={settings}>{t.toSetUp}</Button></div>
  {:else if onshape.hint === undefined}
    {#if onshape.failure}<OnshapeFailure />{/if}
  {:else}
    {#if !onshape.failure || onshape.found || onshape.document}
    <form class="find" onsubmit={(e) => (e.preventDefault(), void onshape.search(text))}>
      <div class="box"><input bind:value={text} aria-label={t.search} placeholder={t.searchHint} spellcheck="false" autocomplete="off" /></div>
      <Button type="submit" disabled={!text.trim() || onshape.busy !== null}>{t.go}</Button>
    </form>
    {/if}
    {#if waiting}<div class="wait" role="status"><LinkState text={waiting} tone="busy" /><Button variant="text" onclick={() => onshape.stop()}>{m().common.cancel}</Button></div>
    {:else if onshape.failure}<OnshapeFailure />{/if}

    <div class="lists">
      {#if onshape.document}
        {@const d = onshape.document}
        <div class="group"><h3>{t.studios}</h3></div>
        {#if onshape.otherTab && d.tabs.length}<p class="say">{t.otherTab}</p>{/if}
        {#if d.tabs.length}
          <ul>{#each d.tabs as x (x.id)}{@render tile(x.name, '', x.picture, () => onshape.openTab(x))}{/each}</ul>
        {:else}
          <p class="say">{t.noStudios}</p>
        {/if}
      {:else if onshape.found}
        {@const f = onshape.found}
        <div class="group"><h3>{f.find ? t.results(f.find) : t.documents}</h3>{#if f.find}<Button variant="text" disabled={onshape.busy !== null} onclick={all}>{t.all} ›</Button>{/if}</div>
        {#if f.documents.length}
          <ul>{#each f.documents as x (x.id)}{@render tile(x.name, date(x.modified), x.picture, () => onshape.openDocument(x))}{/each}</ul>
        {:else}
          <p class="say">{f.find ? t.noneFound(f.find) : t.none}</p>
        {/if}
        {#if f.more}<div class="more"><Button variant="text" disabled={onshape.busy !== null} onclick={() => onshape.more()}>{onshape.busy === 'more' ? t.loading : `${t.more} ›`}</Button></div>{/if}
      {:else if !waiting && !onshape.failure}
        <div class="more"><Button variant="text" onclick={all}>{t.documents} ›</Button></div>
      {/if}
    </div>
  {/if}
</section>

<style>
  .find {
    justify-content: flex-start;
    gap: var(--space-2);
  }
</style>
