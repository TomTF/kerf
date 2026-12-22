<script lang="ts">
  import { m } from '../i18n/i18n.svelte';
  import { SOURCES } from '../profile/sources';

  /** The plasma sources Kerf has a preset for (profile/sources), and "Anderes Gerät" (null). */
  let { value, disabled = false, blocked = () => false, onpick }: { value?: string | null; disabled?: boolean; blocked?: (id: string | null) => boolean; onpick: (id: string | null) => void } = $props();

  const t = $derived(m().settings.profile);
  const all = $derived([...SOURCES.map((s) => ({ id: s.id as string | null, sub: s.maker, label: s.label })), { id: null, sub: t.otherSourceSub, label: t.otherSource }]);
</script>

<div class="tiles" role="radiogroup" aria-label={m().settings.topics.plasma.title}>
  {#each all as s (s.id)}
    {@const on = value === s.id}
    <button type="button" role="radio" class:sel={on} aria-checked={on} disabled={!on && (disabled || blocked(s.id))} onclick={() => !on && onpick(s.id)}>
      <strong>{s.label}</strong><span>{s.sub}</span>
    </button>
  {/each}
</div>

<style>
  .tiles {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
    gap: var(--space-2);
  }
  button {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-height: 64px;
    padding: var(--space-3);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-m);
    background: var(--surface-2);
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  button:disabled {
    color: var(--text-muted);
    border-color: var(--border);
    cursor: default;
  }
  button.sel {
    border-color: var(--accent);
    background: var(--accent-bg);
  }
  strong {
    font-weight: 600;
  }
  span {
    font-size: 13px;
    color: var(--text-muted);
  }
</style>
