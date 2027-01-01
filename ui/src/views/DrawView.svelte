<script lang="ts">
  /** "Zeichnen": a part from a template, a free sketch, text, or a file (DXF, SVG). */
  import './draw/draw.css';
  import './draw/places.css';
  import { draw, past, type DrawMode } from '../lib/cam/draw.svelte';
  import PastNote from './history/PastNote.svelte';
  import FilePanel from './draw/FilePanel.svelte';
  import PhotoPanel from './draw/PhotoPanel.svelte';
  import SketchPanel from './draw/SketchPanel.svelte';
  import TemplatePanel from './draw/TemplatePanel.svelte';
  import TextPanel from './draw/TextPanel.svelte';
  import { m } from '../lib/i18n/i18n.svelte';
  import { sketch } from '../lib/sketch/sketch.svelte';
  import { describe } from '../lib/assist/describe.svelte';

  let { onopensheet }: { onopensheet: () => void } = $props();

  const MODES: DrawMode[] = ['template', 'sketch', 'photo', 'text', 'file'];
  const th = $derived(m().draw.sketch.holes);
</script>

<div class="draw">
  <div class="top">
    <!-- Tabs (12.2 rule 4): they switch the whole panel below. -->
    <div class="seg tabs modes" role="group" aria-label={m().draw.modes.label}>
      {#each MODES as mode (mode)}
        <button type="button" class:sel={draw.mode === mode} aria-pressed={draw.mode === mode} onclick={() => (draw.mode = mode)}>{m().draw.modes[mode]}</button>
      {/each}
    </div>
    {#if past.now && draw.mode !== 'sketch'}<div class="past"><PastNote /></div>{/if}
    {#if draw.mode === 'sketch'}
      <!-- What the sketch cuts (6b): a part with its outline, or only holes in a part on the table. -->
      <div class="cuts">
        <span>{th.cuts}</span>
        <div class="seg" role="group" aria-label={th.cuts}>
          <button type="button" class:sel={!sketch.s.holes || describe.showing} aria-pressed={!sketch.s.holes || describe.showing} disabled={describe.showing} onclick={() => sketch.setHoles(false)}>{th.part}</button>
          <button type="button" class:sel={!!sketch.s.holes && !describe.showing} aria-pressed={!!sketch.s.holes && !describe.showing} disabled={describe.showing} onclick={() => sketch.setHoles(true)}>{th.holes}</button>
        </div>
      </div>
    {/if}
  </div>
  {#if draw.mode === 'template'}
    <TemplatePanel {onopensheet} />
  {:else if draw.mode === 'sketch'}
    <SketchPanel {onopensheet} />
  {:else if draw.mode === 'photo'}
    <PhotoPanel />
  {:else if draw.mode === 'text'}
    <TextPanel {onopensheet} />
  {:else}
    <FilePanel {onopensheet} />
  {/if}
</div>

<style>
  /* Another way to draw appears (concept 11.11). */
  .draw > :global(:not(.top)) {
    animation: k-enter 220ms var(--ease-out);
  }
  .draw {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .top {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    padding: var(--space-4) var(--space-6) 0;
  }
  .past {
    margin-left: auto;
    min-width: 0;
  }
  .cuts {
    margin-left: auto;
    display: flex;
    align-items: center;
    gap: var(--space-3);
    color: var(--text-muted);
    font-size: 14px;
    white-space: nowrap;
  }
  .cuts button {
    flex: 0 0 auto;
    padding: 0 var(--space-3);
  }
  .top .seg {
    width: fit-content;
  }
  .top .seg button {
    flex: 0 0 auto;
    min-width: 120px;
  }
  .top .modes button {
    min-width: 0;
    padding: 0 var(--space-3);
  }
</style>
