<script lang="ts">
  /**
   * The themes as tiles, each a small picture of the app in its own colours: the picture carries
   * `data-theme`, so a new theme shows itself. The choice holds at once and is kept (setTheme).
   */
  import { m } from '../i18n/i18n.svelte';
  import { setTheme, theme } from '../theme/theme.svelte';
  import { SYSTEM_THEMES, THEMES, type ThemeChoice } from '../theme/themes';

  const t = $derived(m().settings.theme);
  const choices: readonly ThemeChoice[] = [...THEMES.map((x) => x.id), 'system'];
</script>

{#snippet picture()}
  <svg viewBox="0 0 160 90" aria-hidden="true">
    <rect width="160" height="90" fill="var(--bg)" />
    <rect width="16" height="90" fill="var(--bg-rail)" />
    <rect x="4" y="8" width="8" height="8" rx="2" fill="var(--accent)" />
    <rect x="4" y="22" width="8" height="3" rx="1.5" fill="var(--text-muted)" />
    <rect x="4" y="30" width="8" height="3" rx="1.5" fill="var(--text-muted)" />
    <rect x="24" y="8" width="80" height="60" rx="4" fill="var(--canvas)" />
    <rect x="31" y="16" width="66" height="44" fill="var(--surface)" stroke="var(--border-strong)" />
    <circle cx="50" cy="38" r="12" fill="none" stroke="var(--done)" stroke-width="2" />
    <rect x="70" y="26" width="20" height="24" fill="none" stroke="var(--arc)" stroke-width="2.5" />
    <rect x="112" y="13" width="28" height="4" rx="2" fill="var(--text)" />
    <rect x="112" y="23" width="38" height="3" rx="1.5" fill="var(--text-muted)" />
    <rect x="112" y="31" width="32" height="3" rx="1.5" fill="var(--text-muted)" />
    <rect x="112" y="56" width="40" height="12" rx="3" fill="var(--accent)" />
    <rect x="16" y="76" width="144" height="14" fill="var(--bg-rail)" />
  </svg>
{/snippet}

<div class="tiles" role="radiogroup" aria-label={t.label}>
  {#each choices as c (c)}
    <button type="button" class="tile" role="radio" aria-checked={theme.choice === c} class:sel={theme.choice === c} onclick={() => setTheme(c)}>
      {#if c === 'system'}
        <span class="pic">
          <span data-theme={SYSTEM_THEMES.light}>{@render picture()}</span>
          <span class="half" data-theme={SYSTEM_THEMES.dark}>{@render picture()}</span>
        </span>
      {:else}
        <span class="pic" data-theme={c}>{@render picture()}</span>
      {/if}
      <span class="name"><i class="dot"></i><span><strong>{t.names[c]}</strong><small>{t.texts[c]}</small></span></span>
    </button>
  {/each}
</div>

<style>
  .tiles {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
    gap: var(--space-3);
  }
  .tile {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-2);
    border: 2px solid transparent;
    border-radius: var(--radius-m);
    background: var(--surface);
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .tile.sel {
    border-color: var(--accent);
    background: var(--accent-bg);
  }
  .pic {
    position: relative;
    display: block;
    border-radius: var(--radius-s);
    border: 1px solid var(--border-strong);
    overflow: hidden;
  }
  .pic svg {
    display: block;
    width: 100%;
  }
  .half {
    position: absolute;
    inset: 0;
    clip-path: polygon(58% 0, 100% 0, 100% 100%, 42% 100%);
  }
  .name {
    display: flex;
    align-items: flex-start;
    gap: var(--space-2);
    padding: 0 var(--space-1) var(--space-1);
    line-height: 1.35;
  }
  strong {
    display: block;
    font-weight: 600;
  }
  small {
    font-size: 13px;
    color: var(--text-muted);
  }
  .dot {
    flex: none;
    width: 18px;
    height: 18px;
    margin-top: 1px;
    border-radius: 50%;
    border: 2px solid var(--text-muted);
  }
  .sel .dot {
    border: 6px solid var(--accent);
  }
</style>
