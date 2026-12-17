<script lang="ts">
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
    <div class="preview"><JobPreview program={p} t={job.sentT} wco={job.wco} /></div>
    <dl class="facts">
      <div><dt>Konturen</dt><dd class="mono">{p.contours.length}</dd></div>
      <div><dt>Dauer ca.</dt><dd class="mono">{minutes(p.duration)}</dd></div>
      {#if p.bounds}
        <div><dt>Größe</dt><dd class="mono">{Math.round(p.bounds.maxX - p.bounds.minX)} × {Math.round(p.bounds.maxY - p.bounds.minY)}</dd></div>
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
        <div class="bar"><span style:width="{job.total ? (100 * job.acked) / job.total : 0}%"></span></div>
        <span>{running ? `Läuft · gesendet bis Zeile ${job.currentLine || '–'} (${job.acked} / ${job.total})` : job.result}</span>
      </div>
    {/if}
    {#if running}
      <div class="override" role="group" aria-label="Vorschub">
        <span>Vorschub</span>
        <Button label="Vorschub minus 10 Prozent" disabled={machine.feedOverride <= 10} onclick={() => machine.realtime('feedMinus10')}>−10</Button>
        <strong class="mono" class:changed={machine.feedOverride !== 100}>{machine.feedOverride} %</strong>
        <Button label="Vorschub plus 10 Prozent" disabled={machine.feedOverride >= 200} onclick={() => machine.realtime('feedPlus10')}>+10</Button>
        <Button disabled={machine.feedOverride === 100} onclick={() => machine.realtime('feedReset')}>100 %</Button>
      </div>
    {/if}

    <div class="actions">
      <Button onclick={onsimulate}>Simulation ansehen</Button>
      <Button disabled={!idle || running || !travelOk || machine.offsetPending} onclick={() => job.frame()}><span class="moves-dot"></span>Umfahren</Button>
    </div>
    {#if confirming}
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <div class="confirm" role="alertdialog" aria-label="Start bestätigen" tabindex="-1" onkeydown={(e) => e.key === 'Escape' && (confirming = false)}>
        <p><strong>Job starten?</strong> Der Brenner zündet. Blech aufgelegt, Nullpunkt gesetzt, Schutzausrüstung an?</p>
        <div class="pair">
          <Button autofocus onclick={() => (confirming = false)}>Abbrechen</Button>
          <Button variant="ok" onclick={start}>Starten</Button>
        </div>
      </div>
    {:else}
      <Button variant="ok" size="l" disabled={!canStart} onclick={() => (confirming = true)}>Start</Button>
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
    grid-template-columns: repeat(4, auto);
    gap: var(--space-3);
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
