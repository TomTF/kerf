<script lang="ts">
  /** The picture of a file, made once it is seen; without one the kind of the file stands there. */
  import type { At, Item } from '../../lib/places/backend';
  import { places } from '../../lib/places/places.svelte';
  import { whenSeen } from '../../lib/when-seen';

  let { at, item, kept = false }: { at: At; item: Pick<Item, 'name' | 'size' | 'modified' | 'cloud'>; /** From the copy Kerf has. */ kept?: boolean } = $props();
  const p = $derived(places.pictures.of(at, item));
  const kind = $derived(/\.(\w+)$/.exec(item.name)?.[1]?.toUpperCase().replace(/^(STP|P21)$/, 'STEP') ?? '');
</script>

<span class="pic" use:whenSeen={() => places.pictures.want(at, item, kept)}>
  {#if typeof p === 'string'}
    <img src={p} alt="" draggable="false" />
  {:else if p}
    <svg viewBox={p.box} aria-hidden="true">
      <g transform="scale(1 -1)"><path d={p.shapes} />{#if p.lines}<path class="line" d={p.lines} />{/if}</g>
    </svg>
  {:else}
    <span class="kind" aria-hidden="true">{kind}</span>
  {/if}
</span>

<style>
  .pic {
    display: grid;
    place-items: center;
    height: 100%;
    min-width: 0;
  }
  img,
  svg {
    display: block;
    width: 100%;
    height: 100%;
    min-height: 0;
    object-fit: contain;
  }
  path {
    fill: var(--sheet);
    fill-rule: evenodd;
    stroke: var(--text-2);
    stroke-width: 1.5;
    vector-effect: non-scaling-stroke;
  }
  path.line {
    fill: none;
  }
  .kind {
    font-weight: 600;
    letter-spacing: 0.04em;
    color: var(--text-muted);
  }
</style>
