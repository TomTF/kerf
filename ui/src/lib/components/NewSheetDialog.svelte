<script lang="ts">
  import Button from './Button.svelte';
  import NumberField from './NumberField.svelte';
  import { plate } from '../cam/plate.svelte';
  import { phase } from '../phase-state.svelte';
  import { freeAllWithUndo } from '../finish-state.svelte';
  import { clockTime } from '../job/preflight';
  import { m } from '../i18n/i18n.svelte';
  import { sheetForm } from '../sheet-form.svelte';
  import { hasLaser, tableSize, turnToTable } from '../machine-limits';

  /**
   * "Neues Blech …" in Schneiden (Design-Konzept 4, 4a, S4): a rectangle W × H, a free shape to
   * trace at the machine, or the shape measured last, which Kerf checks at point 1 before it
   * counts. The free ways go on to Maschine, step Blech (`onmachine`).
   */
  let { onclose, onmachine }: { onclose: () => void; onmachine: () => void } = $props();

  const t = $derived(m().cut.newSheet);
  type Way = 'rect' | 'free' | 'last';
  let way = $state<Way>(sheetForm.free && sheetForm.last ? 'last' : 'rect');
  const lastRect = sheetForm.rect ? turnToTable(sheetForm.rect) : null;
  let w = $state(plate.sheet.outline ? (lastRect?.w ?? tableSize().w) : plate.sheet.w);
  let h = $state(plate.sheet.outline ? (lastRect?.h ?? tableSize().h) : plate.sheet.h);
  const last = $derived(sheetForm.last);

  /**
   * Another sheet: nothing is cut on it yet (its areas go), and after "Weitere Teile" its corner is
   * set anew. The undo gives back the areas with "Weitere Teile" (its corner and angle locked again).
   */
  function apply() {
    const before = phase.sheetChanged();
    const back = plate.uncut();
    freeAllWithUndo(() => {
      back();
      if (before) phase.restoreChoice(before);
    });
    if (way === 'rect') sheetForm.useRect(w, h);
    else if (way === 'free') sheetForm.startFree();
    else sheetForm.reuseLast();
    onclose();
    if (way !== 'rect') onmachine();
  }
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && !e.defaultPrevented && onclose()} />

<button type="button" class="backdrop k-fade" aria-label={m().common.cancel} onclick={onclose}></button>
<div class="dialog k-pop" role="dialog" aria-label={t.title}>
  <h2>{t.title}</h2>
  <div class="ways" role="radiogroup" aria-label={t.title}>
    <div class="way" class:sel={way === 'rect'}>
      <button type="button" class="pick" role="radio" aria-checked={way === 'rect'} onclick={() => (way = 'rect')}>
        <span class="dot" aria-hidden="true"></span><strong>{t.rect}</strong><span class="sub">· {t.rectSub}</span>
      </button>
      {#if way === 'rect'}
        <div class="size">
          <NumberField label={t.width} value={w} min={50} max={tableSize().w} onchange={(v) => (w = v)} />
          <span aria-hidden="true">×</span>
          <NumberField label={t.height} value={h} min={50} max={tableSize().h} onchange={(v) => (h = v)} />
        </div>
      {/if}
    </div>
    <div class="way" class:sel={way === 'free'}>
      <button type="button" class="pick" role="radio" aria-checked={way === 'free'} onclick={() => (way = 'free')}>
        <span class="dot" aria-hidden="true"></span><strong>{t.free}</strong><span class="sub">· {t.freeSub}</span>
      </button>
      <p class="text">{t.freeText}</p>
    </div>
    {#if last}
      <div class="way" class:sel={way === 'last'}>
        <button type="button" class="pick" role="radio" aria-checked={way === 'last'} onclick={() => (way = 'last')}>
          <span class="dot" aria-hidden="true"></span><strong>{t.last}</strong><span class="sub">· {t.lastSub(last.points.length, clockTime(last.at))}</span>
        </button>
        <p class="text">{hasLaser() ? t.lastText : t.lastTextTorch}</p>
      </div>
    {/if}
  </div>
  <div class="buttons">
    <Button onclick={onclose}>{m().common.cancel}</Button>
    <Button variant="primary" onclick={apply}>{way === 'rect' ? t.take : t.toMachine}</Button>
  </div>
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0 0 var(--statusbar-h) 0;
    z-index: 9;
    border: none;
    background: var(--veil);
    cursor: default;
  }
  .dialog {
    position: fixed;
    top: calc((100vh - var(--statusbar-h)) / 2);
    left: 50%;
    z-index: 10;
    transform: translate(-50%, -50%);
    width: min(560px, calc(100vw - 2 * var(--space-4)));
    max-height: calc(100vh - var(--statusbar-h) - 2 * var(--space-4));
    overflow-y: auto;
    padding: var(--space-5);
    border-radius: var(--radius-l);
    border: 1px solid var(--border-strong);
    background: var(--surface);
    box-shadow: var(--shadow);
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  h2 {
    margin: 0;
    font-family: var(--font-display);
    font-size: 20px;
    font-weight: 600;
  }
  .ways {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .way {
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-m);
    background: var(--surface-2);
  }
  .way.sel {
    border-color: var(--accent);
    background: var(--accent-bg);
  }
  .pick {
    width: 100%;
    min-height: var(--touch);
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: 0;
    border: none;
    background: none;
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .dot {
    flex: none;
    width: 20px;
    height: 20px;
    border-radius: 50%;
    border: 2px solid var(--text-muted);
  }
  .sel .dot {
    border-color: var(--accent);
    background: radial-gradient(var(--accent) 0 40%, transparent 45%);
  }
  .sub {
    font-size: 13px;
    color: var(--text-muted);
  }
  .text {
    margin: 0 0 var(--space-2) 28px;
    font-size: 14px;
    line-height: 1.4;
    color: var(--text-2);
  }
  .size {
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: end;
    gap: var(--space-2);
    margin: 0 0 var(--space-2) 28px;
    color: var(--text-muted);
  }
  .size span {
    padding-bottom: 14px;
  }
  .buttons {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-2);
  }
</style>
