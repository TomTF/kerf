<script lang="ts">
  /** The photo of a part, small in the side panel; a tap lays it large over the canvas and back. */
  import Icon from '../../lib/components/Icon.svelte';
  import { describe } from '../../lib/assist/describe.svelte';
  import type { Photo } from '../../lib/assist/photo';
  import { m } from '../../lib/i18n/i18n.svelte';

  let { photo, onremove }: { photo: Photo; /** It can still be left out. */ onremove?: () => void } = $props();
  const t = $derived(m().assist.photo);
</script>

<div class="box">
<button type="button" class="photo" aria-pressed={describe.large} aria-label={describe.large ? t.small : t.large} title={describe.large ? t.small : t.large} onclick={() => (describe.large = !describe.large)}>
  <img src={photo.url} alt={t.alt} draggable="false" />
</button>
{#if !describe.large}<span class="sign" aria-hidden="true"><Icon name="enlarge" size={16} /></span>{/if}
{#if onremove}
  <button type="button" class="remove" aria-label={t.remove} title={t.remove} onclick={onremove}><span><Icon name="close" size={18} /></span></button>
{/if}
</div>

<style>
  .box {
    flex: none;
    position: relative;
  }
  /* 48 px to tap, less to see: the photo shows as much as it can. */
  .remove {
    position: absolute;
    top: 0;
    right: 0;
    width: var(--touch);
    height: var(--touch);
    display: grid;
    place-items: center;
    padding: 0;
    background: none;
    border: none;
    color: var(--text);
    cursor: pointer;
  }
  .sign {
    position: absolute;
    right: 8px;
    bottom: 8px;
    pointer-events: none;
    color: var(--text);
  }
  .sign,
  .remove span {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    background: var(--bg);
    border: 1px solid var(--border-strong);
    border-radius: 50%;
  }
  .photo {
    display: block;
    width: 100%;
    height: clamp(88px, 14vh, 150px);
    padding: 0;
    background: var(--field);
    border: 1px solid var(--field-border);
    border-radius: var(--radius-m);
    overflow: hidden;
    cursor: zoom-in;
  }
  .photo[aria-pressed='true'] {
    border-color: var(--accent);
    cursor: zoom-out;
  }
  img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: contain;
  }
</style>
