<script lang="ts">
  /** "Spiegelung" (Design-Konzept 20b): its axis, what follows what, and how to end it. */
  import Button from '../../lib/components/Button.svelte';
  import Card from '../../lib/components/Card.svelte';
  import ScrollArea from '../../lib/components/ScrollArea.svelte';
  import { isHalf, sideOf } from '../../lib/sketch/mirror';
  import type { Mirror } from '../../lib/sketch/pattern';
  import { sketch } from '../../lib/sketch/sketch.svelte';
  import { m } from '../../lib/i18n/i18n.svelte';

  let { p }: { p: Mirror } = $props();

  const t = $derived(m().draw.sketch.mirror);
  const con = $derived(m().draw.sketch.con);
</script>

<Card title={t.title}>
  <ScrollArea>
    <!-- A half is closed by its counterpart: the axis runs through both ends, there is nothing to choose. -->
    {#if !isHalf(sketch.s, p)}
      <h3>{t.axis}</h3>
      <div class="seg" role="group" aria-label={t.axis}>
        <button type="button" class:sel={p.axis === 'v'} aria-pressed={p.axis === 'v'} onclick={() => sketch.setAxis(p.id, 'v')}>{con.vertical}</button>
        <button type="button" class:sel={p.axis === 'h'} aria-pressed={p.axis === 'h'} onclick={() => sketch.setAxis(p.id, 'h')}>{con.horizontal}</button>
        <button type="button" class:sel={typeof p.axis === 'number' || sketch.lineFor === p.id} aria-pressed={typeof p.axis === 'number'} onclick={() => (sketch.lineFor = p.id)}>{t.line}</button>
      </div>
    {/if}
    <p class="hint">{t.follows(sideOf(sketch.s, p))}</p>
    {#if sketch.message === 'conflict'}<p class="draw-why" role="status">{m().draw.sketch.conflict}</p>{/if}
    <Button onclick={() => sketch.endPattern(p.id, 'dissolve')}>{t.dissolve}</Button>
    <p class="hint">{t.dissolveHint}</p>
  </ScrollArea>
  <Button variant="quiet" onclick={() => sketch.dropMirror(p.id)}>{t.drop}</Button>
</Card>

<style>
  h3 {
    margin: 0;
    font-size: 13px;
    font-weight: 700;
    color: var(--text-muted);
  }
  .hint {
    margin: 0;
    color: var(--text-2);
    font-size: 14px;
    line-height: 1.4;
  }
</style>
