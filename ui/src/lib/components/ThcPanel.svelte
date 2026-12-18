<script lang="ts">
  import Button from './Button.svelte';
  import Icon from './Icon.svelte';
  import NumberField from './NumberField.svelte';
  import { formatSeconds } from '../machine-format';
  import { machine } from '../machine.svelte';
  import { DEFAULT_THC_URL, thc } from '../thc.svelte';
  import { formatOffset, formatVolts, signalText, thcFaults, thcPhase } from '../thc-format';

  const st = $derived(thc.stale ? null : thc.status);
  const faults = $derived(st ? thcFaults(st) : []);
  const simulated = $derived(machine.targetKind === 'simulator');

  // Edited values; reset to the THC's whenever it sends new settings.
  let volts = $state(120);
  let pierce = $state(500);
  $effect(() => {
    volts = thc.settings?.targetVolts ?? 120;
    pierce = thc.settings?.pierceDelayMs ?? 500;
  });
  const changed = $derived(!!thc.settings && (volts !== thc.settings.targetVolts || pierce !== thc.settings.pierceDelayMs));
  const canEdit = $derived(thc.editable && !!thc.settings);
  const lockReason = $derived(
    !thc.settings
      ? 'Einstellungen nicht gelesen'
      : thc.status?.enable && thc.status.code === 0
        ? 'Gesperrt, THC meldet Störung'
        : !thc.off
          ? 'Gesperrt, Schnitt läuft'
          : !thc.editable
            ? 'Gesperrt, Job läuft'
            : null,
  );
  let saving = $state(false);
  let saveError = $state<string | null>(null);

  let url = $state(thc.url);

  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(v * 10) / 10));

  async function save() {
    saving = true;
    // Only what was changed here: a value changed at the THC meanwhile must stay as it is.
    const values: Record<string, number> = {};
    if (volts !== thc.settings?.targetVolts) values.targetVolts = volts;
    if (pierce !== thc.settings?.pierceDelayMs) values.pierceDelayMs = pierce;
    saveError = await thc.set(values);
    saving = false;
  }
</script>

