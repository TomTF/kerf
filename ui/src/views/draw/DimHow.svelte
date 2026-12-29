<script lang="ts">
  /** "Bemaßen" with nothing chosen: its three ways, each with a small picture. */
  import Card from '../../lib/components/Card.svelte';
  import { m } from '../../lib/i18n/i18n.svelte';

  const t = $derived(m().draw.sketch);
  const PICTURES = [
    'M4 9v12M24 9v12M4 15h20M8 11l-4 4 4 4M20 11l4 4-4 4',
    'M12 19a4 4 0 1 1-8 0a4 4 0 0 1 8 0M24 8a3 3 0 1 1-6 0a3 3 0 0 1 6 0M11 16l7.5-6',
    'M4 20h5M19 20h5M4 16v8M24 16v8M14 4v8M10.5 8.5L14 12l3.5-3.5M12 20h4',
  ];
</script>

<Card title={t.tool.dim}>
  <ul>
    {#each t.dim.how as [what, gives], i (i)}
      <li>
        <svg viewBox="0 0 28 28" width="28" height="28" aria-hidden="true"><path d={PICTURES[i]} /></svg>
        <span><strong>{what}</strong>{gives}</span>
      </li>
    {/each}
  </ul>
</Card>

<style>
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }
  li {
    display: flex;
    gap: var(--space-3);
    font-size: 14px;
    line-height: 1.4;
    color: var(--text-2);
  }
  strong {
    display: block;
    font-size: 15px;
    font-weight: 600;
    color: var(--text);
  }
  svg {
    flex: none;
    fill: none;
    stroke: var(--text-2);
    stroke-width: 1.6;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
</style>
