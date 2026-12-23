<script lang="ts">
  /**
   * Einstellungen › KI-Unterstützung (concept 13): switch, provider, key or address, model, limit and
   * the sample parts. Each step shows once the one before it is done. Off, only the keys still
   * stored are left, to be removed.
   */
  import { onMount } from 'svelte';
  import { PROVIDERS, type Provider } from '../../assist/backend';
  import { probe } from '../../assist/probe.svelte';
  import { SAMPLES } from '../../assist/samples';
  import { dictation } from '../../dictation/dictation.svelte';
  import { assist } from '../../assist/settings.svelte';
  import { failureText, reach, whoText } from '../../assist/words';
  import { locale, m } from '../../i18n/i18n.svelte';
  import { phone } from '../../phone/phone.svelte';
  import Button from '../Button.svelte';
  import LinkState from '../LinkState.svelte';
  import NumberField from '../NumberField.svelte';
  import SwitchRow from '../SwitchRow.svelte';

  const t = $derived(m().assist);
  const p = $derived(assist.provider);
  const own = $derived(p === 'other' || p === 'local');
  const stored = $derived(p ? assist.hints?.[p] : undefined);
  const accepted = $derived(p ? assist.accepted(p) : null);
  const model = $derived(p ? assist.model(p) : null);
  const score = $derived(p ? assist.score(p) : null);
  const failure = $derived(assist.failure?.provider === p ? assist.failure : null);
  const who = $derived(whoText());
  /** The last run of the sample parts was this model's. */
  const tested = $derived(probe.whose === `${p}|${model?.id}`);

  let key = $state('');
  let address = $state('');
  /** A new key is being entered although one is stored. */
  let editing = $state(false);
  let picking = $state(false);
  let limiting: NumberField | undefined = $state();
  let removing = $state<Provider | null>(null);
  let asking = $state(false);
  let unpairing = $state(false);
  /** It did not work. */
  let stuck = $state(false);

  onMount(() => void assist.look());
  $effect(() => {
    address = p && own ? assist.address(p) : '';
  });

  const hint = $derived.by(() => {
    if (!assist.on) return t.hintOff;
    if (!p) return t.hintProvider;
    if (assist.usable) return t.hintOn;
    return own ? t.hintAddress : t.hintKey;
  });

  function choose(x: Provider) {
    if (x === p) return;
    probe.stop();
    assist.choose(x);
    key = '';
    editing = picking = asking = false;
    removing = null;
  }

  async function check() {
    if (!p) return;
    const change = { ...(key.trim() ? { key } : {}), ...(own && address.trim() !== assist.address(p) ? { address } : {}) };
    if (await assist.check(p, change)) {
      key = '';
      editing = false;
    }
  }

  async function pick() {
    if (!p) return;
    if (!picking && !assist.lists[p] && !(await assist.check(p))) return;
    picking = !picking;
  }

  async function remove() {
    if (removing) await assist.removeKey(removing);
    removing = null;
    editing = false;
  }

  function when(at: number): string {
    const d = new Date(at);
    if (d.toDateString() === new Date().toDateString()) return t.today(d.toLocaleTimeString(locale.lang, { hour: '2-digit', minute: '2-digit' }));
    return d.toLocaleDateString(locale.lang, { day: 'numeric', month: 'numeric', year: 'numeric' });
  }
</script>