<div class="thc">
  {#if thc.link !== 'connected'}
    <div class="off" class:lost={thc.link === 'off' && machine.link === 'connected'} role="status">
      <p class="head">
        <span class="dot"></span>
        <strong>{thc.link === 'connecting' ? 'Verbinde mit dem THC …' : 'THC nicht verbunden'}</strong>
      </p>
      {#if machine.link !== 'connected'}
        <p>Zuerst die Maschine verbinden.</p>
      {:else if thc.link === 'off'}
        <p>Keine Antwort vom THC. Neuer Versuch alle 5 s.</p>
      {/if}
      <p class="hint">Der THC regelt trotzdem weiter. Kerf zeigt nur keine Spannung an und kann nichts einstellen.</p>
      {#if thc.error && thc.link === 'off'}<p class="hint detail">{thc.error}</p>{/if}
      {#if thc.link === 'off' && machine.link === 'connected'}
        <div><Button onclick={() => thc.retryNow()}>Jetzt verbinden</Button></div>
      {/if}
    </div>
  {:else}
    <div class="live">
      <div class="big">
        <span class="label">Lichtbogenspannung</span>
        {#if st?.arcOk}
          <span class="mono volts">{formatVolts(st.volts)}<small> V</small></span>
        {:else}
          <span class="volts none">kein Lichtbogen</span>
        {/if}
        <span class="phase">{thc.stale ? 'Keine Daten vom THC' : st ? thcPhase(st) : '…'}</span>
      </div>
      <!-- Whether the arc stands, the big line above says (volts or "kein Lichtbogen"). -->
      <dl>
        <div><dt>Soll</dt><dd class="mono">{formatVolts(st?.target)} V</dd></div>
        <div><dt>Korrektur</dt><dd>{formatOffset(st?.offset)}</dd></div>
        <div><dt>Freigabe</dt><dd>{st ? (st.enable ? 'an' : 'aus') : '–'}</dd></div>
        {#if !simulated}<div><dt>WLAN</dt><dd>{st ? signalText(st.rssi) : '–'}</dd></div>{/if}
      </dl>
    </div>
    {#each faults as f (f)}<p class="fault" role="alert">{f}</p>{/each}

    <section class="set" class:locked={!canEdit} aria-label="Einstellungen">
      <div class="sethead">
        <span class="label">Einstellungen</span>
        {#if lockReason}<span class="why"><Icon name="lock" size={16} />{lockReason}</span>{/if}
      </div>
      {#if thc.settingsError}
        <div class="row">
          <p class="fault">Einstellungen nicht lesbar: {thc.settingsError}</p>
          <Button onclick={() => thc.loadSettings()}>Neu lesen</Button>
        </div>
      {/if}
      <div class="field">
        <span>Soll-Spannung</span>
        <div class="step">
          <Button disabled={!canEdit} label="0,5 V weniger" onclick={() => (volts = clamp(volts - 0.5, 50, 220))}><Icon name="minus" size={22} /></Button>
          <!-- A tap on the value opens the keypad; − and + step by 0,5 V. -->
          <span class="val" class:pending={volts !== thc.settings?.targetVolts}>
            <NumberField compact label="Soll-Spannung" unit="V" value={volts} min={50} max={220} disabled={!canEdit} onchange={(v) => (volts = clamp(v, 50, 220))} />
          </span>
          <Button disabled={!canEdit} label="0,5 V mehr" onclick={() => (volts = clamp(volts + 0.5, 50, 220))}><Icon name="plus" size={22} /></Button>
        </div>
      </div>
      <!-- Not the material's "Einstechzeit" (the machine waits that, in the job): the THC only
           holds the height this long after the arc stands, then it regulates. Seconds like there. -->
      <div class="field">
        <span>THC wartet nach dem Zünden<small class="sub">dann regelt er die Höhe</small></span>
        <div class="step">
          <Button disabled={!canEdit} label="0,05 s weniger" onclick={() => (pierce = clamp(pierce - 50, 0, 5000))}><Icon name="minus" size={22} /></Button>
          <span class="val" class:pending={pierce !== thc.settings?.pierceDelayMs}>
            <NumberField compact label="THC wartet nach dem Zünden" unit="s" value={pierce / 1000} min={0} max={5} disabled={!canEdit} onchange={(v) => (pierce = Math.round(v * 1000))} />
          </span>
          <Button disabled={!canEdit} label="0,05 s mehr" onclick={() => (pierce = clamp(pierce + 50, 0, 5000))}><Icon name="plus" size={22} /></Button>
        </div>
      </div>
      <div class="row">
        <Button variant="primary" disabled={!canEdit || !changed || saving} onclick={save}>{saving ? 'Wird gesendet …' : 'Am THC übernehmen'}</Button>
        {#if canEdit}<span class="hint">{changed ? 'Geändert, noch nicht am THC' : 'Keine Änderung'}</span>{/if}
      </div>
      {#if saveError}<p class="fault" role="alert">{saveError}</p>{/if}
    </section>
  {/if}

  {#if machine.targetKind !== 'simulator'}
    <label class="addr">
      <span>Adresse des THC</span>
      <div class="row">
        <input class="mono" bind:value={url} placeholder={DEFAULT_THC_URL} spellcheck="false" autocomplete="off" />
        <Button disabled={url.trim() === thc.url} onclick={() => thc.setUrl(url)}>Speichern</Button>
      </div>
    </label>
  {:else}
    <p class="hint">THC im Simulator, kein echtes Gerät angeschlossen.</p>
  {/if}
</div>

<style>
  .thc {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }
  .off {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .head {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  .dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: var(--text-muted);
  }
  .lost .dot {
    background: var(--warn);
  }
  .lost .head strong {
    color: var(--warn);
  }
  .detail {
    font-size: 12px;
  }
  p {
    margin: 0;
    font-size: 14px;
    line-height: 1.45;
  }
  .hint {
    font-size: 13px;
    color: var(--text-muted);
  }
  .label {
    font-size: 13px;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--text-muted);
  }
  .live {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: var(--space-5);
    align-items: start;
  }
  .big {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }
  .volts {
    font-size: 40px;
    font-weight: 700;
    line-height: 1.1;
  }
  .volts.none {
    font-size: 20px;
    font-weight: 600;
    line-height: 1.6;
    color: var(--text-2);
  }
  .volts small {
    font-size: 18px;
    color: var(--text-2);
  }
  .phase {
    font-size: 15px;
    font-weight: 600;
  }
  dl {
    margin: 0;
    display: grid;
    gap: 6px;
    font-size: 14px;
  }
  dl div {
    display: flex;
    justify-content: space-between;
    gap: var(--space-3);
  }
  dt {
    color: var(--text-muted);
  }
  dd {
    margin: 0;
    font-weight: 600;
  }
  .fault {
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--warn);
    border-radius: var(--radius-s);
  }
  .set {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding-top: var(--space-3);
    border-top: 1px solid var(--border);
  }
  .field {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    font-size: 14px;
  }
  .step {
    display: grid;
    grid-template-columns: 56px 110px 56px;
    align-items: center;
    gap: var(--space-2);
  }
  .val {
    font-size: 18px;
    font-weight: 700;
  }
  .val.pending :global(.value) {
    color: var(--warn);
  }
  .locked .val :global(.value) {
    color: var(--text-muted);
  }
  .sub {
    display: block;
    font-size: 13px;
    color: var(--text-muted);
  }
  .sethead {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .why {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
    color: var(--text-2);
  }
  .row {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    flex-wrap: wrap;
  }
  .addr {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    font-size: 13px;
    color: var(--text-muted);
  }
  .addr .row {
    flex-wrap: nowrap;
  }
  input {
    flex: 1;
    min-width: 0;
    min-height: var(--touch);
    padding: 0 var(--space-3);
    border-radius: 10px;
    border: 1px solid var(--border-strong);
    background: var(--surface-2);
    color: var(--text);
    user-select: text;
  }
</style>
