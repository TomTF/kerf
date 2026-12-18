<script lang="ts">
  /** "Zeichnen": a part from a template, a free sketch, text, or a DXF file. */
  import './draw/draw.css';
  import { draw, type DrawMode } from '../lib/cam/draw.svelte';
  import DxfPanel from './draw/DxfPanel.svelte';
  import SketchPanel from './draw/SketchPanel.svelte';
  import TemplatePanel from './draw/TemplatePanel.svelte';
  import TextPanel from './draw/TextPanel.svelte';
  import { m } from '../lib/i18n/i18n.svelte';

  let { onopensheet }: { onopensheet: () => void } = $props();

  const MODES: DrawMode[] = ['template', 'sketch', 'text', 'dxf'];
</script>

<div class="draw">
  <div class="top">
    <div class="draw-seg" role="group" aria-label={m().draw.modes.label}>
      {#each MODES as mode (mode)}
        <button type="button" class:sel={draw.mode === mode} aria-pressed={draw.mode === mode} onclick={() => (draw.mode = mode)}>{m().draw.modes[mode]}</button>
      {/each}
    </div>
  </div>
  {#if draw.mode === 'template'}
    <TemplatePanel {onopensheet} />
  {:else if draw.mode === 'sketch'}
    <SketchPanel {onopensheet} />
  {:else if draw.mode === 'text'}
    <TextPanel {onopensheet} />
  {:else}
    <DxfPanel {onopensheet} />
  {/if}
</div>

<style>
  .draw {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .top {
    padding: var(--space-4) var(--space-6) 0;
  }
  .top .draw-seg {
    width: fit-content;
  }
  .top .draw-seg button {
    flex: 0 0 auto;
    min-width: 120px;
  }
</style>