{#snippet removal(x: Provider)}
  <div class="ask" role="alertdialog" aria-label={t.keyOf(t.names[x])}>
    <p>{t.askRemove(t.names[x])}</p>
    <div class="pair">
      <Button onclick={() => (removing = null)}>{m().common.cancel}</Button>
      <Button onclick={remove}>{t.removeNow}</Button>
    </div>
  </div>
{/snippet}

<section>
  <SwitchRow
    label={t.turnOn}
    {hint}
    on={assist.on}
    onchange={(v) => {
      if (!v) probe.stop();
      assist.setOn(v);
    }}
  />
</section>

{#if !assist.on}
  {#if PROVIDERS.some((x) => assist.hints?.[x] !== undefined)}
    <section class="rows">
      {#each PROVIDERS.filter((x) => assist.hints?.[x] !== undefined) as x (x)}
        <div class="line">
          <span class="k">{t.kept}</span>
          <span class="v"><strong>{t.keyOf(t.names[x])}</strong></span>
          <Button variant="text" onclick={() => (removing = removing === x ? null : x)}>{t.remove}</Button>
        </div>
        {#if removing === x}{@render removal(x)}{/if}
      {/each}
      {#if assist.failure && assist.failure.kind !== 'cancelled'}<p class="state" role="status"><LinkState text={failureText(assist.failure.kind)} tone="lost" /></p>{/if}
    </section>
  {/if}
{:else}
  <section>
    <h3>{t.provider}</h3>
    <div class="tiles" role="radiogroup" aria-label={t.provider}>
      {#each PROVIDERS as x (x)}
        <button type="button" class="tile" role="radio" aria-checked={x === p} class:sel={x === p} onclick={() => choose(x)}>
          <i class="dot"></i><span><strong>{t.names[x]}</strong><small>{t.what[x]}</small></span>
        </button>
      {/each}
    </div>
    <!-- Before the key: what it is for, and what goes there. -->
    {#if p && (!own || assist.address(p))}<p class="hint">{reach() === 'internet' ? t.sent.internet(who) : t.sent[reach()]}</p>{/if}
    {#if p && dictation.available}<p class="hint">{t.dictateGoes}</p>{/if}
  </section>

  {#if p}
    <section>
      {#if own}
        <form class="fields" onsubmit={(e) => (e.preventDefault(), check())}>
          <label class="field"><span>{t.address}</span><input class="mono" bind:value={address} placeholder="https://…" spellcheck="false" autocomplete="off" /></label>
          {#if p === 'other'}
            <label class="field"><span>{t.keyMaybe}</span><input type="password" bind:value={key} placeholder={stored !== undefined ? `•••• ${stored}` : t.paste} spellcheck="false" autocomplete="off" /></label>
          {/if}
          <Button type="submit" disabled={assist.checking || !address.trim()}>{t.test}</Button>
        </form>
      {:else if stored !== undefined && !editing}
        <h3>{t.keyOf(t.names[p])}</h3>
        <div class="join">
          <span class="secret mono">•••••••••••••••• {stored}</span>
          <Button disabled={assist.checking} onclick={check}>{t.test}</Button>
          <Button onclick={() => (editing = true)}>{t.change}</Button>
        </div>
      {:else}
        <h3>{t.keyOf(t.names[p])}</h3>
        <form class="join" onsubmit={(e) => (e.preventDefault(), check())}>
          <label class="field"><input type="password" bind:value={key} aria-label={t.keyOf(t.names[p])} placeholder={t.paste} spellcheck="false" autocomplete="off" /></label>
          <Button type="submit" disabled={assist.checking || !key.trim()}>{t.test}</Button>
        </form>
      {/if}

      {#if assist.checking}
        <p class="state"><LinkState text={t.testing} tone="busy" /></p>
      {:else if failure && failure.kind !== 'cancelled'}
        <p class="state" role="status"><LinkState text={failureText(failure.kind)} tone="lost" /></p>
        {#if failure.kind === 'server' && failure.detail}<p class="hint">{failure.detail}</p>{/if}
      {:else if accepted !== null && !editing}
        <p class="state"><LinkState text={own ? t.addressOk(when(accepted)) : t.keyOk(when(accepted))} tone="ok" /></p>
      {/if}

      {#if own}
        {#if accepted === null || failure}<p class="hint">{p === 'local' ? t.localHelp : t.addressHelp}</p>{/if}
      {:else if stored === undefined || editing}
        <p class="hint">{t.keyHelp}</p>
        <p class="hint">{t.keyStore}</p>
      {/if}
      {#if editing || (p === 'other' && stored !== undefined)}
        <div class="row">
          {#if editing}<Button variant="quiet" onclick={() => ((editing = false), (key = ''), (assist.failure = null))}>{m().common.cancel}</Button>{/if}
          <Button variant="text" onclick={() => (removing = removing === p ? null : p)}>{t.removeKey}</Button>
        </div>
        {#if removing === p}{@render removal(p)}{/if}
      {/if}
    </section>

    {#if assist.usable && model}
      <section class="rows">
        <div class="line">
          <span class="k">{t.model}</span>
          <span class="v"><strong>{model.name}</strong></span>
          <Button variant="text" disabled={assist.checking || probe.at > 0} onclick={pick}>{t.more}</Button>
        </div>
        {#if picking}
          <div class="list" role="radiogroup" aria-label={t.model}>
            {#each assist.lists[p] ?? [] as x (x.id)}
              <button type="button" role="radio" aria-checked={x.id === model.id} class:sel={x.id === model.id} onclick={() => (assist.setModel(p, x), (picking = false))}>
                <i class="dot"></i><strong>{x.name}</strong>{#if x.name !== x.id}<small>{x.id}</small>{/if}
              </button>
            {/each}
          </div>
        {/if}
        <div class="line">
          <span class="k">{t.samples}</span>
          {#if probe.at}
            <span class="v" role="status"><strong>{t.running(probe.at, SAMPLES.length)}</strong></span>
            <Button variant="text" onclick={() => probe.stop()}>{m().common.cancel}</Button>
          {:else}
            <span class="v">
              {#if score}<strong>{t.score(score.right, score.of)}</strong><small>{t.scoreAt(when(score.at))}</small>
              {:else}<strong>{t.untested}</strong><small>{t.samplesWhat}</small>{/if}
            </span>
            <Button variant="text" onclick={() => (asking = !asking)}>{score ? t.rerun : t.run}</Button>
          {/if}
        </div>
        {#if asking && !probe.at}
          <div class="ask" role="alertdialog" aria-label={t.samples}>
            <p>{assist.limited ? t.askRun(SAMPLES.length, who) : t.askRunLocal(SAMPLES.length)}</p>
            <div class="pair">
              <Button onclick={() => (asking = false)}>{m().common.cancel}</Button>
              <Button variant="primary" onclick={() => ((asking = false), void probe.start())}>{t.runNow}</Button>
            </div>
          </div>
        {/if}
        {#if tested && probe.failure && probe.failure.kind !== 'cancelled'}<p class="state" role="status"><LinkState text={failureText(probe.failure.kind)} tone="lost" /></p>{/if}
        {#if tested && probe.wrong.length}
          <div class="wrong">
            <p class="hint">{t.wrong}</p>
            <ul>{#each probe.wrong as w (w)}<li>{w}</li>{/each}</ul>
          </div>
        {/if}
        {#if phone.paired}
          <div class="line">
            <span class="k">{t.phone.name}</span>
            <span class="v"><strong>{t.phone.paired}</strong><small>{t.phone.pairedHint}</small></span>
            <Button variant="text" onclick={() => ((unpairing = !unpairing), (stuck = false))}>{t.phone.forget}</Button>
          </div>
          {#if unpairing}
            <div class="ask" role="alertdialog" aria-label={t.phone.name}>
              <p>{t.phone.forgetAsk}</p>
              <div class="pair">
                <Button onclick={() => (unpairing = false)}>{m().common.cancel}</Button>
                <Button onclick={async () => (unpairing = stuck = !(await phone.forget()))}>{t.phone.forgetNow}</Button>
              </div>
              {#if stuck}<p class="warn" role="status">{t.phone.stuck}</p>{/if}
            </div>
          {/if}
        {/if}
        {#if assist.limited}
          <div class="line">
            <span class="k">{t.limit}</span>
            <span class="v"><strong>{t.perMonth(assist.limit)}</strong><small>{t.used(assist.used())}</small></span>
            <Button variant="text" onclick={() => limiting?.open()}>{t.more}</Button>
          </div>
          <span class="pad"><NumberField bind:this={limiting} compact label={t.limitLabel} unit="" int value={assist.limit} min={1} max={10000} onchange={(v) => assist.setLimit(v)} /></span>
        {/if}
      </section>
    {/if}
  {/if}
{/if}

<style>
  .tiles {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
    gap: var(--space-2);
  }
  .tile {
    display: flex;
    align-items: flex-start;
    gap: var(--space-3);
    min-height: 64px;
    padding: var(--space-3);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-m);
    background: var(--surface-2);
    color: var(--text);
    font: inherit;
    line-height: 1.35;
    text-align: left;
    cursor: pointer;
  }
  .tile.sel {
    border-color: var(--accent);
    background: var(--accent-bg);
  }
  .dot {
    flex: none;
    width: 18px;
    height: 18px;
    border-radius: 50%;
    border: 2px solid var(--text-muted);
  }
  .sel .dot {
    border: 6px solid var(--accent);
  }
  strong {
    font-weight: 600;
  }
  .tile .dot {
    margin-top: 1px;
  }
  .tile strong {
    display: block;
  }
  small {
    font-size: 13px;
    color: var(--text-muted);
  }
  .fields {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    gap: var(--space-2);
  }
  .fields .field {
    flex: 1 1 220px;
  }
  .join {
    display: flex;
    gap: var(--space-2);
  }
  .join .field,
  .secret {
    flex: 1;
    min-width: 0;
  }
  .secret {
    display: flex;
    align-items: center;
    min-height: var(--touch);
    padding: 0 var(--space-3);
    background: var(--surface-2);
    border-radius: var(--radius-s);
    color: var(--text-2);
    overflow: hidden;
    white-space: nowrap;
  }
  .state {
    margin: 0;
    font-size: 14px;
    color: var(--text-2);
  }
  /* Rows with a line between them, as in a list: name, value, what can be done. */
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
  }
  .rows .state,
  .wrong,
  .ask {
    padding-bottom: var(--space-3);
  }
  .ask {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .ask .warn {
    color: var(--warn);
  }
  .ask p {
    margin: 0;
    font-size: 15px;
    line-height: 1.45;
    color: var(--text-2);
  }
  /* A text button's words stand in line with everything else. */
  section > .row {
    margin-left: calc(-1 * var(--space-4));
  }
  .pair {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 180px));
    gap: var(--space-2);
  }
  .list {
    display: flex;
    flex-direction: column;
    gap: 2px;
    max-height: 300px;
    margin-bottom: var(--space-3);
    overflow-y: auto;
  }
  .list button {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    align-content: center;
    gap: 0 var(--space-3);
    flex: none;
    min-height: var(--touch);
    padding: var(--space-1) var(--space-3);
    border: none;
    border-radius: var(--radius-s);
    background: var(--surface-2);
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .list button.sel {
    background: var(--accent-bg);
  }
  .wrong ul {
    margin: var(--space-1) 0 0;
    padding-left: var(--space-5);
    font-size: 14px;
    line-height: 1.5;
    color: var(--text-2);
  }
  /* Only its keypad is used: the row above shows the value. */
  .pad > :global(.field) {
    display: none;
  }
  @media (max-width: 700px) {
    .line {
      grid-template-columns: minmax(0, 1fr) auto;
    }
    .k {
      grid-column: 1 / -1;
      margin-bottom: calc(-1 * var(--space-2));
      padding-top: var(--space-2);
    }
  }
</style>
