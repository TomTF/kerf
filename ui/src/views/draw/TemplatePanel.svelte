<script lang="ts">
  import AddBar from '../../lib/components/AddBar.svelte';
  import Button from '../../lib/components/Button.svelte';
  import Card from '../../lib/components/Card.svelte';
  import NumberField from '../../lib/components/NumberField.svelte';
  import TextField from '../../lib/components/TextField.svelte';
  import { TEMPLATES, templateInfo, templateSize } from '../../lib/cam/catalog';
  import { current, drafts, placedNote } from '../../lib/cam/draw.svelte';
  import { shapeView } from '../../lib/cam/layout';
  import { library } from '../../lib/cam/library.svelte';
  import { plate } from '../../lib/cam/plate.svelte';
  import type { Template, TemplateKind } from '../../lib/cam/types';
  import { cam } from '../../lib/cam/wasm';

  let { onopensheet }: { onopensheet: () => void } = $props();

  const info = $derived(templateInfo(current.kind));
  const template = $derived(drafts[current.kind] ?? info.start);
  const problem = $derived(plate.ready ? plate.check(template) : null);
  const shape = $derived(plate.ready && !problem ? cam.shape(template) : null);
  let added = $state<string | null>(null);
  let kept = $state<string | null>(null);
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
    added = null;
    kept = null;
  }

  function pick(kind: TemplateKind) {
    current.kind = kind;
    current.name = '';
    added = null;
    kept = null;
  }

  function add() {
    if (!shape) return;
    const missing = plate.add(template, current.name || info.name, current.count);
    kept = null;
    added = placedNote(current.count - missing, current.count);
  }

  /** Outline for an SVG with Y up; null while the numbers do not make a part. */
  function view(t: Template): { d: string; box: string } | null {
    return plate.check(t) ? null : shapeView(cam.shape(t));
  }

  function keep() {
    if (!shape) return;
    const name = (current.name || info.name).trim();
    added = null;
    kept = library.save(name, $state.snapshot(template)) ? `„${name}“ in der Bibliothek ersetzt.` : `„${name}“ in der Bibliothek gespeichert.`;
  }
</script>

<div class="draw-grid">
  <Card title="Vorlagen">
    <div class="tiles">
      {#each TEMPLATES as t (t.kind)}
        {@const v = plate.ready ? (view(drafts[t.kind] ?? t.start) ?? view(t.start)) : null}
        {@const on = t.kind === current.kind}
        <button type="button" class="tile" class:sel={on} aria-pressed={on} onclick={() => pick(t.kind)}>
          {#if v}
            <svg viewBox={v.box} aria-hidden="true"><path d={v.d} transform="scale(1 -1)" /></svg>
          {/if}
          <span>{t.name}</span>
        </button>
      {/each}
    </div>
  </Card>

  <section class="draw-preview" aria-label="Vorschau {info.name}">
    {#if shape && preview}
      <svg viewBox={preview.box} role="img" aria-label="{info.name} {templateSize(template)} mm"><path d={preview.d} transform="scale(1 -1)" /></svg>
      <p class="draw-size">{info.name} · {templateSize(template)} mm{shape.holes.length ? ` · ${shape.holes.length} ${shape.holes.length === 1 ? 'Loch' : 'Löcher'}` : ''}</p>
    {:else if problem}
      {#if lastGood}
        <svg class="stale" viewBox={lastGood.box} aria-hidden="true"><path d={lastGood.d} transform="scale(1 -1)" /></svg>
      {:else}
        <p class="problem">{problem}</p>
      {/if}
    {:else}
      <p class="draw-size">{plate.loadError ?? 'CAM-Kern lädt …'}</p>
    {/if}
  </section>

  <Card title="Abmessungen">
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
    <AddBar {added} {kept} {onopensheet}>
      <TextField label="Name" bind:value={current.name} placeholder={info.name} />
      <NumberField label="Anzahl" value={current.count} unit="" min={1} max={200} int onchange={(v) => (current.count = v)} />
      {#if problem}<p class="draw-why">{problem}</p>{/if}
      <Button variant="primary" size="l" disabled={!shape} onclick={add}>Auf die Tafel</Button>
      <Button disabled={!shape} onclick={keep}>In Bibliothek speichern</Button>
    </AddBar>
  </Card>
</div>

<style>
  .tiles {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-2);
  }
  .tile {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-1);
    padding: var(--space-2);
    min-height: 96px;
    background: var(--surface-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-m);
    color: var(--text-2);
    font: inherit;
    font-size: 14px;
    cursor: pointer;
  }
  .tile.sel {
    border-color: var(--accent);
    background: var(--accent-bg);
    color: var(--text);
  }
  .tile svg {
    width: 64px;
    height: 52px;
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
