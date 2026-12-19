<script lang="ts">
  /**
   * The notice line, rendered by StatusBar inside its info row. While a notice shows it takes the
   * room between the machine state and Pause/Stopp and hides the readouts there; without one it
   * takes no room (the live region stays in the page). Bar and buttons keep their size.
   */
  import Button from './Button.svelte';
  import Icon from './Icon.svelte';
  import { notice } from '../notice.svelte';
  import { m } from '../i18n/i18n.svelte';
</script>

<div class="slot" class:shown={!!notice.current} role="status" aria-live="polite">
  {#if notice.current}
    {@const n = notice.current}
    <div class="notice k-up {n.tone}">
      <p>{n.text}</p>
      {#if n.action}<Button onclick={() => notice.act()}>{n.action.label}</Button>{/if}
      <button type="button" class="close" aria-label={m().notice.close} onclick={() => notice.dismiss()}><Icon name="close" size={20} /></button>
    </div>
  {/if}
</div>

<style>
  /* Out of the row while empty, so it adds no gap; a flex item filling the free room when shown. */
  .slot {
    position: absolute;
    width: 0;
    height: 0;
    overflow: hidden;
  }
  .slot.shown {
    position: static;
    width: auto;
    height: auto;
    overflow: visible;
    flex: 1 1 0;
    min-width: 0;
    /* The info row is 8 px taller than a touch target (focus ring room): use all of it. */
    margin: calc(-1 * var(--space-1)) 0;
  }
  .notice {
    height: calc(var(--touch) + 2 * var(--space-1));
    box-sizing: border-box;
    display: flex;
    align-items: center;
    gap: var(--space-3);
    /* 3 px above and below: the 48 px buttons fit the 56 px box exactly. */
    padding: 3px 3px 3px var(--space-4);
    background: var(--surface-2);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-m);
  }
  .notice.warn {
    box-shadow: inset 4px 0 0 var(--warn);
  }
  p {
    flex: 1;
    min-width: 0;
    margin: 0;
    font-size: 15px;
    line-height: 1.3;
    color: var(--text);
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .notice :global(.btn) {
    flex: none;
  }
  .close {
    flex: none;
    width: var(--touch);
    height: var(--touch);
    display: grid;
    place-items: center;
    background: none;
    /* Its edge shows the whole 48 px target, not only the cross. */
    border: 1px solid var(--border);
    border-radius: var(--radius-m);
    color: var(--text-muted);
    cursor: pointer;
  }
  .close:hover {
    color: var(--text);
  }
</style>
