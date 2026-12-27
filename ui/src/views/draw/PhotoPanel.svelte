<script lang="ts">
  /** Zeichnen › Foto (Design-Konzept 20a): the way to a photo, the photo with the outline found, or why there is none. */
  import { onMount } from 'svelte';
  import Button from '../../lib/components/Button.svelte';
  import Icon from '../../lib/components/Icon.svelte';
  import ScrollArea from '../../lib/components/ScrollArea.svelte';
  import { pictureIn } from '../../lib/assist/photo';
  import { isTauri } from '../../lib/backend';
  import { m } from '../../lib/i18n/i18n.svelte';
  import { phone } from '../../lib/phone/phone.svelte';
  import { photo, type Unsure } from '../../lib/photo/photo.svelte';
  import { printSheets } from '../../lib/photo/print';
  import PhoneLink from './PhoneLink.svelte';
  import PhotoCanvas from './PhotoCanvas.svelte';
  import PhotoLarge from './PhotoLarge.svelte';
  import PhotoSide from './PhotoSide.svelte';
  import PhotoStart from './PhotoStart.svelte';

  const t = $derived(m().photo);
  let fileInput: HTMLInputElement | undefined = $state();
  let over = $state(false);
  /** The unsure place shown large. */
  let zoom = $state.raw<Unsure | null>(null);
  $effect(() => {
    void photo.part;
    zoom = null;
  });

  function take(files: FileList | null | undefined): boolean {
    const f = pictureIn(files);
    if (f) {
      phone.open = false;
      void photo.take(f);
    }
    return !!f;
  }
  const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
  const showPhone = () => (phone.open = true);

  onMount(() => {
    photo.watch(true);
    return () => {
      photo.watch(false);
      phone.open = false;
    };
  });

  const said = $derived.by(() => {
    if (phone.open) return null;
    if (photo.phase === 'start') return photo.large ? t.big : null;
    if (photo.phase !== 'part') return null;
    if (photo.kind === null) return t.which;
    if (photo.mending) return photo.kind === 'drawing' ? (photo.spots.length ? t.lookGap(photo.spots.length) : t.lookLine) : photo.spots.length ? t.look : t.lookNone;
    if (photo.kind === 'drawing') return photo.half ? t.drawnEven : t.drawn;
    if (photo.open === 'thick') return t.found;
    if (photo.firm) return t.checked;
    return photo.kind === 'round' ? t.line : t.checkOne;
  });
  const failed = $derived(photo.phase !== 'failed' ? null : photo.why === 'file' ? t.noFile : photo.why === 'sheet' ? t.noSheet : t.noPartFound);
  /** Places to look at, once the thickness is known: before it they may still change. */
  const warns = $derived(photo.phase === 'part' && !photo.mending && photo.open === 'spots');
  const wavy = $derived(photo.phase === 'part' && photo.wavy && !photo.mending && !warns);
  /** Lines that go round nothing are left out: said, not done in silence. */
  const loose = $derived(photo.phase === 'part' && !photo.mending && !warns ? photo.loose.length : 0);
  const showing = $derived(photo.phase === 'part' && !phone.open);
</script>

<!-- Dropped anywhere in the window. -->
<svelte:window
  onpaste={(e) => take(e.clipboardData?.files) && e.preventDefault()}
  ondragover={(e) => {
    over = hasFiles(e);
    if (!over) return;
    e.preventDefault();
    e.dataTransfer!.dropEffect = 'copy';
  }}
  ondragleave={(e) => !e.relatedTarget && (over = false)}
  ondrop={(e) => {
    if (over && !take(e.dataTransfer?.files)) photo.refuse();
    over = false;
  }}
/>
<input
  bind:this={fileInput}
  type="file"
  accept="image/*"
  hidden
  aria-label={t.open}
  onchange={(e) => {
    const input = e.currentTarget;
    if (input.files?.length && !take(input.files)) photo.refuse();
    input.value = '';
  }}
/>

