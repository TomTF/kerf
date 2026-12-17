<script lang="ts">
  /** Saving a part that was opened from the library: overwrite that entry, or keep it and save a new one. */
  import Button from './Button.svelte';

  let { name, onreplace, onnew }: { name: string; onreplace: () => void; onnew: () => void } = $props();

  /** The question appears where the button was, maybe below a scrolled column: bring it into view. */
  function show(node: HTMLElement) {
    node.scrollIntoView({ block: 'nearest' });
  }
</script>

<div class="choice" role="group" aria-label="In Bibliothek speichern" use:show>
  <p>Geöffnet aus der Bibliothek: „{name}“</p>
  <Button onclick={onreplace}>Überschreiben</Button>
  <Button onclick={onnew}>Als neues Teil speichern</Button>
</div>

<style>
  .choice {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-3);
    background: var(--surface-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-m);
  }
  p {
    margin: 0;
    color: var(--text-2);
    font-size: 14px;
    overflow-wrap: anywhere;
  }
</style>
