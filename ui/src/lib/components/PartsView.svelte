<script lang="ts">
  /**
   * Parts at their places in a drawing (Y up), with a number badge per part when there is
   * more than one. Parts switched off are drawn dashed.
   */
  import { contourBox, shapePath } from '../cam/layout';
  import type { ImportedPart } from '../cam/types';

  let { parts, on, label, badges = true }: { parts: ImportedPart[]; on?: boolean[]; label: string; badges?: boolean } = $props();

  const v = $derived.by(() => {
    let b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    const items = parts.map((p, i) => {
      const box = contourBox(p.shape.outer);
      b = {
        minX: Math.min(b.minX, p.x),
        minY: Math.min(b.minY, p.y),
        maxX: Math.max(b.maxX, p.x + box.maxX),
        maxY: Math.max(b.maxY, p.y + box.maxY),
      };
      return { i, d: shapePath(p.shape), x: p.x, y: p.y, top: p.y + box.maxY };
    });
    if (items.length === 0) b = { minX: 0, minY: 0, maxX: 1, maxY: 1 };
    const size = Math.max(b.maxX - b.minX, b.maxY - b.minY, 1);
    const m = size * 0.09;
    return {
      items,
      box: `${b.minX - m} ${-b.maxY - m} ${b.maxX - b.minX + 2 * m} ${b.maxY - b.minY + 2 * m}`,
      font: size * 0.045,
    };
  });
</script>

<svg viewBox={v.box} role="img" aria-label={label}>
  {#each v.items as it (it.i)}
    <path class:off={on && !on[it.i]} d={it.d} transform="scale(1 -1) translate({it.x} {it.y})" />
  {/each}
  {#if badges && v.items.length > 1}
    {#each v.items as it (it.i)}
      <circle class="badge" cx={it.x - v.font * 0.4} cy={-it.top - v.font * 0.4} r={v.font * 0.75} />
      <text x={it.x - v.font * 0.4} y={-it.top - v.font * 0.4} font-size={v.font}>{it.i + 1}</text>
    {/each}
  {/if}
</svg>

<style>
  svg {
    width: 100%;
    flex: 1;
    min-height: 0;
    max-height: 520px;
  }
  path {
    fill: var(--surface-3);
    fill-rule: evenodd;
    stroke: var(--text);
    stroke-width: 2px;
    vector-effect: non-scaling-stroke;
  }
  path.off {
    fill: none;
    stroke: var(--text-muted);
    stroke-dasharray: 4 4;
  }
  .badge {
    fill: var(--accent-bg-strong);
  }
  text {
    fill: var(--text);
    text-anchor: middle;
    dominant-baseline: central;
    font-weight: 600;
  }
</style>
