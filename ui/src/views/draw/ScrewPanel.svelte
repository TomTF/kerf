<script lang="ts">
  /** "Loch für Schraube" (Design-Konzept 20b): the screw chosen, the hole gets its size; too small for plasma it can be marked instead. */
  import Card from '../../lib/components/Card.svelte';
  import ScrollArea from '../../lib/components/ScrollArea.svelte';
  import TrialFoot from './TrialFoot.svelte';
  import { fmt } from '../../lib/cam/draw.svelte';
  import { plate } from '../../lib/cam/plate.svelte';
  import { SCREWS, tooSmall } from '../../lib/sketch/screw';
  import { places } from '../../lib/sketch/sizes';
  import { sketch } from '../../lib/sketch/sketch.svelte';
  import { holeFor, type Trial } from '../../lib/sketch/trial';
  import { m } from '../../lib/i18n/i18n.svelte';

  let { t: at }: { t: Extract<Trial, { kind: 'screw' }> } = $props();

  const t = $derived(m().draw.sketch.screw);
  const set = (to: Partial<typeof at>) => (sketch.trial = { ...at, ...to });
  const d = $derived(holeFor(at));
  const n = $derived(places(sketch.s, at.id));
  const small = $derived(d !== null && !sketch.s.holes && tooSmall(d, plate.thickness));
  /** "Nur anzeichnen" goes with a hole too small to cut; for a larger one it is cut again. */
  const pick = (to: Partial<typeof at>) => {
    const next = holeFor({ ...at, ...to });
    set({ ...to, mark: next !== null && !sketch.s.holes && tooSmall(next, plate.thickness) });
  };
  const seen = (el: HTMLElement) => el.scrollIntoView({ block: 'nearest' });
</script>

<Card title={t.title}>
  <ScrollArea>
    <div class="seg" role="group" aria-label={t.title}>
      {#each ['through', 'thread'] as const as use (use)}
        <button type="button" class:sel={at.use === use} aria-pressed={at.use === use} onclick={() => pick({ use })}>{t.use[use]}</button>
      {/each}
    </div>
    <div class="screws">
      {#each SCREWS as s (s.m)}
        <button type="button" class:on={at.m === s.m} aria-pressed={at.m === s.m} onclick={() => pick({ m: s.m })}>M{s.m}</button>
      {/each}
    </div>
    {#if small}
      <!-- A choice is made for the operator here: it comes into view. -->
      <p class="draw-why">{t.small(fmt(plate.thickness))}</p>
      <div class="seg" role="group" aria-label={t.how} use:seen>
        <button type="button" class:sel={at.mark} aria-pressed={at.mark} onclick={() => set({ mark: true })}>{t.mark}</button>
        <button type="button" class:sel={!at.mark} aria-pressed={!at.mark} onclick={() => set({ mark: false })}>{t.cut}</button>
      </div>
    {/if}
    {#if at.m !== null && d !== null}<p class="hint" role="status">{t[at.use](at.m, fmt(d))}{n > 1 ? ` ${t.same(n)}` : ''}</p>{/if}
    {#if small && at.mark}<p class="hint">{t.markHint}</p>{/if}
  </ScrollArea>
</Card>
<TrialFoot ready={at.m !== null && !!sketch.draft} />

<style>
  .screws {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: var(--space-2);
  }
  .screws button {
    min-height: var(--touch);
    background: var(--surface-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-m);
    color: var(--text);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }
  .screws button.on {
    background: var(--accent-bg);
    border-color: var(--accent);
  }
  .hint {
    margin: 0;
    color: var(--text-2);
    font-size: 14px;
    line-height: 1.4;
  }
</style>
