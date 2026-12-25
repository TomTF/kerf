<script lang="ts">
  /** Onshape's picture of a document or Part Studio, loaded once it is seen; without one a quiet sign as large. */
  import { onshape } from '../../lib/onshape/onshape.svelte';
  import { whenSeen } from '../../lib/when-seen';

  let { address }: { address?: string | null } = $props();
  const shown = $derived(onshape.withPictures ? address : null);
  const url = $derived(onshape.pictures.url(shown));
</script>

<span class="pic" use:whenSeen={() => onshape.pictures.want(shown)}>
  {#if url}
    <img src={url} alt="" draggable="false" />
  {:else}
    <svg width="40" height="40" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 20 7.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9" /></svg>
  {/if}
</span>

<style>
  .pic {
    display: grid;
    place-items: center;
    height: 100%;
    min-width: 0;
  }
  img {
    width: 100%;
    height: 100%;
    min-height: 0;
    object-fit: contain;
    border-radius: var(--radius-s);
  }
  svg {
    max-height: 100%;
    fill: none;
    stroke: var(--rim);
    stroke-width: 1.4;
    stroke-linejoin: round;
  }
</style>
