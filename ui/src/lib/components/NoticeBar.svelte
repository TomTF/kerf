<script lang="ts">
  /**
   * The notice line above the status bar. It takes its own row instead of floating, so it never
   * covers Stopp or the buttons at the bottom of a view.
   */
  import Button from './Button.svelte';
  import Icon from './Icon.svelte';
  import { notice } from '../notice.svelte';
</script>

<div class="slot" role="status" aria-live="polite">
  {#if notice.current}
    {@const n = notice.current}
    <div class="notice {n.tone}">
      <p>{n.text}</p>
      {#if n.action}<Button onclick={() => notice.act()}>{n.action.label}</Button>{/if}
      <button type="button" class="close" aria-label="Meldung schließen" onclick={() => notice.dismiss()}><Icon name="close" size={20} /></button>
    </div>
  {/if}
</div>

<style>
  .notice {
    min-height: 60px;
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-1) var(--space-3) var(--space-1) var(--space-6);
    background: var(--surface-2);
    border-top: 1px solid var(--border-strong);
  }
  .notice.warn {
    box-shadow: inset 4px 0 0 var(--warn);
  }
  p {
    flex: 1;
    min-width: 0;
    margin: 0;
    font-size: 15px;
    line-height: 1.35;
    color: var(--text);
  }
  .close {
    flex: none;
    width: var(--touch);
    height: var(--touch);
    display: grid;
    place-items: center;
    background: none;
    border: none;
    border-radius: var(--radius-s);
    color: var(--text-muted);
    cursor: pointer;
  }
  .close:hover {
    color: var(--text);
  }
</style>
