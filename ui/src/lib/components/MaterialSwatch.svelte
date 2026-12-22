<script lang="ts">
  /**
   * The sheet in cross-section (Schneiden › Material): a bar as thick as the sheet, on a fixed
   * scale, so 1 mm and 10 mm look different at a glance. The material shows in brightness and
   * surface (Nutzer 21.12.): steel dark and plain, stainless mid grey and brushed (fine lines along
   * the top), aluminium nearly white and plain. Colour stays out: blue and amber keep their meaning.
   */
  let { material, thickness }: { material: string; thickness: number } = $props();

  const W = 72;
  const H = 44;
  /** 2.5 px per mm, at least 3 px; 11 mm and more fill the height. */
  const bar = $derived(Math.max(3, Math.min(H - 16, thickness * 2.5)));
  const shade = $derived(material === 'Edelstahl' ? 'stainless' : material === 'Aluminium' ? 'alu' : 'steel');
  /** Depth of the top surface: deep enough to show the brushed lines of stainless. */
  const D = 12;
  const top = $derived(H - 2 - bar);
</script>

<svg class="swatch {shade}" viewBox="0 0 {W} {H}" width={W} height={H} aria-hidden="true">
  <!-- The cut face in front, the top surface as a slanted band behind it: reads as a sheet. -->
  <polygon class="topface" points="2,{top} 14,{top - D} {W - 2},{top - D} {W - 14},{top}" />
  <rect class="face" x="2" y={top} width={W - 16} height={bar} />
  <polygon class="side" points="{W - 14},{top} {W - 2},{top - D} {W - 2},{top - D + bar} {W - 14},{top + bar}" />
  {#if shade === 'stainless'}
    <!-- Brushed: lines along the top surface. -->
    {#each [2.5, 5, 7.5, 10] as d (d)}
      <line class="brush" x1={2 + d} y1={top - d} x2={W - 14 + d} y2={top - d} />
    {/each}
  {/if}
</svg>

<style>
  .swatch {
    flex: none;
    display: block;
  }
  .face {
    stroke: var(--swatch-rim);
    stroke-width: 1;
  }
  .topface,
  .side {
    stroke: var(--swatch-rim);
    stroke-width: 1;
  }
  .steel .face {
    fill: #565e69;
  }
  .steel .topface {
    fill: #3c434c;
  }
  .steel .side {
    fill: #4a515b;
  }
  .stainless .face {
    fill: #9aa4b0;
  }
  .stainless .topface {
    fill: #7d8793;
  }
  .stainless .side {
    fill: #8b95a1;
  }
  .brush {
    stroke: #c9d0d8;
    stroke-width: 1;
  }
  .alu .face {
    fill: #eef0f2;
  }
  .alu .topface {
    fill: #d3d7dc;
  }
  .alu .side {
    fill: #e1e4e8;
  }
</style>
