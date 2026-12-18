<script lang="ts">
  import { thc } from '../thc.svelte';
  import { formatVolts, jobThcTarget, thcFaults, thcPhase } from '../thc-format';
  import Button from './Button.svelte';
  import ConfirmBox from './ConfirmBox.svelte';
  import Icon from './Icon.svelte';
  import JobPreview from './JobPreview.svelte';
  import RunResult from './RunResult.svelte';
  import SpotTarget from './SpotTarget.svelte';
  import { isTauri } from '../backend';
  import { plate } from '../cam/plate.svelte';
  import { job } from '../job/job.svelte';
  import {
    confirmText,
    doneText,
    frameBlock,
    minutesText,
    openText,
    preflight,
    restTimes,
    thcStartLabels,
    type PreflightItem,
  } from '../job/preflight';
  import { zeroZAtTop } from '../job/checks';
  import { adoptedNote, resumeBlock, sideRun } from '../job/run';
  import { planSummary, sheetMatch, sheetSubtitle } from '../job/sheet-job';
  import { StartConfirm } from '../job/start-confirm.svelte';
  import { sheetPlan, sheetReason, sheetStep, takeSheet } from '../job/take-sheet';
  import { formatSeconds } from '../machine-format';
  import { machine } from '../machine.svelte';
  import { dataName } from '../i18n/i18n.svelte';
  import { ring } from '../spot.svelte';

  /** `onsheet` opens Schneiden, `onthc` the THC tab (both from open points of "Vor dem Start"). */
  let { onsimulate, onsheet, onthc }: { onsimulate: () => void; onsheet: () => void; onthc: () => void } = $props();

  let fileInput: HTMLInputElement | undefined = $state();
  // Browser preview only: `?confirm` opens the start confirmation (screenshots).
  const confirm = new StartConfirm(!isTauri && new URLSearchParams(location.search).has('confirm'));
  // Leaving the panel takes back a start that still waits for the THC.
  $effect(() => () => confirm.cancel());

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

  /** Sets the job's THC set point, checks the THC took it, then starts (unless cancelled meanwhile). */
  function setAndStart() {
    const target = jobTarget;
    if (target === null) return;
    void confirm.setThenStart({
      target,
      set: () => thc.set({ targetVolts: target }),
      readBack: () => thc.settings?.targetVolts,
      start: () => void job.start(),
    });
  }
  const rotationText = (deg: number) =>
    `${Math.abs(deg).toLocaleString('de-AT', { maximumFractionDigits: 2 })}° ${deg > 0 ? 'gegen den Uhrzeigersinn' : 'im Uhrzeigersinn'}`;
  /** SD job after a reconnect: progress straight from the controller's report. */
  const detachedPct = $derived(job.run === 'detached' ? (machine.status?.sd?.percent ?? null) : null);
  /** The outline run needs X/Y inside the travel; it clamps its height below the top. */
  const travelOk = $derived(job.checks?.xyTravelOk ?? false);
  const canStart = $derived(idle && !running && !!p && job.errors.length === 0 && job.wco !== null && !machine.offsetPending);
  // An alarm, a hold or a lost link closes the confirmation (and a start waiting for the THC).
  $effect(() => confirm.follow(canStart));
  /** The result box says why going on is locked; the line under Start does not say it again. */
  const resumeSaysWhy = $derived(
    !!job.outcome?.resume && resumeBlock({ connected: machine.link === 'connected', alarm: machine.status?.state.kind === 'alarm' }) !== null,
  );
  const startHint = $derived(
    !p || job.busy || resumeSaysWhy
      ? ''
      : job.errors.length
        ? `${job.errors.length} Fehler – erst in der Vorschau ansehen`
        : machine.link !== 'connected'
          ? 'Nicht verbunden'
          : !idle
            ? 'Maschine nicht bereit (entsperren oder Referenzfahrt)'
            : machine.offsetPending
              ? 'Neuer Nullpunkt wird übernommen …'
              : '',
  );
  /** Why "Umriss abfahren" is locked (also without a connection: the button must not look ready). */
  const frameReason = $derived(frameBlock({ connected: machine.link === 'connected', idle, running, travelOk, offsetPending: machine.offsetPending }));

  /** The sheet in Schneiden, offered when no job is loaded and checked against a sheet job. */
  const sheetSummary = $derived.by(() => {
    const plan = sheetPlan();
    return sheetSubtitle(dataName(plate.material), plate.thickness, plate.parts.length, plan ? planSummary(plan.gcode) : null);
  });
  const takeBlock = $derived(sheetReason());
  const stale = $derived(sheetMatch(job.origin, plate.fingerprint) === 'stale');
  /** The question before a rest job is dropped for the new state of the sheet. */
  let question = $state<string | null>(null);

  /** Loads the sheet as the job (asking first before a rest job goes) and opens its preview. */
  function fromSheet() {
    const step = sheetStep();
    if (step?.kind === 'ask') {
      question = step.question;
      return;
    }
    take();
  }

  function take() {
    question = null;
    if (takeSheet()) onsimulate();
  }

  /** "Vor dem Start": shown at the machine, before the job runs. */
  const showList = $derived(machine.link === 'connected' && !job.busy);
  const thcFacts = $derived(
    jobTarget !== null && thc.link === 'connected' && !thc.stale && thc.status ? { job: jobTarget, set: thc.status.target } : null,
  );
  /**
   * A rest job goes on with the zero of the run it continues: no "schon geschnitten" for that
   * run, only for a run of the rest job itself; a zero set since that run ended is a warning.
   */
  const rest = $derived(restTimes(job.stamps.doneAt, job.restMade));
  const doneAt = $derived(rest.doneAt);
  const restAfter = $derived(rest.restAfter);
  const items = $derived(
    preflight({
      homed: machine.homed,
      wcoKnown: job.wco !== null,
      zTop: job.wco !== null && zeroZAtTop(job.wco[2]),
      zero: machine.zeroTimes,
      loadedAt: job.stamps.loadedAt,
      previewSeen: job.stamps.previewSeen,
      framedAt: job.stamps.framedAt,
      doneAt,
      restAfter,
      thc: thcFacts,
    }),
  );
  const openItems = $derived(items.filter((i) => !i.ok));
  const doneItems = $derived(items.filter((i) => i.ok));
  /** The points done are folded into one line; a tap shows them. */
  let showDone = $state(false);
  /**
   * On low screens the list sits below the fold of the job's facts. Then a line above Start
   * counts the open points; a tap scrolls the list into view. Only while none of the list shows
   * (part of it in view is the list itself), and not beside a result box: going on is the next
   * step there, and the line would take the room the list needs.
   */
  let bodyEl: HTMLElement | undefined = $state();
  let listEl: HTMLElement | undefined = $state();
  let listHidden = $state(false);
  $effect(() => {
    if (!bodyEl || !listEl) return;
    const io = new IntersectionObserver(([e]) => (listHidden = !(e?.isIntersecting ?? true)), { root: bodyEl, threshold: [0] });
    io.observe(listEl);
    return () => io.disconnect();
  });
  const openLine = $derived(showList && listHidden && !job.outcome ? openText(items) : null);
  const confirmation = $derived(
    p
      ? confirmText({
          simulated,
          name: job.name ?? '',
          pierces: p.contours.length,
          duration: p.duration,
          wco: job.wco,
          zero: machine.zeroTimes,
          loadedAt: job.stamps.loadedAt,
          resumedAt: job.resumedAt,
          doneAt,
          restAfter,
          now: Date.now(),
          items,
        })
      : null,
  );
  const thcLabels = $derived(
    jobTarget !== null && thc.status ? thcStartLabels(simulated, formatVolts(jobTarget), formatVolts(thc.status.target)) : null,
  );

  /** Shows where an open point is resolved. Never moves the machine. */
  function go(it: PreflightItem) {
    if (it.id === 'preview') onsimulate();
    else if (it.id === 'thc') onthc();
    else ring(it.ring ?? it.id);
  }

  async function onfile(e: Event) {
    const file = (e.currentTarget as HTMLInputElement).files?.[0];
    if (file) await job.loadFile(file);
    (e.currentTarget as HTMLInputElement).value = '';
    confirm.cancel();
  }

  function start() {
    confirm.start(() => void job.start());
  }
