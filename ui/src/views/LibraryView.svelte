<script lang="ts">
  import Button from '../lib/components/Button.svelte';
  import Card from '../lib/components/Card.svelte';
  import ConfirmBox from '../lib/components/ConfirmBox.svelte';
  import NumberField from '../lib/components/NumberField.svelte';
  import { templateInfo, templateSize } from '../lib/cam/catalog';
  import { shapeView } from '../lib/cam/layout';
  import { editable, library, type LibraryItem } from '../lib/cam/library.svelte';
  import { plate } from '../lib/cam/plate.svelte';
  import { cam } from '../lib/cam/wasm';
  import { editItem, placedNote, replacesWork } from '../lib/cam/draw.svelte';
  import { notice } from '../lib/notice.svelte';
  import { m } from '../lib/i18n/i18n.svelte';

  let { onopensheet, ondraw }: { onopensheet: () => void; ondraw: () => void } = $props();

  const t = $derived(m().library);

  let selectedId = $state<number | null>(null);
  let count = $state(1);

  const sel = $derived(library.items.find((i) => i.id === selectedId) ?? library.items[0] ?? null);

  /** Preview of an item; null if it no longer makes a shape. */
  function view(i: LibraryItem): { d: string; box: string; holes: number } | null {
    if (!plate.ready || plate.check(i.template)) return null;
    const s = cam.shape(i.template);
    return { ...shapeView(s), holes: s.holes.length };
  }

  function kindName(i: LibraryItem): string {
    if (i.template.kind !== 'custom') return templateInfo(i.template.kind).name;
    return t.kind[i.source?.kind ?? 'own'];
  }
  /** The day of the last save; nothing for an entry without a readable date. */
  function date(iso: string): string {
    const d = new Date(iso);
    return iso && !Number.isNaN(d.getTime()) ? m().cut.day(d) : '';
  }

  /** Asked before "Bearbeiten" replaces work in "Zeichnen". */
  let replacing = $state<string | null>(null);

  function pick(i: LibraryItem) {
    selectedId = i.id;
    count = 1;
    replacing = null;
  }

  function add() {
    if (!sel) return;
    const missing = plate.add($state.snapshot(sel.template), sel.name, count);
    notice.show(placedNote(count - missing, count), { label: t.goToSheet, run: onopensheet }, missing ? 'warn' : 'info');
  }

  function edit() {
    if (!sel) return;
    replacing = replacesWork(sel);
    if (!replacing) open();
  }

  function open() {
    replacing = null;
    if (sel && editItem($state.snapshot(sel))) ondraw();
  }

  function remove() {
    if (!sel) return;
    const r = library.remove(sel.id);
    if (!r) return;
    // The neighbour gets the selection, so the card does not jump to the top of the list.
    selectedId = (library.items[r.index] ?? library.items[r.index - 1])?.id ?? null;
    notice.show(t.removed(r.item.name), {
      label: m().cut.undo,
      run: () => {
        library.restore(r);
        selectedId = r.item.id;
      },
    });
  }
</script>

