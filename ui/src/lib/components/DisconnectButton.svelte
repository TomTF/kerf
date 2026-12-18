<script lang="ts">
  import Button from './Button.svelte';
  import { disconnectWarning, type DisconnectChoice } from '../connection';
  import { job } from '../job/job.svelte';
  import { machine } from '../machine.svelte';

  /**
   * "Trennen" (or "Nicht mehr versuchen"). While a job runs it asks first: disconnecting stops a
   * job Kerf sends; a detached SD job may go on without Kerf watching, or be stopped.
   */
  let { label, ondone }: { label: string; ondone?: () => void } = $props();

  let asking = $state(false);
  const warning = $derived(disconnectWarning(job.run, machine.link));

  function disconnect(c: DisconnectChoice | null) {
    asking = false;
    void machine.disconnect(c?.stop ?? true);
    if (c?.stop) job.stoppedOnDisconnect();
    ondone?.();
  }
</script>

{#if asking && warning}
  <div class="ask" role="alertdialog" aria-label="Trennen bestätigen">
    <p>{warning.text}</p>
    <!-- Two ways out are stacked, the one that stops the job last and red. -->
    <div class={warning.choices.length > 1 ? 'stack' : 'pair'}>
      {#if warning.choices.length === 1}<Button autofocus onclick={() => (asking = false)}>Abbrechen</Button>{/if}
      {#each warning.choices as c (c.label)}
        <Button variant={c.stop ? 'danger' : 'secondary'} onclick={() => disconnect(c)}>{c.label}</Button>
      {/each}
      {#if warning.choices.length > 1}<Button autofocus onclick={() => (asking = false)}>Abbrechen</Button>{/if}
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
