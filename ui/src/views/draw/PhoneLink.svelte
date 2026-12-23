<script lang="ts">
  /** The QR code that opens the page on the phone, large over the canvas, and whether a phone is there. */
  import { onMount } from 'svelte';
  import Button from '../../lib/components/Button.svelte';
  import { m } from '../../lib/i18n/i18n.svelte';
  import { phone } from '../../lib/phone/phone.svelte';

  const t = $derived(m().assist.phone);

  onMount(() => {
    void phone.show();
    return () => phone.hide();
  });
</script>

<div class="link">
  {#if !phone.trouble}
    <div class="code" class:done={phone.here}>
      {#if phone.link}
        <svg viewBox="0 0 {phone.link.qr.size} {phone.link.qr.size}" role="img" aria-label={t.code} shape-rendering="crispEdges"><path d={phone.link.qr.path} /></svg>
      {/if}
    </div>
  {/if}
  <!-- Always as high as its longest words: the code stays where a camera is aimed at it. -->
  <div class="words" role="status">
    {#if phone.trouble}
      <h3>{phone.trouble === 'network' ? t.noNetwork : t.failed}</h3>
    {:else}
      <h3>{phone.here ? t.here : phone.lost ? t.lost : t.scan}</h3>
      <p>{phone.here ? t.hereHint : phone.lost ? t.lostHint : phone.paired ? t.known : t.scanHint}</p>
      {#if !phone.here && !phone.lost && !phone.paired}<p>{t.allow}</p>{/if}
    {/if}
  </div>
  <div class="foot">
    {#if phone.trouble}<Button onclick={() => void phone.show()}>{m().assist.retry}</Button>{/if}
    <Button onclick={() => (phone.open = false)}>{t.back}</Button>
  </div>
</div>

<style>
  .link {
    position: absolute;
    inset: 0;
    z-index: 3;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-4);
    padding: var(--space-4);
    background: var(--canvas);
    border-radius: var(--radius-l);
    text-align: center;
  }
  /* Dark on light in every theme, or a camera does not read it. */
  .code {
    flex: 0 1 300px;
    min-height: 0;
    aspect-ratio: 1;
    background: var(--qr-paper);
    border-radius: var(--radius-m);
    overflow: hidden;
  }
  /* A phone is there: the next thing to do is on it. */
  .code.done {
    opacity: 0.35;
  }
  svg {
    display: block;
    width: 100%;
    height: 100%;
    fill: var(--qr-ink);
  }
  .foot {
    flex: none;
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: minmax(120px, 1fr);
    gap: var(--space-2);
  }
  .words {
    flex: none;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    max-width: 460px;
    min-height: 76px;
  }
  h3,
  p {
    margin: 0;
    line-height: 1.4;
  }
  h3 {
    font-size: 17px;
    font-weight: 600;
  }
  p {
    color: var(--text-muted);
    font-size: 14px;
  }
</style>
