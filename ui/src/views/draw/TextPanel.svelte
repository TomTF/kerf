<script lang="ts" module>
  import type { FontEntry } from '../../lib/cam/fonts';

  /** Font bytes read so far, by file name (files opened in the browser live only here). */
  const bytes = new Map<string, Uint8Array>();
  /** Font files opened in this session. */
  const opened = $state<FontEntry[]>([]);
</script>

<script lang="ts">
  import AddBar from '../../lib/components/AddBar.svelte';
  import Button from '../../lib/components/Button.svelte';
  import Card from '../../lib/components/Card.svelte';
  import NumberField from '../../lib/components/NumberField.svelte';
  import PartsView from '../../lib/components/PartsView.svelte';
  import SaveChoice from '../../lib/components/SaveChoice.svelte';
  import TextField from '../../lib/components/TextField.svelte';
  import { fmt, fontWanted, lettering, origin, placedNote, showPlaced } from '../../lib/cam/draw.svelte';
  import { notice } from '../../lib/notice.svelte';
  import { findFont, isOpenedFont, readSystemFont, systemFonts } from '../../lib/cam/fonts';
  import { contourBox } from '../../lib/cam/layout';
  import { keepParts, question, type Piece, type Question } from '../../lib/cam/keep';
  import { plate } from '../../lib/cam/plate.svelte';
  import { checkText, spacingFor } from '../../lib/cam/textcheck';
  import type { ImportedPart } from '../../lib/cam/types';
  import { cam } from '../../lib/cam/wasm';

  let { onopensheet }: { onopensheet: () => void } = $props();

  let fonts = $state<FontEntry[]>([]);
  let fontsRead = $state(false);
  /** Bytes of the chosen font, once read. */
  let font = $state<Uint8Array | null>(null);
  let fontError = $state<string | null>(null);
  let fileInput: HTMLInputElement | undefined = $state();
  /** Saving asks first when it would overwrite a library entry. */
  let asking = $state<Question | null>(null);
  /** A text from the library got another font than it was saved with. */
  let fontNote = $state<string | null>(null);

  $effect(() => {
    void systemFonts().then((list) => {
      fonts = list;
      fontsRead = true;
      if (!lettering.font && !fontWanted.font) {
        const arial = list.find((f) => f.name.toLowerCase() === 'arial') ?? list[0];
        if (arial) lettering.font = arial.file;
      }
    });
  });

  // A text from the library: find its font again.
  $effect(() => {
    if (!fontWanted.font) return;
    const hit = findFont(fontWanted, [...opened, ...fonts]);
    if (hit) {
      const was = fontWanted.name;
      lettering.font = hit.file;
      forget();
      if (was && was.toLowerCase() !== hit.name.toLowerCase()) fontNote = `Statt „${was}“ wird „${hit.name}“ verwendet.`;
    }
  });
  /** The saved font is not looked for any more (found, or another one chosen). */
  function forget() {
    fontWanted.font = null;
    fontWanted.name = '';
    fontNote = null;
  }
  const missing = $derived(fontsRead && !!fontWanted.font && !lettering.font);
  const missingName = $derived(fontWanted.name || (fontWanted.font ?? '').replace(/^datei:/, ''));

  // Read the chosen font.
  $effect(() => {
    const file = lettering.font;
    if (!file) {
      font = null;
      return;
    }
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
    if (!opened.some((f) => f.file === key)) opened.push({ file: key, name });
    fontError = null;
    forget();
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

  /** Spacing the shown letters are laid out with. */
  const laid = $derived(options.spacing + widened);
  /** The text as single letters at a spacing, as kerf-cam lays it out (a sign is checked by its letters too). */
  function lettersAt(f: Uint8Array, spacing: number): ImportedPart[] {
    return cam.text(f, { ...options, mode: 'letters', spacing }).parts;
  }

  /** Letters too close for the kerf, inner forms too small to cut. */
  const check = $derived.by(() => {
    const kerf = plate.cut?.kerf;
    const f = font;
    if (!result || !f || kerf === undefined) return null;
    try {
      return checkText({
        text: options.text,
        spacing: laid,
        kerf,
        thickness: plate.thickness,
        bridge: options.mode === 'plate' ? options.bridge : undefined,
        layout: (s) => (s === laid && options.mode === 'letters' ? result.parts : lettersAt(f, s)),
        holesOf: (ch) => {
          try {
            return cam.text(f, { ...options, text: ch, mode: 'letters', spacing: 0 }).parts.flatMap((p) => p.shape.holes);
          } catch {
            // No outline for it in this font: nothing to cut.
            return [];
          }
        },
      });
    } catch {
      return null;
    }
  });

  /** Sets the smallest spacing at which letters side by side are a kerf apart. */
  function fitSpacing() {
    const kerf = plate.cut?.kerf;
    const f = font;
    if (!f || kerf === undefined) return;
    const s = spacingFor((x) => lettersAt(f, x), laid, kerf);
    if (s === null) notice.show('Mit mehr Abstand allein reicht es nicht. Größer schreiben.', null, 'warn');
    else lettering.spacing = s;
  }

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
    asking = null;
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
    const text =
      lettering.mode === 'plate'
        ? placedNote(lettering.count - missing, lettering.count, 'Schild', 'Schilder', 'Schildern')
        : placedNote(lettering.count - missing, lettering.count, 'Schriftzug', 'Schriftzüge', 'Schriftzügen');
    showPlaced(text, missing === 0, onopensheet);
  }

  /** The plate with the text, font and sizes it was made from. */
  function piece(): Piece | null {
    if (!result || lettering.mode !== 'plate') return null;
    const fontName = [...opened, ...fonts].find((f) => f.file === lettering.font)?.name;
    return {
      name,
      template: { kind: 'custom', shape: $state.snapshot(result.parts[0]!.shape) },
      source: { kind: 'text', text: { ...$state.snapshot(options), font: lettering.font, fontName } },
    };
  }

  function keep() {
    const p = piece();
    if (!p) return;
    asking = question([p], origin.text?.id ?? null);
    if (!asking) save('replace');
  }

  /** Saves after the answer: overwrite what was asked about, or save a new part. */
  function save(how: 'replace' | 'new') {
    const p = piece();
    if (!p) return;
    const r = keepParts([p], asking, how);
    asking = null;
    notice.show(r.text, null, r.ok ? 'info' : 'warn');
    if (!r.item) return;
    origin.text = { id: r.item.id, name: r.item.name };
    lettering.name = r.item.name;
  }
</script>

<input bind:this={fileInput} type="file" accept=".ttf,.otf,.ttc" hidden onchange={openFont} />

<div class="draw-grid">
  <Card title="Text und Schrift">
    <textarea bind:value={lettering.text} rows="3" maxlength="200" spellcheck="false" aria-label="Text"></textarea>
    <div class="draw-stack">
      <span class="label">Schrift</span>
      {#if fonts.length || opened.length}
        <select bind:value={lettering.font} aria-label="Schrift" onchange={forget}>
          {#if !lettering.font}<option value={null} disabled>Schrift wählen</option>{/if}
          {#each opened as f (f.file)}<option value={f.file}>{f.name} (geöffnet)</option>{/each}
          {#each fonts as f (f.file)}<option value={f.file}>{f.name}</option>{/each}
        </select>
      {/if}
      {#if missing}
        <p class="draw-why">
          {isOpenedFont(fontWanted.font ?? '')
            ? `Gespeichert mit der Schrift „${missingName}“ aus der Datei „${(fontWanted.font ?? '').replace(/^datei:/, '')}“. Die Datei bitte erneut öffnen.`
            : `Die Schrift „${missingName}“ ist hier nicht installiert. Eine andere wählen oder eine Schrift-Datei öffnen.`}
        </p>
      {/if}
      <Button variant={missing || !(font || fonts.length) ? 'primary' : 'secondary'} onclick={() => fileInput?.click()}>
        {missing && isOpenedFont(fontWanted.font ?? '') ? 'Schrift-Datei erneut öffnen' : 'Schrift-Datei öffnen'}
      </Button>
      {#if fontError}<p class="draw-why">{fontError}</p>{/if}
      {#if fontNote}<p class="hint">{fontNote}</p>{/if}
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
      <!-- Over the preview: the side column is full with a sign's fields on a laptop screen. -->
      {#if check?.hints.length}
        <div class="checks">
          {#each check.hints as h, i (h)}
            <p class="draw-why">{h}</p>
            <!-- The first hint is the one about the spacing. -->
            {#if i === 0 && check.widen}<Button onclick={fitSpacing}>Abstand anpassen</Button>{/if}
          {/each}
        </div>
      {/if}
      <PartsView parts={result.parts} label="Text {lettering.text}" badges={false} />
      <p class="draw-size">{size}{lettering.mode === 'letters' ? ` · ${result.parts.length} Teile` : ''}</p>
    {:else if missing}
      <p class="draw-size">Schrift „{missingName}“ fehlt.</p>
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
    <AddBar>
      <TextField label="Name" bind:value={lettering.name} placeholder={name} />
      <NumberField label="Anzahl" value={lettering.count} unit="" min={1} max={200} int onchange={(v) => (lettering.count = v)} />
      <Button variant="primary" size="l" disabled={!result} onclick={add}>Auf die Tafel</Button>
      {#if lettering.mode === 'plate'}
        {#if asking}
          <SaveChoice question={asking} onreplace={() => save('replace')} onnew={() => save('new')} oncancel={() => (asking = null)} />
        {:else}
          <Button disabled={!result} onclick={keep}>In Bibliothek speichern</Button>
        {/if}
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
  .checks {
    align-self: stretch;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-2);
  }
  .problem {
    margin: 0;
    color: var(--warn);
    font-size: 16px;
    text-align: center;
  }
</style>
