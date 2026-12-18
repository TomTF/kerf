<script lang="ts">
  /**
   * The notice line above the status bar. It lies over the bottom edge of the view, in room App
   * keeps free for it, so it never covers Stopp or a view's buttons and nothing moves under the
   * finger when it comes or goes. In Maschine it covers only the bottom of the cards' columns
   * (`--notice-right`): the job panel with Start reaches down to the status bar.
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
    left: 0;
    right: var(--notice-right, 0px);
    bottom: 0;
    z-index: 8;
  }
  .notice {
    height: var(--notice-h);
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
    border: none;
    border-radius: var(--radius-s);
    color: var(--text-muted);
    cursor: pointer;
  }
  .close:hover {
    color: var(--text);
  }
</style>
