<script lang="ts">
  import Button from '../Button.svelte';
  import NumberField from '../NumberField.svelte';
  import SwitchRow from '../SwitchRow.svelte';
  import { plate } from '../../cam/plate.svelte';
  import { m } from '../../i18n/i18n.svelte';
  import { job } from '../../job/job.svelte';
  import { machine } from '../../machine.svelte';
  import { ohmic } from '../../ohmic.svelte';
  import { LIMITS } from '../../profile/profile';
  import { profiles } from '../../profile/profile.svelte';
  import { setup } from '../../setup-state.svelte';

  /**
   * How the torch finds the height of the sheet (Design-Konzept 12.9): the switch of the floating
   * head, and ohmic sensing beside it. Unlike the rest of the profile it can be changed while
   * connected: the contacts show only then, and what they give is measured then.
   */
  const t = $derived(m().settings.probe);
  const e = $derived(profiles.active.equipment);
  const connected = $derived(machine.link === 'connected' && !machine.stale && !!machine.status);
  const pins = $derived(connected ? machine.status!.pins : null);
</script>

{#if job.busy}<p class="lock" role="status">{t.locked}</p>{/if}
<section>
  <SwitchRow label={t.ohmic} hint={t.ohmicHint} on={e.ohmic} disabled={job.busy} onchange={(v) => profiles.update((p) => (p.equipment.ohmic = v))} />
</section>
{#if e.ohmic}
  <section>
    <h3>{t.contacts}</h3>
    {#if pins}
      <dl>
        {#each ['toolsetter', 'probe'] as const as id (id)}
          <div class:on={pins[id]}><dt><span class="dot" aria-hidden="true"></span>{t.names[id]}</dt><dd>{pins[id] ? t.closed : t.open}</dd></div>
        {/each}
      </dl>
      {#if machine.ohmicInput === false}
        <p class="warn" role="status">{t.noInput}</p>
      {:else if !job.busy}
        <!-- Not while a job runs: nobody puts a wire to the torch then, and every probe closes a contact. -->
        <p class="hint">{pins.toolsetter ? t.stuck : t.wire}</p>
      {/if}
    {:else}
      <p class="hint">{t.offline}</p>
    {/if}
  </section>
{/if}
{#if connected}
  <section>
    <div class="row"><Button disabled={!!setup.current.test} onclick={() => setup.testProbe()}><span class="moves-dot"></span>{t.test}</Button></div>
    {#if !job.busy}<p class="hint">{setup.current.test ?? t.testHint}</p>{/if}
  </section>
{/if}
<section>
  <NumberField label={t.travel} value={e.probeOffset} min={LIMITS.probeOffset.min} max={LIMITS.probeOffset.max} disabled={job.busy} onchange={(v) => plate.setOptions({ probeOffset: v })} />
  <p class="hint">{e.ohmic ? t.travelHintOhmic : t.travelHint}</p>
</section>
{#if e.ohmic && connected && machine.targetKind === 'simulator'}
  <section>
    <SwitchRow label={t.simFails} hint={t.simFailsHint} on={ohmic.simFails} disabled={job.busy} onchange={(v) => (ohmic.simFails = v)} />
  </section>
{/if}

<style>
  .lock {
    margin: 0;
    padding: var(--space-3);
    border-radius: var(--radius-s);
    background: var(--surface-2);
    font-size: 14px;
    color: var(--text-2);
  }
  dl {
    margin: 0;
    display: flex;
    flex-direction: column;
  }
  dl div {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 40px;
    color: var(--text-muted);
  }
  dl div + div {
    border-top: 1px solid var(--border);
  }
  dl div.on {
    color: var(--text);
    font-weight: 600;
  }
  dt {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  dd {
    margin: 0;
  }
  .dot {
    width: 10px;
    height: 10px;
    border: 1.5px solid currentcolor;
    border-radius: 50%;
  }
  .on .dot {
    background: currentcolor;
  }
  .warn {
    margin: 0;
    font-size: 14px;
    line-height: 1.45;
    color: var(--warn);
  }
</style>
