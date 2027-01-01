<script lang="ts">
  /** Zeichnen › Datei: a folder of a place, the same for this computer, a cloud and a server. */
  import Button from '../../lib/components/Button.svelte';
  import Icon from '../../lib/components/Icon.svelte';
  import LinkState from '../../lib/components/LinkState.svelte';
  import FilePicture from './FilePicture.svelte';
  import FileTile from './FileTile.svelte';
  import PlaceHead from './PlaceHead.svelte';
  import PlaceTile from './PlaceTile.svelte';
  import PlaceTrouble from './PlaceTrouble.svelte';
  import { m } from '../../lib/i18n/i18n.svelte';
  import type { Item } from '../../lib/places/backend';
  import { join, nameIn } from '../../lib/places/path';
  import { lands } from '../../lib/lands';
  import { places } from '../../lib/places/places.svelte';
  import { day, others, size } from '../../lib/places/words';

  let { onwindow, error }: { /** The window of Windows to choose a file. */ onwindow: () => void; error: string | null } = $props();
  const t = $derived(m().places);
  /** So many tiles at once; a folder can hold thousands. */
  const STEP = 60;
  let shown = $state(STEP);
  $effect(() => {
    void places.path;
    void places.find;
    shown = STEP;
  });

  const p = $derived(places.place);
  const l = $derived(places.listing);
  const words = $derived(places.find.trim().toLowerCase().split(/\s+/).filter(Boolean));
  const hit = (name: string) => words.every((w) => name.toLowerCase().includes(w));
  const byName = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
  const folders = $derived((l?.folders ?? []).filter(hit).sort(byName));
  const files = $derived((l?.files ?? []).filter((f) => hit(f.name)).sort((a, b) => (places.sort === 'new' && (b.modified ?? 0) - (a.modified ?? 0)) || byName(a.name, b.name)));
  const rest = $derived(others(l?.others ?? {}));
  const empty = $derived(!!l && !l.folders.length && !l.files.length);
  /** The top of the place, or the folder of this computer it began with. */
  const top = $derived(places.crumbs.find((c) => !c.start));
  /** A server cannot search. */
  const searches = $derived(p?.ftp ? null : (top?.name ?? null));
  const here = $derived(places.recent.filter((r) => r.place === p?.id && (p?.root !== null || r.path.startsWith(places.path ?? ''))));

  let wide = $state(0);
  /** Two rows of folders, as wide as the window is. */
  const most = $derived(2 * Math.max(1, Math.floor((wide + 12) / 212)));
  const cut = $derived(!places.wide && !words.length && folders.length > most);

  /** Of a hit elsewhere its folder says more than its day. */
  const what = (i: Item & { folder?: string }) => [i.folder ? nameIn(i.folder) : i.modified === null ? '' : day(i.modified), i.cloud ? t.cloudOnly : size(i.size)].filter(Boolean).join(' · ');
  const drives = $derived(places.tops.filter((s) => s.kind === 'stick' || s.kind === 'drive'));
  const note = (s: { kind: string; path: string; name: string }) => (s.name ? `${t.tops[s.kind === 'stick' ? 'stick' : 'drive']} ${s.path.slice(0, 2)}` : '');
  let field = $state<HTMLInputElement>();
  function empties() {
    if (places.searching) places.stop();
    places.find = '';
    places.everywhere = null;
    field?.focus();
  }
  /** Hits of this folder stand above already. */
  const further = $derived((places.everywhere?.hits ?? []).filter((h) => h.folder !== l?.path));
  function cancel() {
    places.stop();
    if (!places.listing) places.back();
  }
</script>