{#snippet ways(again = false)}
  {#if phone.available}
    <Button size="l" variant={again || photo.sheet !== null ? 'primary' : 'secondary'} onclick={showPhone}>{again ? t.newFromPhone : t.fromPhone}</Button>
  {/if}
  <Button size="l" variant={!phone.available && (again || photo.sheet !== null) ? 'primary' : 'secondary'} onclick={() => fileInput?.click()}>{t.open}</Button>
{/snippet}
{#snippet list(items: { lead: string; rest: string }[])}
  {#each items as i (i.lead)}<p><strong>{i.lead}</strong> {i.rest}</p>{/each}
{/snippet}

<div class="draw-grid side-foot photo">
  <section class="board">
    <div class="status" role="status">
      {#if photo.waiting && !phone.open}
        <div class="note">
          <p>{t.another}</p>
          <Button onclick={() => photo.useWaiting()}>{t.replace}</Button>
          <Button label={t.discard} onclick={() => (photo.waiting = null)}><Icon name="close" size={18} /></Button>
        </div>
      {:else if phone.open}
        <p class="hintline">{m().assist.phone.title}</p>
      {:else if failed}
        <div class="note warn"><p>{failed}</p></div>
      {:else if warns}
        <div class="note warn"><p>{photo.kind === 'drawing' ? t.closed(photo.left.length) : t.unsure(photo.left.length, photo.shadow)}</p></div>
      {:else if loose}
        <div class="note warn"><p>{t.loose(loose)}</p></div>
      {:else if wavy}
        <div class="note warn"><p>{t.wavy}</p></div>
      {:else if photo.phase === 'reading'}
        <p class="hintline">{t.reading}</p>
      {:else if said}
        <p class="hintline"><strong>{said.lead}</strong> {said.rest}</p>
      {:else}
        <p class="hintline">{t.what}</p>
      {/if}
    </div>
    <div class="stage" class:over>
      {#if showing}
        <PhotoCanvas {zoom} onspot={(s) => ((photo.mending = true), (zoom = s))} />
      {:else if photo.raw}
        <img src={photo.raw} alt={t.rawPicture} draggable="false" />
      {:else if photo.large}
        <PhotoLarge />
      {:else}
        <PhotoStart onprint={() => void printSheets([1])} />
      {/if}
      {#if phone.open}<PhoneLink />{/if}
    </div>
  </section>

  <div class="side">
    {#if showing}
      <PhotoSide bind:zoom />
    {:else if photo.phase === 'failed' && photo.why !== 'file'}
      <h2>{t.whyTitle}</h2>
      <ScrollArea>
        {@render list(photo.why === 'sheet' ? t.whySheet : t.whyPart)}
        <span class="text"><Button variant="text" onclick={() => void printSheets([1])}>{t.printSheet} ›</Button></span>
        <span class="text"><Button variant="text" onclick={() => photo.reset()}>‹ {t.back}</Button></span>
      </ScrollArea>
      <div class="foot">{@render ways(true)}</div>
    {:else if photo.large}
      <h2>{t.bigTitle}</h2>
      <ScrollArea>
        {@render list(t.bigHow)}
        <span class="text"><Button variant="text" onclick={() => void printSheets([1, 2, 3, 4])}>{t.printAll} ›</Button></span>
        <span class="text"><Button variant="text" onclick={() => (photo.large = false)}>‹ {t.back}</Button></span>
      </ScrollArea>
      <div class="foot">{@render ways()}</div>
    {:else}
      <h2>{t.title}</h2>
      {#if photo.phase !== 'reading'}{@render ways()}{/if}
      <p>{isTauri ? t.drop : t.dropDemo}</p>
      {#if photo.phase === 'reading'}<Button onclick={() => photo.reset()}>{m().common.cancel}</Button>{/if}
    {/if}
  </div>
</div>

<style>
  .photo {
    grid-template-columns: minmax(0, 1fr) var(--draw-side);
  }
  .board {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    min-width: 0;
    min-height: 0;
  }
  .status {
    flex: none;
    min-height: var(--touch);
    display: flex;
    align-items: center;
  }
  .hintline {
    margin: 0;
    padding: 0 var(--space-1);
    color: var(--text-2);
    font-size: 16px;
    line-height: 1.3;
  }
  .hintline strong {
    color: var(--text);
  }
  .note {
    flex: 1;
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-height: var(--touch);
    padding: 0 var(--space-4);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-m);
  }
  .note.warn {
    border-color: var(--warn);
  }
  .note p {
    flex: 1;
    margin: 0;
    color: var(--text);
    line-height: 1.3;
  }
  .note :global(.btn) {
    margin-right: calc(-1 * var(--space-3));
  }
  .note :global(.btn + .btn) {
    margin-left: var(--space-3);
  }
  .stage {
    position: relative;
    flex: 1;
    min-height: 0;
    display: flex;
    background: var(--canvas);
    border-radius: var(--radius-m);
  }
  .stage.over {
    outline: 2px dashed var(--accent);
    outline-offset: -2px;
  }
  img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    border-radius: var(--radius-m);
  }
  .side {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    min-height: 0;
    padding-top: var(--space-2);
  }
  h2 {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
    color: var(--text-muted);
  }
  .side p {
    margin: 0;
    color: var(--text-muted);
    font-size: 14px;
    line-height: 1.45;
  }
  .side strong {
    color: var(--text);
  }
  .text {
    margin-left: calc(-1 * var(--space-4));
  }
  .text + .text {
    margin-top: calc(-1 * var(--space-3));
  }
  .foot {
    flex: none;
    display: flex;
    flex-direction: column-reverse;
    gap: var(--space-2);
    margin-top: auto;
    padding-top: var(--space-3);
    border-top: 1px solid var(--border);
  }
  @media (max-width: 1100px) {
    .photo {
      --draw-side: 300px;
    }
  }
</style>
