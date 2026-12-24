<script lang="ts">
  /**
   * One button per language. Each name in its own language and the globe in front, so a reader who
   * does not know the language on screen still finds the switch. The choice is kept (setLang).
   */
  import Icon from './Icon.svelte';
  import { LANGS, locale, m, setLang } from '../i18n/i18n.svelte';
  import { LANGUAGES } from '../i18n/languages';
</script>

<div class="lang">
  <Icon name="globe" size={20} color="var(--text-muted)" />
  <div class="seg" role="radiogroup" aria-label={m().lang.label}>
    {#each LANGS as l (l)}
      <button type="button" role="radio" lang={l} aria-checked={locale.lang === l} class:sel={locale.lang === l} onclick={() => setLang(l)}>
        {LANGUAGES[l].name}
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
  /* As the target choice in Maschine › Verbindung; many languages take a second row. */
  .seg {
    flex-wrap: wrap;
  }
</style>
