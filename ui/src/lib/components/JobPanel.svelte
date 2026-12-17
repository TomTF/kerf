<script lang="ts">
  import { thc } from '../thc.svelte';
  import { formatVolts, jobThcTarget, thcFaults, thcPhase } from '../thc-format';
  import Button from './Button.svelte';
  import Icon from './Icon.svelte';
  import JobPreview from './JobPreview.svelte';
  import { job } from '../job/job.svelte';
  import { machine } from '../machine.svelte';

  let { onsimulate }: { onsimulate: () => void } = $props();

  let fileInput: HTMLInputElement | undefined = $state();
  let confirming = $state(false);

  const p = $derived(job.program);
  const idle = $derived(machine.link === 'connected' && machine.status?.state.kind === 'idle' && !machine.stale);
  const running = $derived(job.run === 'running');
  /** Connected to the simulator: the confirmation says so, so it is never taken for a real cut. */
  const simulated = $derived(machine.targetKind === 'simulator');
  /** The job switches the THC on (M62/M64 P0). */
  const usesThc = $derived(!!job.program?.moves.some((m) => m.thc));
  const thcFaultList = $derived(thc.status && !thc.stale ? thcFaults(thc.status) : []);
  /** Set point the job was made for (Kerf jobs only). */
  const jobTarget = $derived(jobThcTarget(job.text));
  const targetDiffers = $derived(jobTarget !== null && !!thc.status && Math.abs(thc.status.target - jobTarget) > 0.05);
  /** The THC is fine apart from its set point: offer to set the job's one before the start. */
  const offerSet = $derived(
    usesThc &&
      targetDiffers &&
      thc.link === 'connected' &&
      !thc.stale &&
      !!thc.status &&
      !thcFaultList.length &&
      thc.status.code === 0 &&
      !thc.status.enable,
  );
  let targetBusy = $state(false);
  let targetError = $state<string | null>(null);

  /** Sets the job's THC set point, checks the THC took it, then starts. */
  async function setAndStart() {
    if (jobTarget === null) return;
    targetBusy = true;
    targetError = await thc.set({ targetVolts: jobTarget });
    targetBusy = false;
    if (targetError) return;
    const read = thc.settings?.targetVolts;
    if (read === undefined || Math.abs(read - jobTarget) > 0.05) {
      targetError = `THC meldet ${formatVolts(read)} V zurück`;
      return;
    }
    start();
  }
  const rotationText = (deg: number) =>
    `${Math.abs(deg).toLocaleString('de-AT', { maximumFractionDigits: 2 })}° ${deg > 0 ? 'gegen den Uhrzeigersinn' : 'im Uhrzeigersinn'}`;
  /** SD job after a reconnect: progress straight from the controller's report. */
  const detachedPct = $derived(job.run === 'detached' ? (machine.status?.sd?.percent ?? null) : null);
  const travelOk = $derived(job.checks?.summary[0]?.ok ?? false);
  const canStart = $derived(idle && !running && !!p && job.errors.length === 0 && job.wco !== null && !machine.offsetPending);
  const startHint = $derived(
    !p
      ? ''
      : job.errors.length
        ? `${job.errors.length} Fehler – erst in der Simulation ansehen`
        : machine.link !== 'connected'
          ? 'Nicht verbunden'
          : !idle
            ? 'Maschine nicht bereit (entsperren oder Referenzfahrt)'
            : machine.offsetPending
              ? 'Neuer Nullpunkt wird übernommen …'
              : '',
  );

  function minutes(s: number): string {
    const m = Math.floor(s / 60);
    return `${m}:${String(Math.round(s % 60)).padStart(2, '0')}`;
  }

  async function onfile(e: Event) {
    const file = (e.currentTarget as HTMLInputElement).files?.[0];
    if (file) await job.loadFile(file);
    (e.currentTarget as HTMLInputElement).value = '';
    confirming = false;
  }

  /** Scrolls the confirmation into view: it opens at the bottom of the panel. */
  function reveal(node: HTMLElement) {
    node.scrollIntoView({ block: 'nearest' });
  }

  function start() {
    confirming = false;
    job.start();
  }
</script>

<input bind:this={fileInput} type="file" accept=".nc,.gcode,.ngc,.tap,.txt" hidden onchange={onfile} />

