<script lang="ts">
  /**
   * The notice line above the status bar. It lies over the bottom edge of the view, in room App
   * keeps free for it, so it never covers Stopp or a view's buttons and nothing moves under the
   * finger when it comes or goes. In Maschine it sits under the side panel only (`--notice-left`,
   * `--notice-right`): the cards beside it reach down to the status bar.
   */
  import Button from './Button.svelte';
  import Icon from './Icon.svelte';
  import { notice } from '../notice.svelte';
  import { m } from '../i18n/i18n.svelte';
</script>

<div class="slot" role="status" aria-live="polite">
  {#if notice.current}
    {@const n = notice.current}
    <div class="notice {n.tone}">
      <p>{n.text}</p>
      {#if n.action}<Button onclick={() => notice.act()}>{n.action.label}</Button>{/if}
      <button type="button" class="close" aria-label={m().notice.close} onclick={() => notice.dismiss()}><Icon name="close" size={20} /></button>
    </div>
  {/if}
</div>

<style>
  .slot {
    position: absolute;
    left: var(--notice-left, 0px);
    right: var(--notice-right, 0px);
    bottom: 0;
    z-index: 8;
  }
  /* A compact box at the left, as wide as its text needs: it lies over the free strip below the
     cards and never over a button. */
  .notice {
    height: var(--notice-h);
    width: fit-content;
    max-width: min(640px, calc(100% - var(--notice-inset, var(--space-6)) - var(--space-6)));
    margin: 0 0 0 var(--notice-inset, var(--space-6));
    box-sizing: border-box;
    display: flex;
    align-items: center;
    gap: var(--space-3);
    /* 3 px above and below: the 48 px buttons fit the 56 px box exactly. */
    padding: 3px 3px 3px var(--space-4);
    background: var(--surface-2);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-m);
    box-shadow: 0 4px 16px rgb(0 0 0 / 0.35);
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
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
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
