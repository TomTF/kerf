<script lang="ts">
  /** A place, a folder or a drive: a sign, its name, a note. */
  import Icon, { type IconName } from '../../lib/components/Icon.svelte';

  let { icon, name, note = '', warns = false, onclick }: { icon: IconName; name: string; note?: string; warns?: boolean; onclick: () => void } = $props();
</script>

<li>
  <button type="button" title={name} {onclick}>
    <Icon name={icon} />
    <span class="words"><span class="name">{name}</span>{#if note}<span class="note" class:warns>{note}</span>{/if}</span>
  </button>
</li>

<style>
  li {
    min-width: 0;
  }
  button {
    width: 100%;
    min-height: 64px;
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-2) 14px;
    background: var(--surface);
    border: 1px solid transparent;
    border-radius: var(--radius-m);
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  button:hover {
    background: var(--hover);
    border-color: var(--border-strong);
  }
  button > :global(svg) {
    flex: none;
    color: var(--text-2);
  }
  .words {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .name,
  .note {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .name {
    font-weight: 600;
  }
  .note {
    font-size: 13px;
    color: var(--text-muted);
  }
  .note.warns {
    color: var(--warn);
  }
</style>
