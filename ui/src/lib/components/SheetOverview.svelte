<script lang="ts">
  import type { Box } from '../job/program';

  /**
   * The small overview of a zoomed sheet picture (11.4), top right: the whole sheet with the frame
   * of what the picture shows. Large and medium pictures only.
   */
  let { sheet, area, label }: { sheet: { w: number; h: number }; area: Box; label: string } = $props();

  const BOX = 72;
  const k = $derived(BOX / Math.max(sheet.w, sheet.h, 1));
  const w = $derived(sheet.w * k);
  const h = $derived(sheet.h * k);
</script>

<svg class="overview" width={w + 4} height={h + 4} viewBox="-2 -2 {w + 4} {h + 4}" role="img" aria-label={label}>
  <rect class="sheet" x="0" y="0" width={w} height={h} />
  <rect class="frame" x={area.minX * k} y={(sheet.h - area.maxY) * k} width={(area.maxX - area.minX) * k} height={(area.maxY - area.minY) * k} />
</svg>

<style>
  .overview {
    display: block;
    border-radius: var(--radius-s);
    background: color-mix(in srgb, var(--canvas) 85%, transparent);
    pointer-events: none;
  }
  .sheet {
    fill: var(--surface);
    stroke: var(--text-muted);
    stroke-width: 1;
  }
  .frame {
    fill: color-mix(in srgb, var(--accent) 25%, transparent);
    stroke: var(--accent);
    stroke-width: 1.5;
  }
</style>
