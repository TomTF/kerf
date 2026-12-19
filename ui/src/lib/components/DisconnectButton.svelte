<script lang="ts">
  import Button from './Button.svelte';
  import { choiceLocked, disconnectFlow, disconnectWarning, WAIT_FOR_STATUS_MS, type DisconnectChoice } from '../connection';
  import { job } from '../job/job.svelte';
  import { machine } from '../machine.svelte';
  import { notice } from '../notice.svelte';
  import { thc } from '../thc.svelte';
  import { m } from '../i18n/i18n.svelte';

  /**
   * "Trennen" (or "Nicht mehr versuchen"). While a job runs it asks first: disconnecting stops a
   * job Kerf sends; a detached SD job may go on without Kerf watching, or be stopped. Right
   * after a connect, with no report in yet, the stop choice waits up to 1 s for one (or until the
   * machine counts as stale), so the question does not change under the finger. `asking`: the
   * question is open (the menu then leaves out what the question already says).
   */
  let { label, ondone, asking = $bindable(false) }: { label: string; ondone?: () => void; asking?: boolean } = $props();

  /** The question has been open for WAIT_FOR_STATUS_MS. */
  let waitedLong = $state(false);
  $effect(() => {
    waitedLong = false;
    if (!asking) return;
    const t = setTimeout(() => (waitedLong = true), WAIT_FOR_STATUS_MS);
    return () => clearTimeout(t);
  });
  const warning = $derived(
    disconnectWarning({ run: job.run, link: machine.link, adopted: job.adopted, status: machine.status, waited: waitedLong || machine.stale }),
  );

  function disconnect(c: DisconnectChoice | null) {
    asking = false;
    void disconnectFlow(c, {
      disconnect: (stop) => machine.disconnect(stop),
      stopped: () => {
        job.stoppedOnDisconnect();
        thc.forgetArc(); // the reset switched the torch off
      },
      warn: (text) => notice.show(text, null, 'warn'),
    });
    ondone?.();
  }
</script>

{#if asking && warning}
  <div class="ask k-fade" role="alertdialog" aria-label={m().connection.ask.label}>
    <p>{warning.text}</p>
    {#if warning.waiting}<p class="waiting" role="status">{warning.waiting}</p>{/if}
    <!-- Two ways out are stacked, the one that stops the job last and red. -->
    <div class={warning.choices.length > 1 ? 'stack' : 'pair'}>
      {#if warning.choices.length === 1}<Button autofocus onclick={() => (asking = false)}>{m().common.cancel}</Button>{/if}
      {#each warning.choices as c (c.label)}
        <Button variant={c.stop ? 'danger' : 'secondary'} disabled={choiceLocked(warning, c)} onclick={() => disconnect(c)}>{c.label}</Button>
      {/each}
      {#if warning.choices.length > 1}<Button autofocus onclick={() => (asking = false)}>{m().common.cancel}</Button>{/if}
    </div>
  </div>
{:else}
  <Button onclick={() => (warning ? (asking = true) : disconnect(null))}>{label}</Button>
{/if}

<style>
  .ask {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: var(--space-3);
    border-radius: var(--radius-m);
    border: 1px solid var(--border-strong);
    border-left: 4px solid var(--warn);
    background: var(--surface);
  }
  p {
    margin: 0;
    font-size: 15px;
    line-height: 1.45;
  }
  .waiting {
    color: var(--text-muted);
  }
  .pair {
    display: grid;
    grid-template-columns: 1fr 1.4fr;
    gap: var(--space-2);
  }
  .stack {
    display: grid;
    gap: var(--space-2);
  }
</style>