</script>

<input bind:this={fileInput} type="file" accept=".nc,.gcode,.ngc,.tap,.txt" hidden onchange={onfile} />

{#snippet ack()}
  {#if plate.needsAck}
    <div class="ack">
      <span>{plate.warnText}</span>
      <Button onclick={() => plate.ackWarnings()}>Gesehen</Button>
    </div>
  {/if}
{/snippet}

{#snippet row(it: PreflightItem)}
  {#if it.ok}
    <div class="row ok"><span class="mark" aria-hidden="true">✓</span><span class="lbl">{it.label}</span><span class="st">{it.state}</span></div>
  {:else}
    <button type="button" class="row open" class:warned={it.warn} onclick={() => go(it)}>
      <span class="mark" aria-hidden="true">○</span><span class="lbl">{it.label}</span><span class="st">{it.state}</span><span class="chev" aria-hidden="true">›</span>
    </button>
  {/if}
{/snippet}

<!-- A job found running after a reload: Kerf did not start it and only shows that it runs. -->
{#snippet adoptedBox()}
  {#if job.adopted && job.busy}
    <div class="adopted" role="status">
      <strong>{job.result}</strong>
      <span>{adoptedNote(job.adopted, detachedPct)}</span>
    </div>
  {/if}
{/snippet}

{#if !p}
  <div class="empty">
    {@render adoptedBox()}
    {#if job.result && !job.busy}<p class="muted" role="status">{job.result}</p>{/if}
    {#if !job.busy}<p>Noch kein Job geladen.</p>{/if}
    {#if plate.parts.length}
      <div class="offer">
        <Button variant={job.busy ? 'secondary' : 'primary'} size="l" disabled={!!takeBlock || job.busy} onclick={take}>Von der Tafel holen</Button>
        <span class="sub">{sheetSummary}</span>
        {#if takeBlock}<span class="muted">{takeBlock}</span>{/if}
        {@render ack()}
      </div>
    {:else}
      <!-- While a job taken over runs, loading waits: nothing here is the next step. -->
      <Button variant={job.busy ? 'secondary' : 'primary'} size="l" disabled={job.busy} onclick={onsheet}>Teile auf der Tafel anordnen</Button>
    {/if}
    <Button disabled={job.busy} onclick={() => fileInput?.click()}><Icon name="library" size={18} />G-Code-Datei öffnen</Button>
    <p class="muted">Fertige Programme, etwa aus Fusion (Plasma-Post), kommen als Datei. Vor dem Start lässt sich jeder Job in der Vorschau abspielen.</p>
  </div>
{:else}
  <div class="job">
    <!-- The confirmation names the job itself and needs the room on small screens. -->
    {#if !confirm.open}
      <div class="head">
        <span class="name" title={job.name}>{job.name}</span>
        <Button disabled={job.busy} onclick={() => fileInput?.click()}>Anderer Job</Button>
      </div>
      <!-- `result`: low screens give the result box in the footer the room of preview and facts. -->
      <div class="body" class:result={!!job.outcome} bind:this={bodyEl}>
        {#if stale}
          <div class="strip">
            <div>
              <strong>Tafel wurde geändert</strong>
              <span>{takeBlock ?? 'Hier liegt noch der Stand von vorher.'}</span>
            </div>
            <Button disabled={!!takeBlock} onclick={fromSheet}>Neu holen</Button>
          </div>
          {@render ack()}
          {#if question}
            <ConfirmBox label="Job ersetzen" oncancel={() => (question = null)}>
              <p>{question}</p>
              <div class="pair">
                <Button autofocus onclick={() => (question = null)}>Abbrechen</Button>
                <Button variant="primary" disabled={!!takeBlock} onclick={take}>Verwerfen und holen</Button>
              </div>
            </ConfirmBox>
          {/if}
        {/if}
        {#if job.resumedAt}
          <div class="resumed">
            <div>
              <strong>Fortsetzung ab Kontur {job.resumedAt}</strong>
              <span>Nullpunkt und Drehung nicht ändern, sonst landet der Rest an der falschen Stelle.</span>
            </div>
            <Button disabled={job.busy} onclick={() => job.restoreFull()}>Ganzen Job laden</Button>
          </div>
        {/if}
        <!-- While the job runs, the run display beside the panel shows it large. -->
        {#if !job.runDisplay}
          <div class="preview"><JobPreview program={p} t={job.sentT} wco={job.wco} ghost={job.fullProgram} current={job.outcome?.resume?.index ?? null} /></div>
        {/if}
        <dl class="facts">
          <div>
            <dt>Konturen</dt>
            <dd class="mono">{job.fullProgram ? `${p.contours.length} von ${job.fullProgram.contours.length}` : p.contours.length}</dd>
          </div>
          <div><dt>Dauer ca.</dt><dd class="mono">{minutesText(p.duration)}</dd></div>
          {#if p.bounds}
            {@const b = job.fullProgram?.bounds ?? p.bounds}
            <div><dt>Größe</dt><dd class="mono">{Math.round(b.maxX - b.minX)} × {Math.round(b.maxY - b.minY)}</dd></div>
          {/if}
          {#if machine.link === 'connected' && machine.sd !== 'unknown'}
            <div class="wide"><dt>Übertragung</dt><dd>{simulated ? 'Simulator (kein WLAN)' : machine.sd === 'ready' ? 'SD-Karte' : 'WLAN, Zeile für Zeile'}</dd></div>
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

        <!-- An outline run or probe shows here while it runs; a stopped job's result stays below. -->
        {@render adoptedBox()}
        {#if !job.adopted && !job.runDisplay && (job.kind !== 'job' || !job.outcome)}
          {@const side = sideRun({ kind: job.kind, running, task: job.task, via: job.via, fileLine: job.currentFileLine, result: job.result, detachedPct })}
          {#if side}
            <div class="run" role="status">
              {#if side.bar}<div class="bar"><span style:width="{detachedPct ?? (job.total ? (100 * job.acked) / job.total : 0)}%"></span></div>{/if}
              <span>{side.text}</span>
            </div>
          {/if}
        {/if}

        <!-- While the job runs the panel shrinks to name and facts; the run display has the rest. -->
        {#if !job.runDisplay}
          <div class="actions">
            <Button onclick={onsimulate}>Vorschau ansehen</Button>
            <SpotTarget id="frame">
              <Button disabled={!!frameReason} onclick={() => job.frame()}><span class="moves-dot"></span>Umriss abfahren</Button>
            </SpotTarget>
          </div>
        {/if}
        <!-- Without a link the line under Start says so already. -->
        {#if frameReason && !running && machine.link === 'connected'}<p class="muted">Umriss abfahren: {frameReason}</p>{/if}
        {#if showList}
          <section class="before" aria-label="Vor dem Start" bind:this={listEl}>
            <h3>Vor dem Start</h3>
            <ul>
              {#each openItems as it (it.id)}<li>{@render row(it)}</li>{/each}
              {#if doneItems.length}
                <li>
                  <button type="button" class="row fold" aria-expanded={showDone} onclick={() => (showDone = !showDone)}>
                    <span class="mark" aria-hidden="true">✓</span><span class="lbl">{doneText(items)}</span><span class="chev" aria-hidden="true">{showDone ? '▴' : '▾'}</span>
                  </button>
                </li>
                {#if showDone}
                  {#each doneItems as it (it.id)}<li>{@render row(it)}</li>{/each}
                {/if}
              {/if}
            </ul>
          </section>
        {/if}
      </div>
    {/if}

    <div class="foot">
      {#if job.runDisplay}
        <!-- Nothing to start while the job runs; Pause and Stopp are in the status bar. -->
      {:else if confirm.open && confirmation}
        <ConfirmBox label="Start bestätigen" tone={simulated ? 'sim' : 'ok'} oncancel={() => confirm.cancel()}>
          <p class="ctitle">{confirmation.title}</p>
          <p>{confirmation.note}</p>
          <ul class="values">
            {#each confirmation.facts as f, i (i)}<li>{f}</li>{/each}
          </ul>
          {#if confirmation.again}<p class="openline">{confirmation.again}</p>{/if}
          {#if confirmation.open}<p class="openline">{confirmation.open}</p>{/if}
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
              {#if confirm.error}<p class="muted">Nicht gesetzt: {confirm.error}</p>{/if}
            {:else}
              <p class="thcline">
                THC bereit: Soll {formatVolts(thc.status.target)}&nbsp;V{#if jobTarget !== null}{' wie im Job'}{/if}{#if thc.settings?.pierceDelayMs !== undefined}, wartet nach dem Zünden
                  {formatSeconds(thc.settings.pierceDelayMs)}&nbsp;s{/if}.
              </p>
            {/if}
          {/if}
          {#if offerSet && thcLabels}
            <Button variant={simulated ? 'sim' : 'ok'} size="l" disabled={confirm.busy || !thc.editable || !canStart} onclick={setAndStart}>
              {confirm.busy ? 'Sollwert wird gesetzt …' : thcLabels.set}
            </Button>
            <div class="pair apart">
              <Button autofocus onclick={() => confirm.cancel()}>Abbrechen</Button>
              <Button disabled={!canStart} onclick={start}>{thcLabels.keep}</Button>
            </div>
          {:else}
            <div class="pair">
              <Button autofocus onclick={() => confirm.cancel()}>Abbrechen</Button>
              <Button variant={simulated ? 'sim' : 'ok'} disabled={!canStart} onclick={start}>{confirmation.start}</Button>
            </div>
          {/if}
        </ConfirmBox>
      {:else}
        <!-- How the last run ended stays in view next to Start: going on is the next step. -->
        {#if job.outcome}<RunResult outcome={job.outcome} onpick={onsimulate} />{/if}
        {#if openLine}
          <button type="button" class="row open" onclick={() => listEl?.scrollIntoView({ block: 'start' })}>
            <span class="mark" aria-hidden="true">○</span><span class="lbl">{openLine} (Vor dem Start)</span><span class="chev" aria-hidden="true">›</span>
          </button>
        {/if}
        <SpotTarget id="start">
          <!-- With a resume point, going on is the main step; starting over is the plain button. -->
          <Button variant={job.outcome?.resume ? 'secondary' : 'ok'} size="l" disabled={!canStart} onclick={() => {
              confirm.ask();
              if (thc.link === 'connected') void thc.loadSettings();
            }}>
            {job.resumedAt ? `Start ab Kontur ${job.resumedAt}` : (job.outcome?.resume?.number ?? 1) > 1 ? 'Von vorn starten' : 'Start'}
          </Button>
        </SpotTarget>
        {#if startHint}<p class="muted">{startHint}</p>{/if}
        {#if !job.wco && machine.link === 'connected'}<p class="muted">Werkstück-Nullpunkt der Maschine noch unbekannt.</p>{/if}
      {/if}
    </div>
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
  .offer {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-1);
  }
  .sub {
    font-size: 14px;
    color: var(--text-2);
  }
  .ack {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    font-size: 14px;
    color: var(--warn);
  }
  /* A sheet job whose sheet changed since: same strip as the rest job, amber. */
  .strip {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    padding: 8px 8px 8px 12px;
    border: 1px solid var(--warn);
    border-radius: var(--radius-s);
    font-size: 14px;
  }
  .strip > :global(button) {
    flex-shrink: 0;
    white-space: nowrap;
  }
  .strip div {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .strip strong {
    color: var(--warn);
  }
  .strip span {
    font-size: 13px;
    color: var(--text-2);
  }
  .before h3 {
    margin: 0 0 var(--space-1);
    font-size: 13px;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--text-muted);
  }
  .before ul {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .row {
    width: 100%;
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: 4px var(--space-2);
    font-size: 14px;
    color: var(--text-2);
  }
  .row .lbl {
    flex: 1;
    min-width: 0;
  }
  .row .st {
    font-size: 13px;
    color: var(--text-muted);
    text-align: right;
  }
  .row .mark {
    width: 16px;
    flex-shrink: 0;
    font-weight: 700;
    color: var(--ok);
  }
  /* An open point is a way to the place that resolves it; it never moves the machine itself. */
  button.row {
    min-height: var(--touch);
    background: var(--surface-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-s);
    text-align: left;
    cursor: pointer;
  }
  .row.open .mark {
    color: var(--text-2);
  }
  /* Amber only where it matters: a zero from before, a THC set point that differs. */
  .row.open.warned .mark,
  .row.open.warned .st {
    color: var(--warn);
  }
  .row.fold {
    min-height: var(--touch);
    background: none;
    border: 1px solid transparent;
    border-radius: var(--radius-s);
    text-align: left;
    cursor: pointer;
  }
  .chev {
    color: var(--text-muted);
    font-size: 18px;
  }
  .values {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-size: 14px;
    color: var(--text-2);
  }
  .values li:first-child {
    color: var(--text);
    font-weight: 600;
  }
  .openline {
    color: var(--warn);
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
  /* Name on top and Start (or its confirmation) at the bottom stay in view; the body between
     them scrolls, and gives way completely to a long confirmation. */
  .job {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .body {
    flex: 1 1 0;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .foot {
    flex: 0 1 auto;
    margin-top: auto;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .foot .ctitle {
    font-size: 18px;
    font-weight: 600;
    color: var(--text);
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
    flex: 1 1 140px;
    min-height: 110px;
  }
  /* Low screens (1280 × 720, 1024 × 768; the notice strip takes 48 px): the picture gives way,
     so the first "Vor dem Start" lines stay in view. */
  @media (max-height: 780px) {
    .preview {
      flex-basis: 64px;
      min-height: 56px;
    }
  }
  /* Up to 1024 × 768: with a result in the footer, the facts give way and the picture takes only
     the room left over, never the list's (the result names the contour, the preview button
     shows it). Below 40 px it is left out rather than shown as a sliver. */
  @media (max-height: 780px) {
    .body.result .preview {
      flex: 1 1 0;
      min-height: 0;
      container-type: size;
    }
    .body.result .facts {
      display: none;
    }
  }
  @container (max-height: 39px) {
    .preview > :global(*) {
      display: none;
    }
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
  .adopted {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    padding: var(--space-3);
    border-radius: var(--radius-m);
    border-left: 4px solid var(--warn);
    background: var(--surface-2);
    font-size: 14px;
    color: var(--text-2);
    align-self: stretch;
  }
  .adopted strong {
    font-size: 16px;
    color: var(--text);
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
  /* Running text: the normal font, figures of equal width. */
  .thcline {
    font-size: 14px;
    color: var(--text-2);
    font-variant-numeric: tabular-nums;
  }
  .thcline.warn {
    color: var(--warn);
  }
</style>
