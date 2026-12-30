<script lang="ts">
  /** Why Onshape gave nothing, and what helps: another try, the key, or a file instead. */
  import Button from '../../lib/components/Button.svelte';
  import TroubleLine from './TroubleLine.svelte';
  import { m } from '../../lib/i18n/i18n.svelte';
  import { nav } from '../../lib/nav.svelte';
  import { failureText, onshape } from '../../lib/onshape/onshape.svelte';

  let { onfile }: { /** Where no other button opens a file. */ onfile?: () => void } = $props();
  const t = $derived(m().onshape);
  const f = $derived(onshape.failure);
</script>

{#if f}
  <TroubleLine text={failureText(f)} hint={f.kind === 'server' ? f.detail : ''}>
    {#if f.kind === 'key' || f.kind === 'access'}
      <Button variant="text" onclick={() => ((nav.interface = 'onshape'), (nav.settings = 'interfaces'))}>{t.newKey} ›</Button>
    {:else if f.kind === 'limit'}
      {#if onfile}<Button variant="text" onclick={onfile}>{m().draw.file.open} ›</Button>{/if}
    {:else if f.kind !== 'gone'}
      <Button onclick={() => onshape.retry()}>{t.retry}</Button>
    {/if}
  </TroubleLine>
{/if}
