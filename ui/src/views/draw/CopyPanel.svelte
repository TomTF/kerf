<script lang="ts">
  /**
   * Z3d: a copy of a pattern is tapped. Copies carry no sizes: the panel leads to the first hole,
   * and leaving this copy out is a button here, never a bare tap.
   */
  import Button from '../../lib/components/Button.svelte';
  import Card from '../../lib/components/Card.svelte';
  import type { Pattern } from '../../lib/sketch/model';
  import { total } from '../../lib/sketch/pattern';
  import { patternLine } from '../../lib/sketch/pattern-text';
  import { sketch } from '../../lib/sketch/sketch.svelte';
  import { m } from '../../lib/i18n/i18n.svelte';

  let { p, index }: { p: Pattern; index: number } = $props();

  const t = $derived(m().draw.sketch.pattern);
  const left = $derived(p.skip.includes(index));
</script>

<Card title={t.copyTitle(index + 1, total(p))}>
  {#snippet aside()}<span class="tag">{t.copyTag}</span>{/snippet}
  <p class="help">{t.copyHelp}</p>
  <Button onclick={() => sketch.toTemplate()}>{t.toFirst}</Button>
  <Button onclick={() => sketch.toggleSkip()}>{left ? t.keepThis : t.skipThis}</Button>
  <h3>{t.label}</h3>
  <button type="button" class="line" onclick={() => sketch.openPattern(p.id)}>
    <span>{patternLine(sketch.s, p)}</span>
    <span class="edit">{t.edit}</span>
  </button>
</Card>

<style>
  .tag {
    color: var(--text-muted);
    font-size: 13px;
  }
  .help {
    margin: 0;
    color: var(--text-2);
    font-size: 14px;
    line-height: 1.4;
  }
  h3 {
    margin: var(--space-2) 0 0;
    font-size: 13px;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--text-muted);
  }
  .line {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    min-height: var(--touch);
    padding: 0 var(--space-3);
    background: var(--bg);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-m);
    color: var(--text);
    font: inherit;
    font-weight: 700;
    text-align: left;
    cursor: pointer;
  }
  .edit {
    flex: none;
    color: var(--text-muted);
    font-weight: 600;
    font-size: 14px;
  }
</style>
