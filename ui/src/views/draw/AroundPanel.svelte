<script lang="ts">
  /** "Rundum größer oder kleiner" (Design-Konzept 20b): the drawing shows the new outline in blue until "Übernehmen". */
  import Card from '../../lib/components/Card.svelte';
  import ScrollArea from '../../lib/components/ScrollArea.svelte';
  import NumberField from '../../lib/components/NumberField.svelte';
  import TrialFoot from './TrialFoot.svelte';
  import { fmt } from '../../lib/cam/draw.svelte';
  import { furthest } from '../../lib/sketch/around';
  import { sketch } from '../../lib/sketch/sketch.svelte';
  import type { Trial } from '../../lib/sketch/trial';
  import { m } from '../../lib/i18n/i18n.svelte';

  let { t: at }: { t: Extract<Trial, { kind: 'around' }> } = $props();

  const t = $derived(m().draw.sketch.around);
  const set = (to: Partial<typeof at>) => (sketch.trial = { ...at, ...to });
  /** How far it can go, worked out only when it went too far. */
  const max = $derived(sketch.draft ? null : furthest(sketch.s, at.of, at.dir));
</script>

<Card title={t.title}>
  <ScrollArea>
    <div class="seg" role="group" aria-label={t.title}>
      <button type="button" class:sel={at.dir > 0} aria-pressed={at.dir > 0} onclick={() => set({ dir: 1 })}>{t.bigger}</button>
      <button type="button" class:sel={at.dir < 0} aria-pressed={at.dir < 0} onclick={() => set({ dir: -1 })}>{t.smaller}</button>
    </div>
    <NumberField label={t.by} value={at.d} min={0.1} max={1000} onchange={(d) => set({ d })} />
    {#if max !== null}<p class="draw-why" role="status">{max >= 0.1 ? t.upTo(fmt(max)) : t.never}</p>{/if}
    <h3>{t.gives}</h3>
    <div class="seg" role="group" aria-label={t.gives}>
      <button type="button" class:sel={at.as === 'frame'} aria-pressed={at.as === 'frame'} onclick={() => set({ as: 'frame' })}>{t.frame}</button>
      <button type="button" class:sel={at.as === 'part'} aria-pressed={at.as === 'part'} onclick={() => set({ as: 'part' })}>{t.part}</button>
    </div>
    {#if sketch.draft}<p class="hint">{t.hint(fmt(at.d), at.dir < 0)}</p>{/if}
  </ScrollArea>
</Card>
<TrialFoot ready={!!sketch.draft} />

<style>
  h3 {
    margin: var(--space-1) 0 0;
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
