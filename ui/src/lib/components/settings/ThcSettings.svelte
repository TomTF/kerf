<script lang="ts">
  import Button from '../Button.svelte';
  import LinkState from '../LinkState.svelte';
  import NumberField from '../NumberField.svelte';
  import SwitchRow from '../SwitchRow.svelte';
  import { m } from '../../i18n/i18n.svelte';
  import { machine } from '../../machine.svelte';
  import { LIMITS } from '../../profile/profile';
  import { profiles } from '../../profile/profile.svelte';
  import { thcSummary } from '../../thc-format';
  import { defaultThcUrl, thc } from '../../thc.svelte';
  import { edit } from './edit';

  /** The THC: whether the machine has one, where it is, and the output that enables it. */
  let { locked }: { locked: boolean } = $props();

  const t = $derived(m().settings.profile);
  const e = $derived(profiles.active.equipment);
  const tone = $derived(thc.link === 'connected' ? 'ok' : thc.link === 'connecting' ? 'busy' : 'off');

  let url = $state(thc.url);
  // Another machine has another THC.
  $effect(() => {
    url = thc.url;
  });
</script>

<section>
  <SwitchRow label={t.thc} hint={t.thcHint} on={e.thc} disabled={locked} onchange={(v) => edit((d) => (d.equipment.thc = v))} />
</section>
{#if e.thc}
  <section>
    {#if machine.targetKind === 'simulator'}
      <p class="hint">{m().thcPanel.simulated}</p>
    {:else}
      <p class="state"><LinkState text={thcSummary(thc)} {tone} /></p>
      <div class="join">
        <label class="field"><span>{m().thcPanel.address}</span><input class="mono" bind:value={url} placeholder={defaultThcUrl()} spellcheck="false" autocomplete="off" /></label>
        <Button disabled={url.trim() === thc.url} onclick={() => thc.setUrl(url)}>{m().thcPanel.save}</Button>
      </div>
    {/if}
    <NumberField label={t.thcOutput} unit="" int value={e.thcOutput} min={LIMITS.thcOutput.min} max={LIMITS.thcOutput.max} disabled={locked} onchange={(v) => edit((d) => (d.equipment.thcOutput = v))} />
  </section>
{/if}

<style>
  .state {
    margin: 0;
    font-size: 14px;
    color: var(--text-2);
  }
  .join {
    display: flex;
    align-items: end;
    gap: var(--space-2);
  }
  .join .field {
    flex: 1;
  }
</style>