{#snippet tiles(list: (Item & { folder?: string })[])}
  <ul>
    {#each list.slice(0, shown) as i (`${i.folder ?? ''}|${i.name}`)}
      {@const dir = i.folder ?? l!.path}
      <FileTile name={i.name} note={what(i)} onclick={() => places.openItem(dir, i)}>
        {#snippet picture()}<FilePicture at={{ ftp: p!.ftp, path: join(dir, i.name) }} item={i} />{/snippet}
      </FileTile>
    {/each}
  </ul>
  {#if list.length > shown}<div class="more"><Button variant="text" onclick={() => (shown += STEP)}>{t.moreFiles} ›</Button></div>{/if}
{/snippet}

<section class="places" aria-label={places.here}>
  <PlaceHead steps={places.crumbs.map((c) => ({ name: c.name, run: () => void places.go(c.start ? null : c.path) }))} onback={() => places.back()} onstart={() => places.start()}>
    {#snippet right()}
      {#if places.path === null}<Button variant="text" onclick={onwindow}>{t.byWindows} ›</Button>
      {:else if !places.trouble && l}<Button variant="text" onclick={() => places.busy || places.refresh()}>{t.refresh} ›</Button>{/if}
    {/snippet}
  </PlaceHead>
  {#if error}<p class="draw-why">{error}</p>{/if}
  <PlaceTrouble />

  {#if places.path === null}
    <div class="lists">
      <div class="group"><h3>{t.folders}</h3></div>
      <ul>{#each places.tops.filter((s) => s.kind !== 'stick' && s.kind !== 'drive') as s (s.path)}<PlaceTile icon="library" name={places.topName(s)} onclick={() => places.go(s.path)} />{/each}</ul>
      <div class="group"><h3>{t.drives}</h3></div>
      {#if drives.length}
        <ul>{#each drives as s (s.path)}<PlaceTile icon={s.kind === 'stick' ? 'stick' : 'server'} name={places.topName(s)} note={note(s)} onclick={() => places.go(s.path)} />{/each}</ul>
      {:else}<p class="quiet-note">{places.drives === null ? t.drivesWait : t.noDrives}</p>{/if}
    </div>
  {:else if places.trouble?.what === 'folder' && !l}
    {#if here.length}
      <div class="lists">
        <div class="group"><h3>{t.keptHere}</h3></div>
        <ul>
          {#each here as r (r.path)}
            <FileTile name={nameIn(r.path)} note={t.keptState(day(r.modified ?? r.opened, true))} onclick={() => places.openCopy(r, places.trouble!)}>
              {#snippet picture()}<FilePicture at={{ ftp: r.ftp, path: r.path }} item={{ name: nameIn(r.path), size: r.size, modified: r.modified, cloud: false }} kept />{/snippet}
            </FileTile>
          {/each}
        </ul>
        <p class="quiet-note">{t.keptNote}</p>
      </div>
    {/if}
  {:else if !l}
    {#if places.slow}<div class="wait" role="status"><LinkState text={t.reading} tone="busy" /><Button variant="text" onclick={cancel}>{m().common.cancel}</Button></div>{/if}
  {:else if empty}
    <div class="empty">
      <p class="large">{t.nothing}</p>
      <p class="say">{t.opens}{#if rest.n}{' '}{t.inside(rest.n, rest.kinds)}{/if}{#if rest.models}{' '}{t.asStep}{/if}</p>
    </div>
  {:else}
    <div class="find">
      <div class="box">
        <input bind:this={field} bind:value={places.find} onkeydown={(e) => e.key === 'Escape' && empties()} oninput={() => (places.everywhere = null)} aria-label={t.find} placeholder={t.find} spellcheck="false" autocomplete="off" />
        {#if places.find}<button type="button" class="clear" aria-label={t.clear} onclick={empties}><Icon name="close" size={20} /></button>{/if}
      </div>
      {#if !words.length && l.files.length > 1}
        <div class="seg" role="group" aria-label={t.sort}>
          {#each ['new', 'name'] as const as s (s)}<button type="button" class:sel={places.sort === s} aria-pressed={places.sort === s} onclick={() => (places.sort = s)}>{s === 'new' ? t.newest : t.byName}</button>{/each}
        </div>
      {/if}
    </div>
    <div class="lists" bind:clientWidth={wide}>
      {#if folders.length}
        <div class="group"><h3>{t.folders}</h3>{#if cut}<Button variant="text" onclick={() => (places.wide = true)}>{t.allFolders(folders.length)} ›</Button>{/if}</div>
        <ul>{#each cut ? folders.slice(0, most) : folders as f (f)}<PlaceTile icon="library" name={f} onclick={() => places.into(f)} />{/each}</ul>
      {/if}
      {#if files.length}
        <div class="group"><h3>{words.length ? t.hits(files.length) : t.files}</h3></div>
        {@render tiles(files)}
      {:else if words.length && !folders.length}
        <p class="say none">{t.noHits(places.find.trim())}</p>
      {/if}
      {#if words.length}
        {#if places.everywhere}
          {@const e = places.everywhere}
          <div class="group"><h3 use:lands>{further.length ? t.found(further.length, searches ?? '', files.length > 0) : t.foundNone(e.words, searches ?? '', files.length > 0)}</h3></div>
          {@render tiles(further)}
        {:else if places.searching}
          <div class="wait" role="status"><LinkState text={t.searching(searches ?? '')} tone="busy" /><Button variant="text" onclick={() => places.stop()}>{m().common.cancel}</Button></div>
        {:else if searches}
          <div class="more"><Button variant="text" onclick={() => places.everywhereSearch()}>{t.everywhere(searches)} ›</Button></div>
        {/if}
      {:else if rest.n}
        <p class="quiet-note">{t.others(rest.n, rest.kinds)}{#if rest.models}{' '}{t.asStep}{/if}</p>
      {/if}
    </div>
  {/if}
</section>

<style>
  .clear {
    position: absolute;
    right: 0;
    top: 0;
    width: var(--touch);
    height: var(--touch);
    display: grid;
    place-items: center;
    border: none;
    background: none;
    color: var(--text);
    cursor: pointer;
  }
  .find input {
    padding-right: var(--touch);
  }
  .find .seg {
    flex: none;
  }
  .find .seg button {
    padding: 0 var(--space-4);
    white-space: nowrap;
  }
  .none {
    padding: var(--space-3) 0;
  }
  .empty {
    flex: 1 1 auto;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-3);
    padding-bottom: 60px;
    text-align: center;
  }
  .large {
    margin: 0;
    font-size: 18px;
  }
</style>
