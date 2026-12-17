<script lang="ts">
  import Button from './Button.svelte';
  import { disconnectWarning } from '../connection';
  import { job } from '../job/job.svelte';
  import { machine } from '../machine.svelte';

  /**
   * "Trennen" (or "Nicht mehr versuchen"). While a job runs it asks first: disconnecting stops a
   * job Kerf sends, and leaves a detached SD job running without Kerf watching.
   */
  let { label, ondone }: { label: string; ondone?: () => void } = $props();

  let asking = $state(false);
  const warning = $derived(disconnectWarning(job.run));

  function disconnect() {
    asking = false;
    void machine.disconnect();
    ondone?.();
  }
</script>

{#if asking && warning}
  <div class="ask" role="alertdialog" aria-label="Trennen bestätigen">
    <p>{warning.text}</p>
    <div class="pair">
      <Button autofocus onclick={() => (asking = false)}>Abbrechen</Button>
      <Button variant={warning.stops ? 'danger' : 'secondary'} onclick={disconnect}>{warning.confirm}</Button>
    </div>
  </div>
{:else}
  <Button onclick={() => (warning ? (asking = true) : disconnect())}>{label}</Button>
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
</style>
