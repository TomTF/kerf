<script lang="ts" module>
  export type View = 'draw' | 'cut' | 'machine' | 'library';
</script>

<script lang="ts">
  import Icon, { type IconName } from './Icon.svelte';

  let { current, onselect }: { current: View; onselect: (v: View) => void } = $props();

  const items: { id: View; label: string; icon: IconName }[] = [
    { id: 'draw', label: 'Zeichnen', icon: 'draw' },
    { id: 'cut', label: 'Schneiden', icon: 'cut' },
    { id: 'machine', label: 'Maschine', icon: 'machine' },
    { id: 'library', label: 'Bibliothek', icon: 'library' },
  ];
</script>

<nav aria-label="Hauptbereiche">
  <div class="logo" title="Kerf"><Icon name="logo" color="var(--arc)" /></div>
  {#each items as item (item.id)}
    <button
      type="button"
      class:active={item.id === current}
      aria-current={item.id === current ? 'page' : undefined}
      onclick={() => onselect(item.id)}
    >
      <Icon name={item.icon} color={item.id === current ? 'var(--accent)' : 'currentColor'} />
      {item.label}
    </button>
  {/each}
</nav>

<style>
  nav {
    width: 84px;
    flex-shrink: 0;
    background: var(--bg-rail);
    border-right: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: var(--space-4) 0;
    gap: var(--space-2);
  }
  .logo {
    width: 44px;
    height: 44px;
    border-radius: var(--radius-m);
    background: var(--logo-bg);
    display: grid;
    place-items: center;
    margin-bottom: var(--space-3);
  }
  button {
    width: 68px;
    padding: 10px 0;
    border: none;
    border-radius: var(--radius-m);
    background: transparent;
    color: var(--text-muted);
    font-size: 13px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-1);
    cursor: pointer;
  }
  button.active {
    background: var(--accent-bg);
    color: var(--text);
    font-weight: 600;
  }
</style>
