<script lang="ts">
  /** The bends of a flat sheet in words, equal ones in one row, and how large the bent part is outside. */
  import { fmt } from '../cam/draw.svelte';
  import type { BentInfo } from '../cam/types';
  import { m } from '../i18n/i18n.svelte';
  import { groups, ranges } from '../models/bent-info';

  let { info }: { info: BentInfo } = $props();
  const t = $derived(m().models.bend);
  const list = $derived(groups(info));
  /** The two kinds of lines are only told apart where both are there. */
  const both = $derived(list.some((g) => g.up) && list.some((g) => !g.up));
  /** Bends whose radius is not from the model. */
  const sharp = $derived(info.bends.flatMap((b, i) => (b.sharp ? [i + 1] : [])));
  /** As the drawing is read: from the left, and from the top. */
  const legs = $derived([info.across.legs, [...info.up.legs].reverse()].filter((l) => l.length).map((l) => l.map(fmt).join(' · ')));
  const right = (deg: number) => Math.abs(deg - 90) < 0.05;
</script>

{#if legs.length}<p>{t.finished(legs, info.bends.some((b) => !right(b.angle)))}</p>{/if}
<ul>
  {#each list as g (g.numbers[0])}
    <li>
      <span class="no">{ranges(g.numbers)}{#if both}<svg viewBox="0 0 34 4" aria-hidden="true"><line class:down={!g.up} x1="0" y1="2" x2="34" y2="2" /></svg>{/if}</span>
      <span>{t.way(fmt(g.angle), g.up)}{#if !right(g.angle) && g.angle < 179.95}<br /><small>{t.between(fmt(180 - g.angle))}</small>{/if}</span>
      <span class="inner">{t.inner(fmt(g.radius))}</span>
    </li>
  {/each}
</ul>
{#if sharp.length}<p class="say">{t.sharp(sharp.length < info.bends.length ? ranges(sharp) : '')}</p>{/if}

<style>
  p {
    margin: 0;
    font-size: 14px;
    line-height: 1.45;
    color: var(--text-2);
  }
  p.say {
    color: var(--text-muted);
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  li {
    display: grid;
    grid-template-columns: minmax(24px, auto) minmax(0, 1fr) auto;
    gap: var(--space-2);
    align-items: baseline;
    padding: 3px 0;
    font-size: 14px;
    line-height: 1.4;
  }
  .no {
    max-width: 88px;
    font-weight: 600;
    color: var(--accent);
  }
  small {
    font-size: 13px;
    color: var(--text-muted);
  }
  .inner {
    white-space: nowrap;
    color: var(--text-muted);
  }
  svg {
    display: block;
    width: 34px;
    height: 4px;
    margin-top: 2px;
  }
  line {
    stroke: var(--accent);
    stroke-width: 1.5;
    stroke-dasharray: 7 5;
  }
  line.down {
    stroke-dasharray: 12 4 2 4;
  }
</style>
