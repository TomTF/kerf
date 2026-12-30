<script lang="ts">
  /** Zeichnen › Datei, to begin with: the places files come from, and what was opened last over all of them. */
  import Button from '../../lib/components/Button.svelte';
  import type { IconName } from '../../lib/components/Icon.svelte';
  import FilePicture from './FilePicture.svelte';
  import FileTile from './FileTile.svelte';
  import OnshapePicture from './OnshapePicture.svelte';
  import PlaceTile from './PlaceTile.svelte';
  import PlaceTrouble from './PlaceTrouble.svelte';
  import { drawing } from '../../lib/cam/file.svelte';
  import { lands } from '../../lib/lands';
  import { m } from '../../lib/i18n/i18n.svelte';
  import { model } from '../../lib/models/parts.svelte';
  import { nav } from '../../lib/nav.svelte';
  import { called } from '../../lib/onshape/link';
  import { onshape } from '../../lib/onshape/onshape.svelte';
  import { nameIn } from '../../lib/places/path';
  import { places, type Place } from '../../lib/places/places.svelte';
  import { day } from '../../lib/places/words';

  let { error }: { /** Why the last file could not be read. */ error: string | null } = $props();
  const t = $derived(m().places);
  const SHOWN = 10;
  void places.look();

  const icons: Record<Place['kind'], IconName> = { pc: 'pc', onedrive: 'cloud', google: 'cloud', ftp: 'server' };
  const note = (p: Place) => places.lastFolder(p) ?? (p.kind === 'pc' ? t.pcAll : p.kind === 'ftp' ? t.onserver : t.cloudFolder);

  /** Chosen in the window of Windows, so no place knows it: what is open can still be gone back to. */
  const open = $derived.by(() => {
    if (model.from?.kind === 'file' && !model.from.from) return { name: model.from.name, run: () => ((places.view = null), (model.open = true)) };
    if (drawing.result && !drawing.from && !(onshape.origin && onshape.mending === drawing.source)) return { name: drawing.file ?? m().draw.file.defaultName, run: () => (places.view = null) };
    return null;
  });
  const bare = (name: string) => name.replace(/\.(dxf|svg|step|stp|p21)$/i, '');
  const recent = $derived(
    [
      ...places.recent.map((r) => ({ key: `${r.ftp}|${r.path}`, opened: r.opened, name: bare(nameIn(r.path)), place: r.label, file: r, studio: null })),
      ...onshape.recent.map((r) => ({ key: `${r.document}${r.at.id}${r.tab}`, opened: r.opened, name: called(r), place: m().onshape.app, file: null, studio: r })),
    ]
      .sort((a, b) => b.opened - a.opened)
      .slice(0, open ? SHOWN - 1 : SHOWN),
  );
  /** What could be added, as long as nothing was. */
  const more = $derived.by(() => {
    if (places.servers.length || onshape.hint) return [];
    const has = (k: Place['kind']) => places.clouds.some((c) => c.kind === k);
    return [...(has('onedrive') ? [] : ['OneDrive']), ...(has('google') ? [] : ['Google Drive']), 'FTP-Server', ...(onshape.available ? [m().onshape.app] : [])].map((n) => (n === 'FTP-Server' ? t.onserver : n));
  });
  function add() {
    nav.interface = null;
    nav.settings = 'interfaces';
  }
</script>

<section class="places" aria-label={t.title}>
  {#if error}<p class="draw-why">{error}</p>{/if}
  <PlaceTrouble />
  <div class="lists">
    <div class="group"><h3 use:lands>{t.title}</h3><Button variant="text" onclick={add}>{t.add} ›</Button></div>
    <ul>
      {#each places.all as p (p.id)}<PlaceTile icon={icons[p.kind]} name={p.name} note={note(p)} onclick={() => places.enter(p)} />{/each}
      {#if onshape.hint}<PlaceTile icon="cube" name={m().onshape.app} note={onshape.refused ? m().onshape.newKeyShort : (onshape.recent[0]?.title ?? m().onshape.documents)} warns={onshape.refused !== null} onclick={() => onshape.show()} />{/if}
    </ul>
    {#if open || recent.length}
      <div class="group"><h3>{t.recent}</h3></div>
      <ul>
        {#if open}<FileTile name={open.name} note={t.stillOpen} onclick={open.run}>{#snippet picture()}<span class="stays" aria-hidden="true">{t.stillOpen}</span>{/snippet}</FileTile>{/if}
        {#each recent as r (r.key)}
          <FileTile name={r.name} note={t.from(r.place, day(r.opened, true))} onclick={() => (r.file ? places.openAgain(r.file) : onshape.get(r.studio!))}>
            {#snippet picture()}
              {#if r.file}<FilePicture at={{ ftp: r.file.ftp, path: r.file.path }} item={{ name: nameIn(r.file.path), size: r.file.size, modified: r.file.modified, cloud: false }} kept />{:else}<OnshapePicture address={r.studio!.picture} />{/if}
            {/snippet}
          </FileTile>
        {/each}
      </ul>
    {/if}
    <p class="quiet-note">{t.formats}</p>
    {#if more.length}<p class="say">{t.more(more)}</p>{/if}
  </div>
</section>

<style>
  .stays {
    display: grid;
    place-items: center;
    height: 100%;
    font-weight: 600;
    color: var(--text-muted);
  }
</style>
