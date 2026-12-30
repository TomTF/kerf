<script lang="ts">
  /** Einstellungen › Schnittstellen › OneDrive, Google Drive: the folder their program keeps on this computer. */
  import { m } from '../../i18n/i18n.svelte';
  import { places, type Place } from '../../places/places.svelte';
  import Button from '../Button.svelte';
  import SwitchRow from '../SwitchRow.svelte';
  import OpenFiles from './OpenFiles.svelte';

  let { name, place }: { name: string; /** Absent: no folder found. */ place?: Place } = $props();
  const t = $derived(m().places.set);
</script>

{#if place}
  <section class="rows">
    <div class="line wide"><span class="k">{t.folder}</span><span class="v"><strong>{place.root}</strong><small>{t.byItself}</small></span></div>
    <div class="line wide"><span class="k">{t.show}</span><SwitchRow plain label={t.asPlace} on={!places.isHidden(place.id)} onchange={(on) => places.hide(place.id, !on)} /></div>
  </section>
  {#if !places.isHidden(place.id)}<OpenFiles {place} />{/if}
{:else}
  <p class="plain-text">{t.missing(name)}<br />{t.how(name)}</p>
  <div><Button onclick={() => places.look(true)}>{t.lookAgain}</Button></div>
{/if}

<style>
  small {
    font-size: 13px;
    color: var(--text-muted);
  }
  strong {
    font-weight: 600;
  }
</style>
