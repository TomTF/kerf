<script lang="ts">
  import { tick, untrack } from 'svelte';
  import Button from '../lib/components/Button.svelte';
  import Card from '../lib/components/Card.svelte';
  import ConnectionPanel from '../lib/components/ConnectionPanel.svelte';
  import LanguageSwitch from '../lib/components/LanguageSwitch.svelte';
  import LaserSettings from '../lib/components/LaserSettings.svelte';
  import LinkState from '../lib/components/LinkState.svelte';
  import { m } from '../lib/i18n/i18n.svelte';
  import { machine } from '../lib/machine.svelte';
  import { nav } from '../lib/nav.svelte';
  import { DEFAULT_THC_URL, thc } from '../lib/thc.svelte';
  import { thcSummary } from '../lib/thc-format';

  /**
   * Einstellungen (E8, concept 11.10): what is set once and rarely changed, reachable whether the
   * machine is connected or not. The machine connection, the THC's address, the laser crosshair and
   * the language, one card each.
   */
  const t = $derived(m().settings);

  /** The chip menu asked for an address: the machine card opens on "Corgi" (made again for a new ask). */
  let address = $state(false);
  let asks = $state(0);
  let laserCard = $state<HTMLElement | null>(null);
  $effect(() => {
    const want = nav.settings;
    if (!want) return;
    untrack(() => {
      nav.settings = null;
      if (want === 'address') {
        address = true;
        asks++;
      } else void tick().then(() => laserCard?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
    });
  });

  let url = $state(thc.url);
  const thcTone = $derived(thc.link === 'connected' ? 'ok' : thc.link === 'connecting' ? 'busy' : 'off');
</script>

<div class="settings">
  <div class="col">
    <Card title={t.machine}>
      {#key asks}<ConnectionPanel start={address ? 'controller' : undefined} />{/key}
    </Card>
    <Card title={t.thc}>
      {#if machine.targetKind === 'simulator'}
        <p class="hint">{m().thcPanel.simulated}</p>
      {:else}
        <p class="state"><LinkState text={thcSummary(thc)} tone={thcTone} /></p>
        <label class="field">
          <span>{m().thcPanel.address}</span>
          <input class="mono" bind:value={url} placeholder={DEFAULT_THC_URL} spellcheck="false" autocomplete="off" />
        </label>
        <div><Button disabled={url.trim() === thc.url} onclick={() => thc.setUrl(url)}>{m().thcPanel.save}</Button></div>
      {/if}
    </Card>
  </div>
  <div class="col">
    <div bind:this={laserCard}>
      <Card title={m().machine.form.laserSetting}>
        <LaserSettings />
      </Card>
    </div>
    <Card title={m().lang.label}>
      <div class="lang"><LanguageSwitch /></div>
    </Card>
  </div>
</div>

<style>
  .settings {
    height: 100%;
    overflow-y: auto;
    padding: var(--space-5) var(--space-6);
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-5);
    align-items: start;
    align-content: start;
    max-width: 1240px;
  }
  .col {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
    min-width: 0;
  }
  .state,
  .hint {
    margin: 0;
    font-size: 14px;
    color: var(--text-2);
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    font-size: 13px;
    color: var(--text-muted);
  }
  input {
    min-height: var(--touch);
    padding: 0 var(--space-3);
    border-radius: 10px;
    border: 1px solid var(--border-strong);
    background: var(--surface-2);
    color: var(--text);
    user-select: text;
  }
  .lang {
    max-width: 320px;
  }
  @media (max-width: 1100px) {
    .settings {
      grid-template-columns: minmax(0, 1fr);
      padding: var(--space-4);
    }
  }
</style>
