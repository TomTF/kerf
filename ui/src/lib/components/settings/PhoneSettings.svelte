<script lang="ts">
  /** Einstellungen › Schnittstellen › Handy: the phone that may send photos, and how to part with it. */
  import { m } from '../../i18n/i18n.svelte';
  import { phone } from '../../phone/phone.svelte';
  import Button from '../Button.svelte';

  const t = $derived(m().assist.phone);
  let asking = $state(false);
  /** It did not work. */
  let stuck = $state(false);
</script>

{#if !phone.paired}
  <p>{m().photo.phone.offHint}</p>
{:else if asking}
  <div class="ask" role="alertdialog" aria-label={t.name}>
    <p>{t.forgetAsk}</p>
    <div class="pair">
      <Button onclick={() => (asking = false)}>{m().common.cancel}</Button>
      <Button onclick={async () => (asking = stuck = !(await phone.forget()))}>{t.forgetNow}</Button>
    </div>
    {#if stuck}<p class="warn" role="status">{t.stuck}</p>{/if}
  </div>
{:else}
  <span class="row"><Button variant="text" onclick={() => ((asking = true), (stuck = false))}>{t.forget}</Button></span>
{/if}

<style>
  p {
    margin: 0 0 var(--space-4);
    font-size: 15px;
    line-height: 1.45;
    color: var(--text-2);
  }
  .ask p {
    margin: 0;
  }
  .ask .warn {
    color: var(--warn);
  }
  .ask {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding-bottom: var(--space-4);
  }
  .pair {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 180px));
    gap: var(--space-2);
  }
  .row {
    margin-left: calc(-1 * var(--space-4));
  }
</style>
