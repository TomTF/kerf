<script lang="ts">
  /** A corner between two lines (Design-Konzept 20b): sharp, round or slanted. */
  import Button from '../../lib/components/Button.svelte';
  import Card from '../../lib/components/Card.svelte';
  import ScrollArea from '../../lib/components/ScrollArea.svelte';
  import NumberField from '../../lib/components/NumberField.svelte';
  import { fmt } from '../../lib/cam/draw.svelte';
  import { cornerOf, fits, likeCorners } from '../../lib/sketch/corners';
  import { sketch } from '../../lib/sketch/sketch.svelte';
  import { m } from '../../lib/i18n/i18n.svelte';

  let { p }: { p: number } = $props();

  const t = $derived(m().draw.sketch.joint);
  const c = $derived(cornerOf(sketch.s, p));
  const room = $derived(fits(sketch.s).get(p)?.k ?? 1);
  const like = $derived(likeCorners(sketch.s, p));
  /** Some of them look different so far. */
  const others = $derived(like.all.some((q) => q !== p && (cornerOf(sketch.s, q)?.kind !== c?.kind || cornerOf(sketch.s, q)?.v !== c?.v)));

  let field: NumberField | undefined = $state();
  /** Its size was tapped in the drawing. */
  export function open() {
    field?.open();
  }
</script>

<Card title={t.title}>
  <ScrollArea>
    <div class="seg" role="group" aria-label={t.title}>
      <button type="button" class:sel={!c} aria-pressed={!c} onclick={() => sketch.setJoint(null)}>{t.kind.sharp}</button>
      <button type="button" class:sel={c?.kind === 'round'} aria-pressed={c?.kind === 'round'} onclick={() => c?.kind !== 'round' && sketch.setJoint('round')}>{t.kind.round}</button>
      <button type="button" class:sel={c?.kind === 'cut'} aria-pressed={c?.kind === 'cut'} onclick={() => c?.kind !== 'cut' && sketch.setJoint('cut')}>{t.kind.cut}</button>
    </div>
    {#if c}
      <NumberField bind:this={field} label={c.kind === 'round' ? m().draw.sketch.radius : t.width} value={c.v} min={0.1} max={2500} onchange={(v) => sketch.setJoint(c.kind, v)} />
      {#if room < 1 - 1e-6}<p class="draw-why" role="status">{t.tight(fmt(Math.floor(c.v * room * 10) / 10))}</p>{/if}
    {/if}
    {#if others}<Button onclick={() => sketch.sameJoints()}>{t.same(like.outer)}</Button>{/if}
    {#if c}<p class="hint">{t.keeps}</p>{/if}
  </ScrollArea>
</Card>

<style>
  .hint {
    margin: 0;
    color: var(--text-2);
    font-size: 14px;
    line-height: 1.4;
  }
</style>
