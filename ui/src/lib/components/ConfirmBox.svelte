<script lang="ts">
  import type { Snippet } from 'svelte';

  /**
   * An inline question before something that cannot be taken back (start, replacing a job).
   * `tone`: `ok` a real start, `sim` a start in the simulator (violet), `plain` any other question.
   * `row` lays text and buttons side by side (a footer). `flat`: no box of its own, it fills the
   * card it stands in (the start question in the setup card). Escape cancels.
   */
  let {
    label,
    tone = 'plain',
    row = false,
    flat = false,
    oncancel,
    children,
  }: { label: string; tone?: 'ok' | 'sim' | 'plain'; row?: boolean; flat?: boolean; oncancel: () => void; children: Snippet } = $props();

  /** It opens where the button was, often at the bottom: bring it into view. */
  function reveal(node: HTMLElement) {
    node.scrollIntoView({ block: 'nearest' });
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
  class="confirm {tone}"
  class:row
  class:flat
  use:reveal
  role="alertdialog"
  aria-label={label}
  tabindex="-1"
  onkeydown={(e) => e.key === 'Escape' && oncancel()}
>
  {@render children()}
</div>

<style>
  .confirm {
    padding: var(--space-3);
    border-radius: var(--radius-m);
    border: 1px solid var(--border-strong);
    background: var(--surface-2);
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .confirm.flat {
    flex: 1 1 auto;
    min-height: 0;
    padding: 0;
    border: none;
    border-radius: 0;
    background: none;
  }
  .confirm.row {
    flex: 1;
    flex-direction: row;
    align-items: center;
  }
  .confirm.ok:not(.flat) {
    border-left: 4px solid var(--ok);
  }
  /* In the simulator the confirmation is violet: nothing there looks like a real start. */
  .confirm.sim:not(.flat) {
    border-left: 4px solid var(--sim);
  }
  .confirm :global(p) {
    margin: 0;
    font-size: 15px;
    line-height: 1.45;
  }
  .confirm.row :global(p) {
    flex: 1;
  }
</style>
