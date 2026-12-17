<script lang="ts" module>
  /** Font bytes read so far, by file name (files opened in the browser live only here). */
  const bytes = new Map<string, Uint8Array>();
</script>

<script lang="ts">
  import AddBar from '../../lib/components/AddBar.svelte';
  import Button from '../../lib/components/Button.svelte';
  import Card from '../../lib/components/Card.svelte';
  import NumberField from '../../lib/components/NumberField.svelte';
  import PartsView from '../../lib/components/PartsView.svelte';
  import TextField from '../../lib/components/TextField.svelte';
  import { fmt, lettering, placedNote } from '../../lib/cam/draw.svelte';
  import { readSystemFont, systemFonts, type FontEntry } from '../../lib/cam/fonts';
  import { contourBox } from '../../lib/cam/layout';
  import { library } from '../../lib/cam/library.svelte';
  import { plate } from '../../lib/cam/plate.svelte';
  import type { ImportedPart } from '../../lib/cam/types';
  import { cam } from '../../lib/cam/wasm';

  let { onopensheet }: { onopensheet: () => void } = $props();

  let fonts = $state<FontEntry[]>([]);
  /** Bytes of the chosen font, once read. */
  let font = $state<Uint8Array | null>(null);
  let fontError = $state<string | null>(null);
  let opened = $state<FontEntry[]>([]);
  let fileInput: HTMLInputElement | undefined = $state();
  let added = $state<string | null>(null);
  let kept = $state<string | null>(null);

  $effect(() => {
    void systemFonts().then((list) => {
      fonts = list;
      if (!lettering.font) {
        const arial = list.find((f) => f.name.toLowerCase() === 'arial') ?? list[0];
        if (arial) lettering.font = arial.file;
      }
    });
  });

  // Read the chosen font.
  $effect(() => {
    const file = lettering.font;
    if (!file) return;
    fontError = null;
    const have = bytes.get(file);
    if (have) {
      font = have;
      return;
    }
    // Until the new font is read, show no preview rather than the old font.
    font = null;
    let stale = false;
    readSystemFont(file).then(
      (b) => {
        bytes.set(file, b);
        if (!stale) {
          font = b;
          fontError = null;
        }
      },
      (e: unknown) => {
        if (!stale) fontError = `Schrift nicht lesbar: ${e instanceof Error ? e.message : String(e)}`;
      },
    );
    return () => {
      stale = true;
    };
  });

  async function openFont(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const b = new Uint8Array(await file.arrayBuffer());
    const name = cam.fontName(b);
    if (!name) {
      fontError = `„${file.name}“ ist keine lesbare Schrift-Datei.`;
      return;
    }
    const key = `datei:${file.name}`;
    bytes.set(key, b);
    if (!opened.some((f) => f.file === key)) opened = [...opened, { file: key, name }];
    fontError = null;
    lettering.font = key;
  }

  const options = $derived({
    text: lettering.text,
    height: lettering.height,
    spacing: lettering.spacing,
    mode: lettering.mode,
    margin: lettering.margin,
    radius: lettering.radius,
    bridge: lettering.bridge,
  });

  /** Smallest gap between letters side by side (boxes, as the sheet checks them). */
  function narrowest(parts: ImportedPart[]): number {
    const boxes = parts.map((p) => {
      const b = contourBox(p.shape.outer);
      return { minX: p.x, maxX: p.x + b.maxX, minY: p.y, maxY: p.y + b.maxY };
    });
    let gap = Infinity;
    for (const a of boxes) {
      for (const b of boxes) {
        if (a === b || b.minX < a.minX || a.maxY <= b.minY || b.maxY <= a.minY) continue;
        gap = Math.min(gap, b.minX - a.maxX);
      }
    }
    return gap;
  }

  const made = $derived.by(() => {
    if (!plate.ready || !font) return null;
    if (!lettering.text.trim()) return { error: 'Text eingeben' };
    try {
      let result = cam.text(font, options);
      // Single letters need room for the lead-ins between them: widen the spacing if not.
      let widened = 0;
      if (options.mode === 'letters') {
        const lack = plate.clearance - narrowest(result.parts);
        if (lack > 0 && Number.isFinite(lack)) {
          widened = Math.ceil(lack * 10) / 10;
          result = cam.text(font, { ...options, spacing: options.spacing + widened });
        }
      }
      return { result, widened };
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  });
  const widened = $derived(made && 'widened' in made ? (made.widened ?? 0) : 0);
  const result = $derived(made && 'result' in made ? made.result : null);
  const why = $derived(made && 'error' in made ? made.error : null);

  const size = $derived.by(() => {
    if (!result || result.parts.length === 0) return null;
    let b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    for (const p of result.parts) {
      const box = contourBox(p.shape.outer);
      b = { minX: Math.min(b.minX, p.x), minY: Math.min(b.minY, p.y), maxX: Math.max(b.maxX, p.x + box.maxX), maxY: Math.max(b.maxY, p.y + box.maxY) };
    }
    return `${fmt(b.maxX - b.minX)} × ${fmt(b.maxY - b.minY)} mm`;
  });

  const name = $derived((lettering.name || lettering.text.split('\n')[0] || 'Text').trim().slice(0, 40));

  $effect(() => {
    void options;
    added = null;
    kept = null;
  });

  function add() {
    if (!result) return;
    const missing =
      lettering.mode === 'plate'
        ? plate.add({ kind: 'custom', shape: result.parts[0]!.shape }, name, lettering.count)
        : plate.addGroup(
            result.parts.map((p, i) => ({ template: { kind: 'custom', shape: p.shape }, name: `${name} ${i + 1}`, x: p.x, y: p.y })),
            lettering.count,
          );
    added =
      lettering.mode === 'plate'
        ? placedNote(lettering.count - missing, lettering.count, 'Schild', 'Schilder', 'Schildern')
        : placedNote(lettering.count - missing, lettering.count, 'Schriftzug', 'Schriftzüge', 'Schriftzügen');
    kept = null;
  }

  function keep() {
    if (!result || lettering.mode !== 'plate') return;
    added = null;
    kept = library.save(name, { kind: 'custom', shape: $state.snapshot(result.parts[0]!.shape) })
      ? `„${name}“ in der Bibliothek ersetzt.`
      : `„${name}“ in der Bibliothek gespeichert.`;
  }
</script>

<input bind:this={fileInput} type="file" accept=".ttf,.otf,.ttc" hidden onchange={openFont} />

<div class="draw-grid">
  <Card title="Text und Schrift">
    <textarea bind:value={lettering.text} rows="3" maxlength="200" spellcheck="false" aria-label="Text"></textarea>
    <div class="draw-stack">
      <span class="label">Schrift</span>
      {#if fonts.length || opened.length}
        <select bind:value={lettering.font} aria-label="Schrift">
          {#each opened as f (f.file)}<option value={f.file}>{f.name} (geöffnet)</option>{/each}
          {#each fonts as f (f.file)}<option value={f.file}>{f.name}</option>{/each}
        </select>
      {/if}
      <Button variant={font || fonts.length ? 'secondary' : 'primary'} onclick={() => fileInput?.click()}>Schrift-Datei öffnen</Button>
      {#if fontError}<p class="draw-why">{fontError}</p>{/if}
    </div>
    <div class="draw-stack">
      <span class="label">Form</span>
      <div class="draw-seg" role="group" aria-label="Form">
        <button type="button" class:sel={lettering.mode === 'letters'} aria-pressed={lettering.mode === 'letters'} onclick={() => (lettering.mode = 'letters')}>Buchstaben</button>
        <button type="button" class:sel={lettering.mode === 'plate'} aria-pressed={lettering.mode === 'plate'} onclick={() => (lettering.mode = 'plate')}>Schild</button>
      </div>
      <p class="hint">
        {lettering.mode === 'letters'
          ? 'Jeder Buchstabe wird ein Teil.'
          : 'Der Text wird aus einer Platte ausgeschnitten. Stege halten die Innenformen von O, A, B …'}
      </p>
    </div>
  </Card>

  <section class="draw-preview" aria-label="Vorschau Text">
    {#if result}
      <PartsView parts={result.parts} label="Text {lettering.text}" badges={false} />
      <p class="draw-size">{size}{lettering.mode === 'letters' ? ` · ${result.parts.length} Teile` : ''}</p>
    {:else if !font}
      <p class="draw-size">{fonts.length || opened.length ? 'Schrift wird gelesen …' : 'Eine Schrift-Datei öffnen (TTF oder OTF).'}</p>
    {:else if why}
      <p class="problem">{why}</p>
    {:else}
      <p class="draw-size">{plate.loadError ?? 'CAM-Kern lädt …'}</p>
    {/if}
  </section>

  <Card title="Höhe und Abstand">
    <div class="draw-stack">
      <NumberField label="Höhe der Großbuchstaben" value={lettering.height} min={5} max={1000} onchange={(v) => (lettering.height = v)} />
      <NumberField label="Buchstabenabstand" value={lettering.spacing} min={-20} max={200} onchange={(v) => (lettering.spacing = v)} />
      {#if lettering.mode === 'plate'}
        <NumberField label="Rand um den Text" value={lettering.margin} min={0} max={500} onchange={(v) => (lettering.margin = v)} />
        <NumberField label="Eckenradius" value={lettering.radius} min={0} max={200} onchange={(v) => (lettering.radius = v)} />
        <NumberField label="Stegbreite" value={lettering.bridge} min={1} max={50} onchange={(v) => (lettering.bridge = v)} />
      {/if}
      {#if widened > 0}
        <p class="hint">Buchstaben um {fmt(widened)} mm weiter auseinander, damit zwischen ihnen Platz für die Anschnitte ist (mindestens {fmt(plate.clearance)} mm).</p>
      {/if}
      {#if result?.warnings.length}
        <ul class="draw-warnings">
          {#each result.warnings as w (w)}<li>{w}</li>{/each}
        </ul>
      {/if}
    </div>
    <AddBar {added} {kept} {onopensheet}>
      <TextField label="Name" bind:value={lettering.name} placeholder={name} />
      <NumberField label="Anzahl" value={lettering.count} unit="" min={1} max={200} int onchange={(v) => (lettering.count = v)} />
      <Button variant="primary" size="l" disabled={!result} onclick={add}>Auf die Tafel</Button>
      {#if lettering.mode === 'plate'}
        <Button disabled={!result} onclick={keep}>In Bibliothek speichern</Button>
      {/if}
    </AddBar>
  </Card>
</div>

<style>
  .label {
    font-size: 13px;
    color: var(--text-muted);
  }
  textarea,
  select {
    width: 100%;
    min-height: var(--touch);
    padding: var(--space-2) var(--space-3);
    background: var(--surface-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-s);
    color: var(--text);
    font: inherit;
    font-size: 17px;
  }
  textarea {
    resize: none;
  }
  textarea:focus,
  select:focus {
    outline: none;
    border-color: var(--accent);
  }
  .hint {
    margin: 0;
    color: var(--text-2);
    font-size: 14px;
  }
  .problem {
    margin: 0;
    color: var(--warn);
    font-size: 16px;
    text-align: center;
  }
</style>