{#if !p}
  <div class="empty">
    <p>Noch kein Job geladen.</p>
    <p class="muted">G-Code aus Fusion (Plasma-Post) oder aus Kerf öffnen. Vor dem Start lässt er sich in der Simulation abspielen.</p>
    <Button variant="primary" onclick={() => fileInput?.click()}><Icon name="library" size={18} />G-Code öffnen</Button>
  </div>
{:else}
  <div class="job">
    <div class="head">
      <span class="name" title={job.name}>{job.name}</span>
      <Button disabled={running} onclick={() => fileInput?.click()}>Anderer Job</Button>
    </div>
    {#if job.resumedAt}
      <div class="resumed">
        <div>
          <strong>Fortsetzung ab Kontur {job.resumedAt}</strong>
          <span>Nullpunkt und Drehung nicht ändern, sonst landet der Rest an der falschen Stelle.</span>
        </div>
        <Button disabled={job.busy} onclick={() => job.restoreFull()}>Ganzen Job laden</Button>
      </div>
    {/if}
    <div class="preview"><JobPreview program={p} t={job.sentT} wco={job.wco} ghost={job.fullProgram} /></div>
    <dl class="facts">
      <div>
        <dt>Konturen</dt>
        <dd class="mono">{job.fullProgram ? `${p.contours.length} von ${job.fullProgram.contours.length}` : p.contours.length}</dd>
      </div>
      <div><dt>Dauer ca.</dt><dd class="mono">{minutes(p.duration)}</dd></div>
      {#if p.bounds}
        {@const b = job.fullProgram?.bounds ?? p.bounds}
        <div><dt>Größe</dt><dd class="mono">{Math.round(b.maxX - b.minX)} × {Math.round(b.maxY - b.minY)}</dd></div>
      {/if}
      {#if machine.link === 'connected' && machine.sd !== 'unknown'}
        <div class="wide"><dt>Übertragung</dt><dd>{machine.sd === 'ready' ? 'SD-Karte' : 'WLAN, Zeile für Zeile'}</dd></div>
      {/if}
      {#if job.rotation}
        <div><dt>Gedreht</dt><dd>{rotationText(job.rotation)}</dd></div>
      {/if}
      <div>
        <dt>Prüfung</dt>
        <dd class:bad={job.errors.length} class:warn={!job.errors.length && job.hints.length}>
          {job.errors.length ? `${job.errors.length} Fehler` : job.hints.length ? `${job.hints.length} Hinweis${job.hints.length > 1 ? 'e' : ''}` : 'in Ordnung'}
        </dd>
      </div>
    </dl>

    {#if running || job.result}
      <div class="run" role="status">
        <div class="bar"><span style:width="{detachedPct ?? (job.total ? (100 * job.acked) / job.total : 0)}%"></span></div>
        <span>
          {#if running}
            Läuft {job.via === 'sd' ? 'von der SD-Karte · gelesen' : '· gesendet'} bis Zeile {job.currentFileLine || '–'}
          {:else}
            {job.result}{#if detachedPct !== null} · {Math.round(detachedPct)} % der Datei gelesen{/if}
          {/if}
        </span>
      </div>
      {#if job.run === 'failed' && p.contours.length > 1}
        <p class="muted">Weiter nach einem Abbruch: In der Simulation zur Kontur springen und „Ab Kontur … fortsetzen“ wählen.</p>
      {/if}
    {/if}
    {#if running || (job.run === 'detached' && machine.link === 'connected')}
      <div class="override" role="group" aria-label="Vorschub">
        <span>Vorschub</span>
        <Button label="Vorschub minus 10 Prozent" disabled={machine.feedOverride <= 10} onclick={() => machine.realtime('feedMinus10')}>−10</Button>
        <strong class="mono" class:changed={machine.feedOverride !== 100}>{machine.feedOverride} %</strong>
        <Button label="Vorschub plus 10 Prozent" disabled={machine.feedOverride >= 200} onclick={() => machine.realtime('feedPlus10')}>+10</Button>
        <Button disabled={machine.feedOverride === 100} onclick={() => machine.realtime('feedReset')}>100 %</Button>
      </div>
    {/if}

    {#if !confirming}
      <div class="actions">
        <Button onclick={onsimulate}>Simulation ansehen</Button>
        <Button disabled={!idle || running || !travelOk || machine.offsetPending} onclick={() => job.frame()}><span class="moves-dot"></span>Umriss abfahren</Button>
      </div>
    {/if}
    {#if confirming}
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <div class="confirm" use:reveal role="alertdialog" aria-label="Start bestätigen" tabindex="-1" onkeydown={(e) => e.key === 'Escape' && (confirming = false)}>
        {#if simulated}
          <p><strong>Im Simulator starten?</strong> Nichts bewegt sich, kein Brenner. Der Simulator fährt den Job nur nach.</p>
        {:else}
          <p><strong>Job starten?</strong> Der Brenner zündet. Blech aufgelegt, Nullpunkt gesetzt, Schutzausrüstung an?</p>
        {/if}
        {#if usesThc}
          {#if thc.link !== 'connected' || thc.stale || !thc.status}
            <p class="thcline warn">THC nicht verbunden. Er regelt trotzdem, Kerf sieht aber keine Spannung und keine Störung.</p>
          {:else if thcFaultList.length || (thc.status.code === 0 && thc.status.enable)}
            <p class="thcline warn">THC meldet: {thcFaultList.join(' ') || thcPhase(thc.status)}</p>
          {:else if thc.status.code !== 0}
            <p class="thcline warn">THC ist nicht aus ({thcPhase(thc.status)}). Freigabe vom letzten Job noch an?</p>
          {:else if offerSet && jobTarget !== null}
            <p class="thcline warn">Job erwartet {formatVolts(jobTarget)} V, THC steht auf {formatVolts(thc.status.target)} V.</p>
            {#if !thc.editable}<p class="muted">Sollwert lässt sich gerade nicht setzen: Maschine muss stehen und der THC aus sein.</p>{/if}
            {#if targetError}<p class="muted">Nicht gesetzt: {targetError}</p>{/if}
          {:else}
            <p class="thcline">
              THC bereit: Soll <span class="mono">{formatVolts(thc.status.target)} V</span>{#if jobTarget !== null}{' wie im Job'}{/if}{#if thc.settings?.pierceDelayMs !== undefined}, Einstechzeit
                <span class="mono">{thc.settings.pierceDelayMs} ms</span>{/if}.
            </p>
          {/if}
        {/if}
        {#if offerSet && jobTarget !== null && thc.status}
          <Button variant="ok" size="l" disabled={targetBusy || !thc.editable} onclick={setAndStart}>
            {targetBusy ? 'Sollwert wird gesetzt …' : `Auf ${formatVolts(jobTarget)} V setzen und starten`}
          </Button>
          <div class="pair apart">
            <Button autofocus onclick={() => (confirming = false)}>Abbrechen</Button>
            <Button onclick={start}>Mit {formatVolts(thc.status.target)} V starten</Button>
          </div>
        {:else}
          <div class="pair">
            <Button autofocus onclick={() => (confirming = false)}>Abbrechen</Button>
            <Button variant="ok" onclick={start}>{simulated ? 'Im Simulator starten' : 'Starten'}</Button>
          </div>
        {/if}
      </div>
    {:else}
      <Button variant="ok" size="l" disabled={!canStart} onclick={() => {
          confirming = true;
          targetError = null;
          if (thc.link === 'connected') void thc.loadSettings();
        }}>
        {job.resumedAt ? `Start ab Kontur ${job.resumedAt}` : 'Start'}
      </Button>
      {#if startHint}<p class="muted">{startHint}</p>{/if}
      {#if p && !job.wco && machine.link === 'connected'}<p class="muted">Werkstück-Nullpunkt der Maschine noch unbekannt.</p>{/if}
    {/if}
  </div>
{/if}

<style>
  .empty {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    justify-content: center;
    gap: var(--space-3);
  }
  .empty p {
    margin: 0;
    font-size: 16px;
  }
  .muted,
  .empty .muted {
    margin: 0;
    font-size: 14px;
    color: var(--text-muted);
    line-height: 1.45;
  }
  .resumed {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    padding: 8px 8px 8px 12px;
    border: 1px solid var(--warn);
    border-radius: var(--radius-s);
    font-size: 14px;
  }
  .resumed > :global(button) {
    flex-shrink: 0;
    white-space: nowrap;
  }
  .resumed div {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .resumed span {
    font-size: 13px;
    color: var(--text-2);
  }
  .job {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .head {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }
  .name {
    flex: 1;
    min-width: 0;
    font-weight: 600;
    font-size: 16px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .preview {
    flex: 1;
    min-height: 120px;
  }
  .facts {
    margin: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(110px, 1fr));
    gap: var(--space-3);
  }
  .facts .wide {
    grid-column: span 2;
  }
  .facts dt {
    font-size: 13px;
    color: var(--text-muted);
  }
  .facts dd {
    margin: 2px 0 0;
    font-size: 15px;
    font-weight: 600;
  }
  .bad {
    color: var(--danger);
  }
  .warn {
    color: var(--warn);
  }
  .run {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    font-size: 14px;
    color: var(--text-2);
  }
  .bar {
    height: 6px;
    border-radius: 3px;
    background: var(--surface-3);
    overflow: hidden;
  }
  .bar span {
    display: block;
    height: 100%;
    background: var(--accent);
  }
  .override {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    font-size: 14px;
    color: var(--text-2);
  }
  .override > span {
    flex: 1;
  }
  .override strong {
    min-width: 64px;
    text-align: center;
    font-size: 17px;
    color: var(--text);
  }
  .override strong.changed {
    color: var(--warn);
  }
  .actions,
  .pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-2);
  }
  .pair.apart {
    grid-template-columns: 1fr 1.5fr;
    gap: var(--space-6);
  }
  .thcline {
    font-size: 14px;
    color: var(--text-2);
  }
  .thcline.warn {
    color: var(--warn);
  }
  .confirm {
    padding: var(--space-3);
    border-radius: var(--radius-m);
    border: 1px solid var(--border-strong);
    border-left: 4px solid var(--ok);
    background: var(--surface-2);
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .confirm p {
    margin: 0;
    font-size: 15px;
    line-height: 1.45;
  }
</style>