<div class="grid">
  <section class="list" aria-label={t.label}>
    {#if library.items.length === 0}
      <div class="empty">
        <p>{t.empty}</p>
        <p class="muted">{t.emptyHint}</p>
        <Button variant="primary" size="l" onclick={ondraw}>{t.drawPart}</Button>
      </div>
    {:else}
      <ul class="tiles">
        {#each library.items as i (i.id)}
          {@const v = view(i)}
          <li>
            <button type="button" class="tile" class:sel={sel?.id === i.id} aria-pressed={sel?.id === i.id} onclick={() => pick(i)}>
              {#if v}
                <svg viewBox={v.box} aria-hidden="true"><path d={v.d} transform="scale(1 -1)" /></svg>
              {:else}
                <span class="broken">{t.broken}</span>
              {/if}
              <span class="name">{i.name}</span>
              <span class="size">{templateSize(i.template)} mm</span>
            </button>
          </li>
        {/each}
      </ul>
    {/if}
  </section>

  {#if sel}
    {@const v = view(sel)}
    <Card title={sel.name} name>
      <div class="preview">
        {#if v}
          <svg viewBox={v.box} role="img" aria-label="{sel.name} {templateSize(sel.template)} mm"><path d={v.d} transform="scale(1 -1)" /></svg>
        {:else}
          <p class="broken">{t.brokenLong}</p>
        {/if}
      </div>
      <dl>
        <dt>{t.type}</dt><dd>{kindName(sel)}</dd>
        <dt>{t.size}</dt><dd class="mono">{templateSize(sel.template)} mm</dd>
        {#if sel.source?.kind === 'text' && sel.source.text.fontName}<dt>{t.font}</dt><dd>{sel.source.text.fontName}</dd>{/if}
        {#if v}<dt>{t.holes}</dt><dd class="mono">{v.holes}</dd>{/if}
        <dt>{t.saved}</dt><dd>{date(sel.saved)}</dd>
      </dl>
      <NumberField label={t.count} value={count} unit="" min={1} max={200} int onchange={(n) => (count = n)} />
      <Button variant="primary" size="l" disabled={!v} onclick={add}>{t.toSheet}</Button>
      {#if replacing}
        <ConfirmBox label={replacing} oncancel={() => (replacing = null)}>
          <p>{replacing} {t.replaceNote(sel.name)}</p>
          <div class="pair">
            <Button onclick={() => (replacing = null)}>{m().common.cancel}</Button>
            <Button variant="primary" onclick={open}>{t.replace}</Button>
          </div>
        </ConfirmBox>
      {:else}
        <div class="pair">
          <Button disabled={!editable(sel)} onclick={edit}>{t.edit}</Button>
          <Button onclick={remove}>{t.remove}</Button>
        </div>
      {/if}
      {#if sel.source?.kind === 'dxf'}
        <p class="muted">{t.dxfNote(sel.source.file)}</p>
      {:else if !editable(sel)}
        <p class="muted">{t.notEditable}</p>
      {/if}
    </Card>
  {/if}
</div>

<style>
  .grid {
    flex: 1;
    min-height: 0;
    padding: var(--space-5) var(--space-6);
    display: grid;
    grid-template-columns: minmax(0, 1fr) 360px;
    gap: var(--space-5);
    align-items: start;
    overflow-y: auto;
  }
  .list {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    min-width: 0;
  }
  .tiles {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
    gap: var(--space-3);
  }
  .tile {
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: var(--space-1);
    padding: var(--space-3);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-m);
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .tile.sel {
    border-color: var(--accent);
    background: var(--accent-bg);
  }
  .tile svg {
    height: 96px;
    width: 100%;
    margin-bottom: var(--space-1);
  }
  svg path {
    fill: var(--surface-2);
    fill-rule: evenodd;
    stroke: var(--text-2);
    stroke-width: 1.5;
    vector-effect: non-scaling-stroke;
  }
  .name {
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .size {
    font-family: var(--font-mono);
    font-size: 13px;
    color: var(--text-muted);
  }
  .broken {
    min-height: 96px;
    display: grid;
    place-items: center;
    color: var(--warn);
    font-size: 13px;
  }
  /* Nothing saved yet: the note fills the whole page, centred like the DXF start. */
  .list:has(.empty) {
    grid-column: 1 / -1;
    align-self: stretch;
  }
  .empty {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-3);
    padding: var(--space-6);
    text-align: center;
    background: var(--canvas);
    border: 1px solid var(--border);
    border-radius: var(--radius-l);
  }
  .empty p {
    margin: 0;
    font-size: 16px;
    color: var(--text-2);
  }
  .empty p.muted {
    font-size: 15px;
  }
  .muted {
    margin: 0;
    font-size: 13px;
    color: var(--text-muted);
  }
  .preview svg {
    width: 100%;
    height: 200px;
  }
  dl {
    margin: 0;
    display: grid;
    grid-template-columns: auto 1fr;
    gap: var(--space-1) var(--space-3);
    font-size: 14px;
  }
  dt {
    color: var(--text-muted);
  }
  dd {
    margin: 0;
    text-align: right;
  }
  .mono {
    font-family: var(--font-mono);
  }
  .pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-2);
  }
</style>
