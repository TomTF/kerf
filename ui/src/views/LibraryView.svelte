<script lang="ts">
  import Button from '../lib/components/Button.svelte';
  import Card from '../lib/components/Card.svelte';
  import NumberField from '../lib/components/NumberField.svelte';
  import { templateInfo, templateSize } from '../lib/cam/catalog';
  import { shapeView } from '../lib/cam/layout';
  import { editable, library, type LibraryItem } from '../lib/cam/library.svelte';
  import { plate } from '../lib/cam/plate.svelte';
  import { cam } from '../lib/cam/wasm';
  import { editItem } from '../lib/cam/draw.svelte';

  let { onopensheet, ondraw }: { onopensheet: () => void; ondraw: () => void } = $props();

  let selectedId = $state<number | null>(null);
  let count = $state(1);
  let note = $state<string | null>(null);
  let removed = $state<{ item: LibraryItem; index: number } | null>(null);

  const sel = $derived(library.items.find((i) => i.id === selectedId) ?? library.items[0] ?? null);

  /** Preview of an item; null if it no longer makes a shape. */
  function view(i: LibraryItem): { d: string; box: string; holes: number } | null {
    if (!plate.ready || plate.check(i.template)) return null;
    const s = cam.shape(i.template);
    return { ...shapeView(s), holes: s.holes.length };
  }

  function kindName(i: LibraryItem): string {
    if (i.template.kind !== 'custom') return templateInfo(i.template.kind).name;
    const k = i.source?.kind;
    return k === 'sketch' ? 'Skizze' : k === 'text' ? 'Schild mit Text' : k === 'dxf' ? 'DXF-Datei' : 'Eigene Form';
  }
  const date = (iso: string) => (iso ? new Date(iso).toLocaleDateString('de-AT') : '');

  function pick(i: LibraryItem) {
    selectedId = i.id;
    count = 1;
    note = null;
    removed = null;
  }

  function add() {
    if (!sel) return;
    const missing = plate.add($state.snapshot(sel.template), sel.name, count);
    const placed = count - missing;
    removed = null;
    note =
      missing === 0
        ? `${placed === 1 ? '1 Teil' : `${placed} Teile`} auf der Tafel.`
        : placed === 0
          ? 'Auf der Tafel ist kein Platz mehr frei.'
          : `${placed} von ${count} Teilen auf der Tafel, für ${missing} ist kein Platz.`;
  }

  function edit() {
    if (sel && editItem($state.snapshot(sel))) ondraw();
  }

  function remove() {
    if (!sel) return;
    const r = library.remove(sel.id);
    if (!r) return;
    // The neighbour gets the selection, so the card does not jump to the top of the list.
    selectedId = (library.items[r.index] ?? library.items[r.index - 1])?.id ?? null;
    removed = r;
    note = `„${r.item.name}“ gelöscht.`;
  }

  function undo() {
    if (removed) {
      library.restore(removed);
      selectedId = removed.item.id;
    }
    removed = null;
    note = null;
  }
</script>

<div class="grid">
  <section class="list" aria-label="Gespeicherte Teile">
    {#if library.items.length === 0}
      <div class="empty">
        <p>Noch keine Teile gespeichert.</p>
        <p class="muted">In „Zeichnen“ ein Teil anlegen und „In Bibliothek speichern“ tippen.</p>
        <Button variant="primary" size="l" onclick={ondraw}>Teil zeichnen</Button>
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
                <span class="broken">nicht berechenbar</span>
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
          <p class="broken">Dieses Teil lässt sich mit dem aktuellen Stand nicht mehr berechnen.</p>
        {/if}
      </div>
      <dl>
        <dt>Art</dt><dd>{kindName(sel)}</dd>
        <dt>Größe</dt><dd class="mono">{templateSize(sel.template)} mm</dd>
        {#if sel.source?.kind === 'text' && sel.source.text.fontName}<dt>Schrift</dt><dd>{sel.source.text.fontName}</dd>{/if}
        {#if v}<dt>Löcher</dt><dd class="mono">{v.holes}</dd>{/if}
        <dt>Gespeichert</dt><dd>{date(sel.saved)}</dd>
      </dl>
      <NumberField label="Anzahl" value={count} unit="" min={1} max={200} int onchange={(n) => (count = n)} />
      <Button variant="primary" size="l" disabled={!v} onclick={add}>Auf die Tafel</Button>
      <div class="pair">
        <Button disabled={!editable(sel)} onclick={edit}>Bearbeiten</Button>
        <Button onclick={remove}>Löschen</Button>
      </div>
      {#if sel.source?.kind === 'dxf'}
        <p class="muted">Teile aus einer DXF-Datei lassen sich hier nicht ändern: in „Zeichnen“ die Datei{sel.source.file ? ` „${sel.source.file}“` : ''} neu öffnen.</p>
      {:else if !editable(sel)}
        <p class="muted">Ohne Skizze oder Text gespeichert, daher hier nicht änderbar: neu zeichnen und wieder speichern.</p>
      {/if}
      {#if note}
        <p class="note" role="status">
          {note}
          {#if removed}<button type="button" class="link" onclick={undo}>Rückgängig</button>
          {:else}<button type="button" class="link" onclick={onopensheet}>Zur Tafel</button>{/if}
        </p>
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
  .note {
    margin: 0;
    color: var(--text-2);
    font-size: 14px;
  }
  .link {
    min-height: var(--touch);
    background: none;
    border: none;
    padding: 0 var(--space-2);
    color: var(--accent);
    font: inherit;
    text-decoration: underline;
    cursor: pointer;
  }
</style>
