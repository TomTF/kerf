<script lang="ts">
  /** Beside the flat form of a bent sheet: its bends, the K factor, and how the bend lines are marked. All of it holds at once. */
  import BendList from '../../lib/components/BendList.svelte';
  import Button from '../../lib/components/Button.svelte';
  import NumberField from '../../lib/components/NumberField.svelte';
  import { fmt } from '../../lib/cam/draw.svelte';
  import { plate } from '../../lib/cam/plate.svelte';
  import type { BendMark, BentSheet, Cut } from '../../lib/cam/types';
  import { m } from '../../lib/i18n/i18n.svelte';
  import { num } from '../../lib/i18n/format';
  import { bending, K_MAX } from '../../lib/models/bending.svelte';
  import { ranges } from '../../lib/models/bent-info';
  import { sizeOf, thickness } from '../../lib/models/words';

  let { sheet, cut, onmeasure }: { sheet: BentSheet; cut: Cut; /** The test strip for the bends of this radius. */ onmeasure: (radius: number) => void } = $props();
  const t = $derived(m().models.bend);
  const marks = $derived<BendMark[]>(bending.canDot ? ['none', 'notches', 'dots'] : ['none', 'notches']);
  const thick = $derived(thickness([cut], plate.thickness));
  /** A press brake makes about the thickness. */
  const tight = $derived(sheet.radii.some((r) => r.sharp && r.r < 0.9 * sheet.thickness));
  const bare = $derived(bending.mark === 'none' ? [] : (cut.bent?.bends ?? []).flatMap((b, i) => (b.marked ? [] : [i + 1])));
</script>

<div class="facts">
  <p>{t.blank(sizeOf(cut))}{#if thick && !thick.wrong}, {thick.text}{/if}</p>
  {#if thick?.wrong}<p class="warns">{thick.text}</p>{/if}
  {#if cut.bent}<BendList info={cut.bent} />{:else}<p class="warns">{t.overlap}</p>{/if}
  {#if tight}<p class="warns">{t.tight}</p>{/if}
</div>
<div class="factors">
  {#each sheet.radii as r (r.r)}
    {@const f = bending.factor(sheet.thickness, r)}
    <div>
      <NumberField label={sheet.radii.length > 1 ? t.kFor(fmt(r.r)) : t.k} value={f.k} unit="" min={0} max={K_MAX} onchange={(k) => bending.setFactor(sheet.thickness, r.r, k, 'typed')} />
      <div class="under">
        <span>{t.from[f.from](num(r.k, 2))}</span>
        <Button variant="text" onclick={() => onmeasure(r.r)}>{bending.strip(sheet.thickness, r.r) ? t.goOn : f.from === 'measured' ? t.again : t.measure} ›</Button>
      </div>
    </div>
  {/each}
</div>
<div class="marks">
  <h3>{t.marks}</h3>
  <div class="seg" role="group" aria-label={t.marks}>
    {#each marks as x (x)}
      <button type="button" class:sel={bending.mark === x} aria-pressed={bending.mark === x} onclick={() => bending.setMark(x)}>{t.mark[x]}</button>
    {/each}
  </div>
  {#if bare.length}<p class="say">{t.noRoom(ranges(bare), bending.mark === 'dots')}</p>{/if}
</div>

<style>
  .facts,
  .factors,
  .marks {
    display: flex;
    flex-direction: column;
  }
  .factors {
    gap: var(--space-2);
  }
  .marks {
    gap: 6px;
  }
  p {
    margin: 0;
    font-size: 14px;
    line-height: 1.45;
    color: var(--text-2);
  }
  p.warns {
    color: var(--warn);
  }
  .under {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    font-size: 14px;
    color: var(--text-muted);
  }
  /* A full target, but no more room than its line. */
  .under > :global(.btn) {
    flex: none;
    margin: -6px 0;
    padding: 0;
  }
  p.say {
    color: var(--text-muted);
  }
  h3 {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
    color: var(--text-muted);
  }
</style>
