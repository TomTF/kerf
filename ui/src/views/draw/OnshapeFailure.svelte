<script lang="ts">
  /** Why Onshape gave nothing, and what helps: another try, the key, or a file instead. */
  import Button from '../../lib/components/Button.svelte';
  import LinkState from '../../lib/components/LinkState.svelte';
  import { m } from '../../lib/i18n/i18n.svelte';
  import { nav } from '../../lib/nav.svelte';
  import { onshape } from '../../lib/onshape/onshape.svelte';
  import { failureText } from '../../lib/onshape/words';

  let { onfile }: { /** Where no other button opens a file. */ onfile?: () => void } = $props();
  const t = $derived(m().onshape);
  const f = $derived(onshape.failure);
</script>

{#if f}
  <div class="failure" role="status">
    <LinkState text={failureText(f)} tone="lost" />
    {#if f.kind === 'key' || f.kind === 'access'}
      <Button variant="text" onclick={() => (nav.settings = 'interfaces')}>{t.newKey} ›</Button>
    {:else if f.kind === 'limit'}
      {#if onfile}<Button variant="text" onclick={onfile}>{m().draw.file.open} ›</Button>{/if}
    {:else if f.kind !== 'gone'}
      <Button variant="text" onclick={() => onshape.retry()}>{t.retry} ›</Button>
    {/if}
  </div>
  {#if f.kind === 'server' && f.detail}<p>{f.detail}</p>{/if}
{/if}

<style>
  .failure {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0 var(--space-4);
    min-height: var(--touch);
    line-height: 1.4;
  }
  .failure > :global(.state) {
    flex: 1 1 260px;
  }
  .failure > :global(.btn) {
    flex: none;
    padding: 0;
  }
  p {
    margin: 0;
    font-size: 13px;
    color: var(--text-muted);
    overflow-wrap: anywhere;
  }
</style>
