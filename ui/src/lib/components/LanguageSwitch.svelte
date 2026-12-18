<script lang="ts">
  /**
   * Deutsch / English. Each name in its own language and the globe in front, so a reader who
   * does not know the language on screen still finds the switch. The choice is kept (setLang).
   */
  import Icon from './Icon.svelte';
  import { LANG_NAMES, LANGS, locale, m, setLang } from '../i18n/i18n.svelte';
</script>

<div class="lang">
  <Icon name="globe" size={20} color="var(--text-muted)" />
  <div class="seg" role="radiogroup" aria-label={m().lang.label}>
    {#each LANGS as l (l)}
      <button type="button" role="radio" lang={l} aria-checked={locale.lang === l} class:sel={locale.lang === l} onclick={() => setLang(l)}>
        {LANG_NAMES[l]}
      </button>
    {/each}
  </div>
</div>

<style>
  .lang {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  /* As the target choice in Maschine › Verbindung. */
  .seg {
    display: flex;
    gap: var(--space-1);
    background: var(--bg);
    border-radius: var(--radius-m);
    padding: 3px;
  }
  .seg button {
    min-width: 104px;
    min-height: var(--touch);
    padding: 0 var(--space-3);
    outline-offset: -2px;
    border: none;
    border-radius: 9px;
    background: transparent;
    color: var(--text-muted);
    font-weight: 600;
    cursor: pointer;
  }
  .seg button.sel {
    background: var(--accent-bg-strong);
    color: var(--text);
  }
</style>
