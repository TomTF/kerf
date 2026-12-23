<script lang="ts">
  /** "KI-Unterstützung" in the web demo: why it is not there, and where it is. */
  import { m } from '../../i18n/i18n.svelte';

  const t = $derived(m().assist.away);
  const REPO = 'https://github.com/TomTF/kerf';
</script>

<section>
  <h3>{t.title}</h3>
  <p>{t.why}</p>
  <p>{t.what}</p>
  <div class="links">
    <a href="{REPO}/wiki/AI-examples" target="_blank" rel="noopener">{t.examples} ›</a>
    <a href="{REPO}/releases" target="_blank" rel="noopener">{t.app} ›</a>
  </div>
</section>

<style>
  section {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  h3 {
    margin: 0;
    font-size: 16px;
    font-weight: 600;
  }
  p {
    margin: 0;
    max-width: 60ch;
    line-height: 1.5;
  }
  .links {
    display: flex;
    flex-wrap: wrap;
    gap: 0 var(--space-6);
  }
  a {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch);
    color: var(--accent);
    font-weight: 600;
    text-decoration: none;
  }
  a:hover {
    text-decoration: underline;
  }
</style>
