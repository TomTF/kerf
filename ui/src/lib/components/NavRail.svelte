<script lang="ts" module>
  export type View = 'draw' | 'cut' | 'machine' | 'library' | 'settings';
</script>

<script lang="ts">
  import Icon, { type IconName } from './Icon.svelte';
  import { m } from '../i18n/i18n.svelte';

  let {
    current,
    news = null,
    onselect,
  }: {
    current: View;
    /** Something waits in a view: a quiet dot, and the words for a screen reader. */
    news?: { view: View; text: string } | null;
    onselect: (v: View) => void;
  } = $props();

  const items: { id: View; icon: IconName }[] = [
    { id: 'draw', icon: 'draw' },
    { id: 'cut', icon: 'cut' },
    { id: 'machine', icon: 'machine' },
    { id: 'library', icon: 'library' },
    // Set apart at the bottom: what is set once, not a work area (E8).
    { id: 'settings', icon: 'settings' },
  ];
</script>

<nav aria-label={m().nav.label}>
  <div class="logo" title="Kerf"><Icon name="logo" color="var(--arc)" /></div>
  {#each items as item (item.id)}
    {#if item.id === 'settings'}<span class="gap"></span>{/if}
    <button
      type="button"
      class:active={item.id === current}
      aria-current={item.id === current ? 'page' : undefined}
      onclick={() => onselect(item.id)}
    >
      <Icon name={item.icon} color={item.id === current ? 'var(--accent)' : 'currentColor'} />
      {m().nav[item.id]}
      {#if news?.view === item.id}<span class="news"><span class="sr">{news.text}</span></span>{/if}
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
  .gap {
    flex: 1;
  }
  /* Every label fits its button with room on both sides, in German and English: the longest,
     „Schneiden“ in bold, is 62 px at 12 px (measured); „Einstellungen“ (78 px) would not, so the
     rail says „Optionen“. */
  button {
    position: relative;
    width: 76px;
    padding: 10px 7px;
    font-size: 12px;
    line-height: 1.2;
    text-align: center;
    overflow-wrap: anywhere;
    border: none;
    border-radius: var(--radius-m);
    background: transparent;
    color: var(--text-muted);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-1);
    cursor: pointer;
    transition:
      background-color 150ms var(--ease-out),
      color 150ms var(--ease-out);
  }
  .news {
    position: absolute;
    top: 9px;
    right: 18px;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--text);
  }
  button.active {
    background: var(--accent-bg);
    color: var(--text);
    font-weight: 600;
  }
</style>
