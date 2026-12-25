<script lang="ts">
  /** Einstellungen › Schnittstellen › Onshape: the key, as far as Kerf shows it, and how much of the yearly allowance was used, the pictures. */
  import { num } from '../../i18n/format';
  import { m } from '../../i18n/i18n.svelte';
  import { draw } from '../../cam/draw.svelte';
  import { nav } from '../../nav.svelte';
  import { FREE_CALLS, onshape } from '../../onshape/onshape.svelte';
  import { failureText } from '../../onshape/words';
  import Button from '../Button.svelte';
  import LinkState from '../LinkState.svelte';
  import SwitchRow from '../SwitchRow.svelte';

  const t = $derived(m().onshape);
  let access = $state('');
  let secret = $state('');
  let removing = $state(false);
  // What went wrong in Zeichnen was said there.
  if (!onshape.busy) onshape.clear();

  async function connect() {
    if (await onshape.connect(access, secret)) access = secret = '';
  }
  async function forget() {
    await onshape.forget();
    removing = false;
  }
  function parts() {
    draw.mode = 'file';
    onshape.goOn();
    nav.sketch = true;
  }
</script>

{#snippet failure()}
  {#if onshape.failure}
    <p class="state" role="status"><LinkState text={failureText(onshape.failure)} tone="lost" /></p>
    {#if onshape.failure.kind === 'server' && onshape.failure.detail}<p class="hint">{onshape.failure.detail}</p>{/if}
  {/if}
{/snippet}

{#if onshape.hint}
  <section class="rows">
    <div class="line">
      <span class="k">{t.key}</span>
      <span class="v"><strong class="mono">•••• {onshape.hint}</strong></span>
      <Button variant="text" onclick={() => (removing = !removing)}>{t.remove} ›</Button>
    </div>
    {#if removing}
      <div class="ask" role="alertdialog" aria-label={t.key}>
        <p>{t.askRemove}</p>
        <div class="pair">
          <Button onclick={() => (removing = false)}>{m().common.cancel}</Button>
          <Button onclick={forget}>{t.remove}</Button>
        </div>
      </div>
    {/if}
    <!-- Not now: a new key comes first. -->
    {#if !onshape.refused}
    <div class="line">
      <span class="k">{t.calls}</span>
      <span class="v"><strong>{t.used(onshape.used())}</strong><small>{t.usedOf(num(FREE_CALLS))}</small></span>
    </div>
    <div class="line pictures">
      <span class="k">{t.pictures}</span>
      <SwitchRow plain label={t.picturesDo} hint={t.picturesHint} on={onshape.withPictures} onchange={(on) => (onshape.withPictures = on)} />
    </div>
    {/if}
  </section>
  {#if !onshape.refused}
    {@render failure()}
    <div><Button variant={removing ? 'secondary' : 'primary'} size="l" onclick={parts}>{t.getParts}</Button></div>
  {/if}
{/if}
{#if onshape.hint === null || (onshape.hint && onshape.refused)}
  <section>
    <h3>{t.how}</h3>
    <ol>{#each t.steps as s (s)}<li>{s}</li>{/each}</ol>
  </section>
  <section>
    <form onsubmit={(e) => (e.preventDefault(), void connect())}>
      <div class="two">
        <label class="field"><span>{t.access}</span><input type="password" bind:value={access} placeholder={m().assist.paste} spellcheck="false" autocomplete="off" /></label>
        <label class="field"><span>{t.secret}</span><input type="password" bind:value={secret} placeholder={m().assist.paste} spellcheck="false" autocomplete="off" /></label>
      </div>
      <Button type="submit" variant="primary" size="l" disabled={onshape.busy !== null || !access.trim() || !secret.trim()}>{t.connect}</Button>
    </form>
    {#if onshape.busy === 'connect'}<p class="state"><LinkState text={t.testing} tone="busy" /></p>{:else}{@render failure()}{/if}
    <p class="hint">{t.keyStore}</p>
  </section>
{:else if onshape.hint === undefined && onshape.failure}
  {@render failure()}
  <div><Button onclick={() => (onshape.clear(), void onshape.look())}>{t.retry}</Button></div>
{/if}

<style>
  form {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-3);
  }
  .two {
    width: 100%;
  }
  ol {
    margin: 0;
    padding-left: var(--space-5);
    line-height: 1.5;
    color: var(--text-2);
  }
  li + li {
    margin-top: var(--space-1);
  }
  strong {
    font-weight: 600;
  }
  small {
    font-size: 13px;
    color: var(--text-muted);
  }
  .state {
    margin: 0;
    font-size: 14px;
    color: var(--text-2);
  }
  section.rows.rows {
    gap: 0;
    border-bottom: 1px solid var(--border);
  }
  .line {
    display: grid;
    grid-template-columns: 116px minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--space-3);
    min-height: 56px;
    border-top: 1px solid var(--border);
  }
  .line.pictures {
    grid-template-columns: 116px minmax(0, 1fr);
  }
  /* A text button's words end where the rows end. */
  .line > :global(.btn) {
    margin-right: calc(-1 * var(--space-4));
  }
  .k {
    font-size: 14px;
    color: var(--text-muted);
  }
  .v {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0 var(--space-3);
    min-width: 0;
    padding: var(--space-2) 0;
    text-wrap: balance;
  }
  .ask {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding-bottom: var(--space-3);
  }
  .ask p {
    margin: 0;
    font-size: 15px;
    line-height: 1.45;
    color: var(--text-2);
  }
  .pair {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 180px));
    gap: var(--space-2);
  }
</style>
