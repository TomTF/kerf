<script lang="ts">
  /** The test strip: cut it, bend it, measure it. What was typed stays until its K factor is kept. */
  import Button from '../../lib/components/Button.svelte';
  import NumberField from '../../lib/components/NumberField.svelte';
  import { fmt } from '../../lib/cam/draw.svelte';
  import { plate } from '../../lib/cam/plate.svelte';
  import type { BentSheet } from '../../lib/cam/types';
  import { dataName, m } from '../../lib/i18n/i18n.svelte';
  import { num } from '../../lib/i18n/format';
  import { bending, possible, STRIP, stripLength, type FlatSize, type Strip } from '../../lib/models/bending.svelte';

  let { sheet, radius, k, onagain }: { sheet: BentSheet; radius: number; /** Measured; null: a side is missing. */ k: number | null; /** Puts one more strip on the sheet, once one was. */ onagain?: () => void } = $props();
  const t = $derived(m().models.bend.strip);
  const thick = $derived(sheet.thickness);
  const strip = $derived<Strip>(bending.strip(thick, radius) ?? { long: stripLength(thick, radius), a: null, b: null });
  const least = $derived(radius + thick);
  const set = (part: Partial<Strip>) => bending.setStrip(thick, radius, { ...strip, ...part });
  const now = $derived(bending.factor(thick, sheet.radii.find((r) => r.r === radius)!).k);
  const size = (s: FlatSize | null) => (s ? `${fmt(s.w)} × ${fmt(s.h)}` : '');
  const [was, will] = $derived(k !== null && possible(k) ? [size(bending.wouldBe(sheet, radius, now)), size(bending.wouldBe(sheet, radius, k))] : ['', '']);
</script>

<p class="say">{t.lead(dataName(plate.material), fmt(thick), fmt(radius))}</p>
<ol>
  <li>{t.cut(fmt(stripLength(thick, radius)), fmt(STRIP.wide))}</li>
  <li>{t.bend}</li>
  <li>{t.measure}</li>
</ol>
<NumberField label={t.long} value={strip.long} min={2 * least} max={1000} onchange={(long) => set({ long })} />
<div class="pair">
  <NumberField label={t.side('A')} value={strip.a ?? 0} none={strip.a === null} min={least} max={1000} onchange={(a) => set({ a })} />
  <NumberField label={t.side('B')} value={strip.b ?? 0} none={strip.b === null} min={least} max={1000} onchange={(b) => set({ b })} />
</div>
{#if k === null}
  <p class="say">{t.later}</p>
  {#if onagain}<div class="more"><Button variant="text" onclick={onagain}>{t.toSheet} ›</Button></div>{/if}
{:else if !possible(k)}<p class="warns" role="status">{t.impossible(num(k, 2), fmt(radius))}</p>
{:else}<p role="status"><b>K {num(k, 2)}</b> {t.instead(num(now, 2))} {was === will ? t.same : t.becomes(will, was)}</p>{/if}

<style>
  p,
  ol {
    margin: 0;
    font-size: 14px;
    line-height: 1.45;
    color: var(--text-2);
  }
  .say {
    color: var(--text-muted);
  }
  .warns {
    color: var(--warn);
  }
  ol {
    padding: 0;
    list-style: none;
    counter-reset: n;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }
  li {
    counter-increment: n;
    display: grid;
    grid-template-columns: 22px 1fr;
  }
  li::before {
    content: counter(n);
    font-weight: 700;
    color: var(--accent);
  }
  .more > :global(.btn) {
    margin: -8px 0;
    padding: 0;
  }
  .pair {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-2);
  }
</style>
