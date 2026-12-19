<script lang="ts">
  import ProbePicture from './ProbePicture.svelte';
  import { num } from '../i18n/format';
  import { m } from '../i18n/i18n.svelte';
  import { probeHole } from '../probe-hole.svelte';
  import { CLEAR_CHECKED } from '../probe-hole';

  /**
   * Maschine › Job while the test hole for the laser offset is open (Design-Konzept 11.9): the
   * picture large, with what its marks mean. The flow itself is in the left column (ProbeFlow).
   */
  const t = $derived(m().machine.probeHole);
  const f = $derived(probeHole.flow);
  let w = $state(360);
  let h = $state(240);
  const dia = $derived(f && 'dia' in f ? f.dia : 10);
</script>

<div class="panel">
  <div class="head">
    <strong>{f?.step === 'mid' || f?.step === 'result' ? t.mid.picture : t.title}</strong>
  </div>
  <div class="pic" bind:clientWidth={w} bind:clientHeight={h}>
    {#if w > 0 && h > 0}<ProbePicture width={w} height={h} />{/if}
  </div>
  {#if f?.step === 'mid' || f?.step === 'result'}
    <p class="muted">{t.result.expected}</p>
  {:else}
    <p class="muted">{t.spot.legend(num(dia))}</p>
    <p class="muted">{probeHole.checked ? t.spot.zoneChecked(probeHole.clear) : t.spot.zone(probeHole.clear, CLEAR_CHECKED)}</p>
  {/if}
</div>

<style>
  .panel {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .head {
    display: flex;
    align-items: center;
    min-height: var(--touch);
    font-size: 17px;
  }
  .pic {
    flex: 1 1 200px;
    min-height: 160px;
  }
  .muted {
    margin: 0;
    font-size: 13px;
    line-height: 1.45;
    color: var(--text-muted);
  }
</style>
