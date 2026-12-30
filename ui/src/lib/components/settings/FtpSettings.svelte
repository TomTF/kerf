<script lang="ts">
  /**
   * Einstellungen › Schnittstellen › an FTP server: where it is and who signs in. The password goes
   * out only once the way is encrypted, or the operator agreed that it is not.
   */
  import { m } from '../../i18n/i18n.svelte';
  import type { Failure } from '../../places/backend';
  import { hostOf, places, troubleText, type Server } from '../../places/places.svelte';
  import Button from '../Button.svelte';
  import LinkState from '../LinkState.svelte';
  import OpenFiles from './OpenFiles.svelte';

  let { server, onclose }: { /** Absent: a new one. */ server?: Server; onclose: (id: string | null) => void } = $props();
  const t = $derived(m().places.set);
  let editing = $state(false);
  let removing = $state(false);
  let busy = $state(false);
  let failure = $state.raw<Failure | null>(null);
  let form = $state({ address: '', name: '', user: '', password: '' });
  /** What was agreed to for the address typed. */
  let agreed = $state<{ plain: boolean; cert: string | null }>({ plain: false, cert: null });
  const place = $derived(server ? places.all.find((p) => p.id === server.id) : undefined);
  const ready = $derived(!busy && !!form.address.trim() && !!form.user.trim());
  const asks = $derived(failure && (failure.kind === 'plain' || failure.kind === 'cert' || failure.kind === 'changed') ? failure : null);

  function edit() {
    if (!server) return;
    form = { address: server.address, name: server.name, user: server.user, password: '' };
    agreed = { plain: server.plain, cert: server.cert };
    failure = null;
    removing = false;
    editing = true;
  }
  /** Another server: nothing was agreed to for that one. */
  function moved() {
    if (server && form.address.trim() === server.address) agreed = { plain: server.plain, cert: server.cert };
    else agreed = { plain: false, cert: null };
    failure = null;
  }
  async function connect(more: Partial<typeof agreed> = {}) {
    // A server that shows a certificate encrypts.
    agreed = { ...agreed, ...more };
    busy = true;
    failure = null;
    const id = server?.id ?? crypto.randomUUID().slice(0, 12);
    failure = await places.connect({ ...form, ...agreed }, id);
    busy = false;
    if (failure) return;
    form.password = '';
    editing = false;
    if (!server) onclose(id);
  }
  function cancel() {
    form.password = '';
    failure = null;
    editing = false;
    if (!server) onclose(null);
  }
  async function remove() {
    if (!server) return;
    failure = await places.forget(server.id);
    if (!failure) onclose(null);
  }
  const said = (f: Failure) => troubleText({ ...f, place: form.name.trim() || hostOf(form.address) || t.server, of: 'ftp', ftp: null, what: 'folder' });
</script>

{#snippet wrong()}
  {#if failure && !asks}
    <p class="state" role="status"><LinkState text={said(failure)} tone="lost" /></p>
    {#if failure.kind === 'offline' || failure.kind === 'timeout'}<p class="hint">{m().places.trouble.serverHint}</p>
    {:else if failure.detail}<p class="hint">{failure.detail}</p>{/if}
  {/if}
{/snippet}

{#if server && !editing}
  <section class="rows">
    <div class="line"><span class="k">{t.address}</span><span class="v"><strong class="mono">{server.address}</strong></span><Button variant="text" label="{t.address}: {t.change}" onclick={edit}>{t.change} ›</Button></div>
    <div class="line"><span class="k">{t.login}</span><span class="v"><strong>{server.user}</strong><small>{server.plain ? t.insecure : t.secure}</small></span><Button variant="text" label="{t.login}: {t.change}" onclick={edit}>{t.change} ›</Button></div>
    <div class="line"><span class="k">{t.server}</span><span class="v"><strong>{t.inKerf}</strong><small>{t.serverStays}</small></span><Button variant="text" onclick={() => (removing = !removing)}>{t.remove} ›</Button></div>
    {#if removing}
      <div class="asks" role="alertdialog" aria-label={t.remove}>
        <p>{t.askRemove(server.name)}</p>
        <div class="pair"><Button onclick={() => (removing = false)}>{m().common.cancel}</Button><Button onclick={remove}>{t.remove}</Button></div>
        {@render wrong()}
      </div>
    {/if}
  </section>
  {#if place}<OpenFiles {place} quiet={removing} />{/if}
{:else if asks}
  <div class="ask" role="alertdialog" aria-label={asks.kind === 'plain' ? t.plainTitle : asks.kind === 'cert' ? t.certTitle : t.changedTitle}>
    <p><strong>{asks.kind === 'plain' ? t.plainTitle : asks.kind === 'cert' ? t.certTitle : t.changedTitle}</strong>{asks.kind === 'plain' ? t.plain : asks.kind === 'cert' ? t.cert : t.changed}</p>
    {#if asks.kind !== 'plain'}<details><summary>{t.print}</summary><p class="mono print">{asks.detail}</p></details>{/if}
    <div class="pair">
      <Button onclick={() => (failure = null)}>{m().common.cancel}</Button>
      {#if asks.kind === 'plain'}<Button onclick={() => connect({ plain: true })}>{t.plainGo}</Button>
      {:else}{@const cert = asks.detail}<Button onclick={() => connect({ cert, plain: false })}>{t.certGo}</Button>{/if}
    </div>
  </div>
{:else}
  <form onsubmit={(e) => (e.preventDefault(), void connect())}>
    <div class="two">
      <label class="field"><span>{t.address}</span><input bind:value={form.address} oninput={moved} placeholder={t.addressHint} spellcheck="false" autocomplete="off" autocapitalize="off" /></label>
      <label class="field"><span>{t.name}</span><input bind:value={form.name} placeholder={t.nameHint} maxlength="40" autocomplete="off" /></label>
      <label class="field"><span>{t.user}</span><input bind:value={form.user} spellcheck="false" autocomplete="off" autocapitalize="off" /></label>
      <label class="field"><span>{t.password}</span><input type="password" bind:value={form.password} placeholder={server ? t.again : ''} autocomplete="off" /></label>
    </div>
    <div class="pair">
      <Button onclick={cancel}>{m().common.cancel}</Button>
      <Button type="submit" variant="primary" disabled={!ready}>{t.connect}</Button>
    </div>
    {#if busy}<p class="state" role="status"><LinkState text={t.testing} tone="busy" /></p>{:else}{@render wrong()}{/if}
    <p class="hint">{t.keyStore}</p>
  </form>
{/if}

<style>
  form {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  small {
    font-size: 13px;
    color: var(--text-muted);
  }
  strong {
    font-weight: 600;
  }
  .state {
    margin: 0;
    font-size: 15px;
    color: var(--text-2);
  }
  .state :global(.text) {
    white-space: normal;
  }
  .ask {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: 14px;
    border-radius: var(--radius-m);
    background: color-mix(in srgb, var(--warn) 12%, var(--bg));
  }
  /* On the tint a quiet button needs an edge (dark theme). */
  .ask :global(.btn) {
    border-color: var(--text-muted);
  }
  .ask p {
    margin: 0;
    font-size: 14px;
    line-height: 1.45;
    color: var(--text-2);
  }
  .ask p strong {
    display: block;
    font-size: 16px;
    color: var(--text);
  }
  summary {
    min-height: var(--touch);
    display: flex;
    align-items: center;
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
  }
  summary::before {
    content: '▾';
    margin-right: var(--space-2);
  }
  .print {
    overflow-wrap: anywhere;
    font-size: 13px;
  }
</style>
