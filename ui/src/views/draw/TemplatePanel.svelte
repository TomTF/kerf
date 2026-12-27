<script lang="ts">
  /** Z1: a part from a template. All sizes without an inner scroll area, name and count in the bottom bar. */
  import Card from '../../lib/components/Card.svelte';
  import NumberField from '../../lib/components/NumberField.svelte';
  import DrawFoot from './DrawFoot.svelte';
  import { TEMPLATES, templateInfo, templateName, templateSize } from '../../lib/cam/catalog';
  import { current, drafts, past, placedNote, showPlaced } from '../../lib/cam/draw.svelte';
  import { onTable } from '../../lib/history/on-table.svelte';
  import { notice } from '../../lib/notice.svelte';
  import { shapeView } from '../../lib/cam/layout';
  import { keepParts, question, type Piece, type Question } from '../../lib/cam/keep';
  import { plate } from '../../lib/cam/plate.svelte';
  import type { Template, TemplateKind } from '../../lib/cam/types';
  import { cam } from '../../lib/cam/wasm';
  import type { NextButton } from '../../lib/next-state';
  import { m } from '../../lib/i18n/i18n.svelte';

  let { onopensheet }: { onopensheet: () => void } = $props();

  const info = $derived(templateInfo(current.kind));
  const template = $derived(drafts[current.kind] ?? info.start);
  const problem = $derived(plate.ready ? plate.check(template) : null);
  const shape = $derived(plate.ready && !problem ? cam.shape(template) : null);
  const preview = $derived(shape ? view(template) : null);
  /** Without a typed name the part is named by its size, so variants tell apart. */
  const name = $derived((current.name || templateName(template)).trim());
  /** The last drawable state of this template, shown dimmed while the numbers do not make a part. */
  let lastGood = $state<{ d: string; box: string } | null>(null);
  let lastKind = current.kind;
  $effect(() => {
    const changed = current.kind !== lastKind;
    lastKind = current.kind;
    if (preview || changed) lastGood = preview;
  });

  /** "Aufs Blech": locked while the CAM core loads or the numbers do not make a part. */
  const next = $derived<NextButton>(
    !plate.ready ? { state: 'locked', why: m().cut.blocker.loading } : problem ? { state: 'locked', why: m().draw.templates.lockBad } : past.want && onTable.differs(past.want) ? { state: 'open', why: onTable.differs(past.want) } : { state: 'ready', why: null },
  );

  function set(key: string, v: number) {
    drafts[current.kind] = { ...template, [key]: v } as Template;
  }

  function pick(kind: TemplateKind) {
    current.kind = kind;
    current.name = '';
  }

  const add = () => onTable.start(place, past.want);
  function place() {
    if (!shape) return;
    const missing = plate.add(template, name, current.count);
    showPlaced(placedNote(current.count - missing, current.count), missing === 0, onopensheet);
  }

  /** Outline for an SVG with Y up; null while the numbers do not make a part. */
  function view(t: Template): { d: string; box: string } | null {
    return plate.check(t) ? null : shapeView(cam.shape(t));
  }

  /** Saving asks first when an entry with this name exists. */
  let asking = $state<Question | null>(null);
  const pieces = (): Piece[] => [{ name, template: $state.snapshot(template) }];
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

  function save(how: 'replace' | 'new' | null) {
    if (!how) {
      asking = null;
      return;
    }
    const r = keepParts(pieces(), asking, how);
    asking = null;
    notice.show(r.text, null, r.ok ? 'info' : 'warn');
    if (r.item) current.name = r.item.name;
  }
</script>

<div class="draw-grid side-foot tpl">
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
      {/if}
      <p class="problem">{problem}</p>
    {:else}
      <p class="draw-size">{plate.loadError ?? m().cut.blocker.loading}</p>
    {/if}
  </section>

  <!-- The sizes, and below them name, library and the main button, as in Text and DXF. -->
  <div class="side">
  <Card title={m().draw.templates.sizes}>
    <div class="dims">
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
  </Card>

  <DrawFoot
    bind:name={current.name}
    placeholder={templateName(template)}
    count={current.count}
    oncount={(v) => (current.count = v)}
    canKeep={!!shape}
    onkeep={keep}
    {asking}
    onanswer={save}
    {next}
    warns={next.state === 'open'}
    onnext={add}
  />
  </div>
</div>

<style>
  .side {
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .side > :global(.card) {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
  }
  .tpl {
    grid-template-columns: minmax(180px, 250px) minmax(180px, 1fr) var(--draw-side);
  }
  .tiles {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-2);
  }
  .tile {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-1);
    padding: var(--space-2) var(--space-1);
    min-height: 80px;
    min-width: 0;
    text-align: center;
    hyphens: manual;
    background: var(--surface-2);
    border: 1px solid transparent;
    border-radius: var(--radius-m);
    color: var(--text-2);
    font: inherit;
    font-size: 13px;
    line-height: 1.25;
    cursor: pointer;
  }
  .tile.sel {
    border-color: transparent;
    background: var(--chosen);
    color: var(--text);
  }
  /* 36 px high: a tile with a two-line name ("Knoten-blech") keeps the height of the others. */
  .tile svg {
    width: 56px;
    height: 36px;
  }
  .dims {
    display: grid;
    gap: 6px;
  }
  /*
   * Low screens (1280 × 720, 1024 × 768): the sizes go in two columns, so a template with seven
   * of them needs no scroll area; the side column gets wider for it, the labels may wrap.
   */
  @media (max-height: 790px) {
    .tpl {
      --draw-side: 440px;
      grid-template-columns: minmax(170px, 220px) minmax(160px, 1fr) var(--draw-side);
    }
    .dims {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .dims :global(.field .label) {
      white-space: normal;
      line-height: 1.2;
      font-size: 14px;
    }
    .tile {
      min-height: 62px;
    }
    .tile svg {
      height: 26px;
    }
  }
  @media (max-height: 790px) and (max-width: 1100px) {
    .tpl {
      --draw-side: 400px;
    }
  }
  .tile path {
    fill: var(--sheet);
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
    fill: var(--sheet);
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
