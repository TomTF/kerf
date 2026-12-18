<script lang="ts">
  import type { CutRating } from '../finish';

  /**
   * The cut edge in section, as "Wie war der Schnitt?" (Fertig) and "Schnitt nicht gut?" (cut
   * data) show it: metal grey, dross in the torch colour.
   */
  let { rating, width = 44, height = 24 }: { rating: CutRating; width?: number; height?: number } = $props();
</script>

<svg class="edge" {width} {height} viewBox="0 0 70 40" aria-hidden="true">
  {#if rating === 'good'}
    <rect class="metal" x="4" y="10" width="62" height="20" />
  {:else if rating === 'drossBelow'}
    <rect class="metal" x="4" y="6" width="62" height="16" />
    <path class="dross" d="M8 22c4 10 8 10 12 0c4 12 9 12 13 0c4 10 9 10 13 0c3 9 8 9 12 0" />
  {:else if rating === 'drossAbove'}
    <path class="dross" d="M8 18c4-10 8-10 12 0c4-9 9-9 13 0c4-10 9-10 13 0c3-8 8-8 12 0" />
    <rect class="metal" x="4" y="18" width="62" height="16" />
  {:else if rating === 'bevel'}
    <path class="metal" d="M4 8h40l12 26H4z" />
  {:else}
    <rect class="metal" x="4" y="12" width="62" height="18" />
    <path class="gap" d="M30 12h8v10h-8z" />
  {/if}
</svg>

<style>
  .edge {
    flex: none;
  }
  .metal {
    fill: var(--text-muted);
  }
  .dross {
    fill: var(--arc);
  }
  .gap {
    fill: var(--canvas);
  }
</style>
