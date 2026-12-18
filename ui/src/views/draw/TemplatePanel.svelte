<script lang="ts">
  import AddBar from '../../lib/components/AddBar.svelte';
  import Button from '../../lib/components/Button.svelte';
  import Card from '../../lib/components/Card.svelte';
  import NumberField from '../../lib/components/NumberField.svelte';
  import SaveChoice from '../../lib/components/SaveChoice.svelte';
  import TextField from '../../lib/components/TextField.svelte';
  import { TEMPLATES, templateInfo, templateSize } from '../../lib/cam/catalog';
  import { current, drafts, placedNote, showPlaced } from '../../lib/cam/draw.svelte';
  import { notice } from '../../lib/notice.svelte';
  import { shapeView } from '../../lib/cam/layout';
  import { keepParts, question, type Piece, type Question } from '../../lib/cam/keep';
  import { plate } from '../../lib/cam/plate.svelte';
  import type { Template, TemplateKind } from '../../lib/cam/types';
  import { cam } from '../../lib/cam/wasm';
  import { m } from '../../lib/i18n/i18n.svelte';

  let { onopensheet }: { onopensheet: () => void } = $props();

  const info = $derived(templateInfo(current.kind));
  const template = $derived(drafts[current.kind] ?? info.start);
  const problem = $derived(plate.ready ? plate.check(template) : null);
  const shape = $derived(plate.ready && !problem ? cam.shape(template) : null);
  const preview = $derived(shape ? view(template) : null);
  /** The last drawable state of this template, shown dimmed while the numbers do not make a part. */
  let lastGood = $state<{ d: string; box: string } | null>(null);
  let lastKind = current.kind;
  $effect(() => {
    const changed = current.kind !== lastKind;
    lastKind = current.kind;
    if (preview || changed) lastGood = preview;
  });

  function set(key: string, v: number) {
    drafts[current.kind] = { ...template, [key]: v } as Template;
  }

  function pick(kind: TemplateKind) {
    current.kind = kind;
    current.name = '';
  }

  function add() {
    if (!shape) return;
    const missing = plate.add(template, current.name || info.name, current.count);
    showPlaced(placedNote(current.count - missing, current.count), missing === 0, onopensheet);
  }

  /** Outline for an SVG with Y up; null while the numbers do not make a part. */
  function view(t: Template): { d: string; box: string } | null {
    return plate.check(t) ? null : shapeView(cam.shape(t));
  }

  /** Saving asks first when an entry with this name exists. */
  let asking = $state<Question | null>(null);
  const pieces = (): Piece[] => [{ name: (current.name || info.name).trim(), template: $state.snapshot(template) }];
  $effect(() => {
    void template;
    void current.name;
    asking = null;
  });

  function keep() {
    if (!shape) return;
    asking = question(pieces(), null);
    if (!asking) save('replace');
  }

  function save(how: 'replace' | 'new') {
    const r = keepParts(pieces(), asking, how);
    asking = null;
    notice.show(r.text, null, r.ok ? 'info' : 'warn');
    if (r.item) current.name = r.item.name;
  }
</script>

<div class="draw-grid">
  <Card title={m().draw.templates.title}>
    <div class="tiles">
      {#each TEMPLATES as t (t.kind)}
        {@const v = plate.ready ? (view(drafts[t.kind] ?? t.start) ?? view(t.start)) : null}
        {@const on = t.kind === current.kind}
        <button type="button" class="tile" class:sel={on} aria-pressed={on} onclick={() => pick(t.kind)}>
          {#if v}
            <svg viewBox={v.box} aria-hidden="true"><path d={v.d} transform="scale(1 -1)" /></svg>
          {/if}
          <!-- A soft hyphen lets a long word break inside a narrow tile instead of touching its edges. -->
          <span>{t.name.replace(/(blech|platte)$/, '\u00ad$1')}</span>
        </button>
      {/each}
    </div>
  </Card>

  <section class="draw-preview" aria-label={m().draw.preview(info.name)}>
    {#if shape && preview}
      <svg viewBox={preview.box} role="img" aria-label="{info.name} {templateSize(template)} mm"><path d={preview.d} transform="scale(1 -1)" /></svg>
      <p class="draw-size">{info.name} · {templateSize(template)} mm{shape.holes.length ? ` · ${m().draw.holes(shape.holes.length)}` : ''}</p>
    {:else if problem}
      {#if lastGood}
        <svg class="stale" viewBox={lastGood.box} aria-hidden="true"><path d={lastGood.d} transform="scale(1 -1)" /></svg>
      {:else}
        <p class="problem">{problem}</p>
      {/if}
    {:else}
      <p class="draw-size">{plate.loadError ?? m().cut.blocker.loading}</p>
    {/if}
  </section>

  <Card title={m().draw.templates.sizes}>
    <div class="draw-stack">
      {#each info.fields as f (current.kind + f.key)}
        <NumberField
          label={f.label}
          value={(template as unknown as Record<string, number>)[f.key] ?? 0}
          unit={f.int ? '' : 'mm'}
          min={f.min}
          max={f.max}
          int={f.int}
          onchange={(v) => set(f.key, v)}
        />
      {/each}
    </div>
    <AddBar>
      <TextField label={m().draw.name} bind:value={current.name} placeholder={info.name} />
      <NumberField label={m().draw.count} value={current.count} unit="" min={1} max={200} int onchange={(v) => (current.count = v)} />
      {#if problem}<p class="draw-why">{problem}</p>{/if}
      <Button variant="primary" size="l" disabled={!shape} onclick={add}>{m().draw.toSheet}</Button>
      {#if asking}
        <SaveChoice question={asking} onreplace={() => save('replace')} onnew={() => save('new')} oncancel={() => (asking = null)} />
      {:else}
        <Button disabled={!shape} onclick={keep}>{m().draw.saveToLibrary}</Button>
      {/if}
    </AddBar>
  </Card>
</div>

<style>
  .tiles {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-2);
  }
  .tile {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-1);
    padding: var(--space-2) var(--space-1);
    min-height: 96px;
    min-width: 0;
    text-align: center;
    hyphens: manual;
    background: var(--surface-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-m);
    color: var(--text-2);
    font: inherit;
    font-size: 13px;
    line-height: 1.25;
    cursor: pointer;
  }
  .tile.sel {
    border-color: var(--accent);
    background: var(--accent-bg);
    color: var(--text);
  }
  /* 44 px high: a tile with a two-line name ("Knoten-blech") keeps the height of the others. */
  .tile svg {
    width: 64px;
    height: 44px;
  }
  .tile path {
    fill: var(--surface-3);
    fill-rule: evenodd;
    stroke: currentColor;
    stroke-width: 1.5px;
    vector-effect: non-scaling-stroke;
  }
  .draw-preview svg {
    width: 100%;
    flex: 1;
    min-height: 0;
    max-height: 520px;
  }
  .draw-preview path {
    fill: var(--surface-3);
    fill-rule: evenodd;
    stroke: var(--text);
    stroke-width: 2px;
    vector-effect: non-scaling-stroke;
  }
  .draw-preview svg.stale {
    opacity: 0.3;
  }
  .problem {
    margin: 0;
    color: var(--warn);
    font-size: 16px;
    text-align: center;
  }
</style>
