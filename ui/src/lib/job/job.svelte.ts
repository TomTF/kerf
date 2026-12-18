import { untrack } from 'svelte';
import { backend } from '../backend';
import type { JobEnd, MachineStatus, SessionJobEvent, Target } from '../backend/types';
import { detachedEnd } from '../connection';
import { alarmText } from '../machine-format';
import { machine } from '../machine.svelte';
import { TRAVEL } from '../machine-limits';
import { notice } from '../notice.svelte';
import { RestWatch } from '../rest-watch';
import { checkProgram, type Finding } from './checks';
import { readProgram, sendableLine, type Program, type Vec3 } from './program';
import { endReason, lineEnds, rejectedText, runOutcome, runProgress, sdLinesDone, timeAtLine, type EndKind } from './run';
import type { RestMade } from './preflight';
import { nextStamps, type JobOrigin, type JobStamps } from './sheet-job';
import { restFrom, rotateProgram } from './transform';

/** `detached`: an SD job whose connection dropped; the controller keeps cutting. */
export type RunState = 'idle' | 'running' | 'detached' | 'done' | 'failed';
export type Via = 'sd' | 'stream';
/** What a run sends: the job itself, the outline, or a short sequence (probe test). */
export type RunKind = 'job' | 'frame' | 'sequence';

/** Safe height for framing (mm above work zero). */
const FRAME_Z = 15;
/** Keep framing this far below the top of Z travel (mm). */
const FRAME_TOP_MARGIN = 1;

/**
 * Sent before every job: the reader assumes these modes, and an aborted probe test or console
 * command may have left others (G91, G20, G55 …) active on the controller.
 */
export const JOB_PREAMBLE = 'G90 G21 G17 G94 G54';

/** A job found running on a session taken over after the window was reloaded. */
export const ADOPTED_TEXT = 'Ein Job läuft (von vorher)';

/** The loaded job, its checks, and the run on the machine. */
class JobStore {
  constructor() {
    machine.onConnected((c) => this.adopt(c));
  }

  name = $state<string | null>(null);
  text = $state('');
  /** Sheet (with the state it was made from) or file; null without a job. */
  origin = $state<JobOrigin | null>(null);
  /** What happened with this job before the start (list "Vor dem Start"). */
  stamps = $state<JobStamps>({ loadedAt: 0, previewSeen: false, framedAt: null, started: false, doneAt: null });
  /**
   * Sheet rotation in degrees (from the edge measurement), applied to every loaded job.
   * Cleared by "Nullpunkt X/Y hier" (a new sheet corner, see MachineView).
   */
  rotation = $state(0);
  /** The whole job while a rest job (resume from a contour) is loaded. */
  full = $state<{ name: string; text: string } | null>(null);
  /** Contour the rest job starts with (1-based), for display. */
  resumedAt = $state(0);
  /** Line mapping of the loaded rest job back to the opened file. */
  #rest = $state<{ head: number; fromLine: number } | null>(null);
  #sdPercent = $state(0);
  /** Last SD progress seen from the controller (percent of the file read). */
  get sdPercent() {
    return this.#sdPercent;
  }
  /** While detached no line counts arrive: the percentage read moves the progress on. */
  set sdPercent(pct: number) {
    this.#sdPercent = pct;
    if (this.run !== 'detached') return;
    const read = this.#linesRead(pct);
    // Set from an effect (App): reading `acked` there must not make it depend on its own write.
    untrack(() => {
      if (read > this.acked) this.acked = read;
    });
  }

  run = $state<RunState>('idle');
  /** How the current or last job reached the controller. */
  via = $state<Via | null>(null);
  acked = $state(0);
  total = $state(0);
  /**
   * How the last job run ended, for the panel. An outline run or a sequence leaves it alone: they
   * say how they ended in a notice, so nothing reads as a job that ran.
   */
  result = $state<string | null>(null);
  /** What the outline run or sequence under way does ("Umriss läuft", "Z wird angetastet …"); null otherwise. */
  task = $state<string | null>(null);
  /** Simulation playhead in seconds; shared by the preview and the simulation view. */
  playhead = $state(0);

  /** Source line (1-based) for each line sent to the controller. */
  #sourceLine: number[] = [];
  /** Byte offset at the end of each line sent, to turn the SD percentage into lines. */
  #lineEnds: number[] = [];
  /** What the current or last run sends. */
  kind = $state<RunKind>('job');
  /**
   * How the last job run ended (not a frame or probe test, which may follow it): kept until the
   * next job run or another job is loaded, so the resume point survives homing and an outline run.
   */
  #lastJob = $state<{ end: EndKind; line: number; result: string } | null>(null);
  /** The end of the last job run was taken note of (the status bar keeps it until then). */
  endSeen = $state(true);
  /** Job runs started so far (a zero's undo is void after one). */
  starts = $state(0);
  #startListeners: (() => void)[] = [];

  /** Calls `fn` whenever a job run starts (not a frame or probe test). */
  onJobStart(fn: () => void) {
    this.#startListeners.push(fn);
  }
  #listening: Promise<unknown> | null = null;
  /** Session of the running job; events from another one are late leftovers. */
  #runSession = 0;
  /** Where the current or last run went: a detached SD job is only judged by its own controller. */
  ranOn = $state<Target | null>(null);
  /**
   * The detached run is a job taken over after the window was reloaded mid-job ("Ein Job läuft
   * (von vorher)"), as the backend said: `stream` it sends or watches it, `sd` a file job on the
   * controller. It is not the loaded job: no progress, run display or result against that one.
   */
  adopted = $state<'stream' | 'sd' | null>(null);
  /** The loaded job is a rest job: when it was made and after which run (see restDoneAt). */
  restMade = $state<RestMade | null>(null);

  // Through a string, so a new status with the same offset does not re-read the program.
  #wcoKey = $derived(machine.status?.wco ? `${machine.status.wco.x},${machine.status.wco.y},${machine.status.wco.z}` : '');
  wco = $derived<Vec3 | null>(this.#wcoKey ? (this.#wcoKey.split(',').map(Number) as Vec3) : null);
  #rotated = $derived(rotateProgram(this.text, this.rotation));
  /** The text that is shown, checked and sent: the loaded file, rotated to the sheet. */
  effectiveText = $derived(this.#rotated.text);
  /** Read again when the work offset changes: G53 moves depend on it. */
  program = $derived<Program | null>(this.name === null ? null : readProgram(this.effectiveText, { wco: this.wco ?? undefined }));
  checks = $derived(this.program ? checkProgram(this.program, this.wco) : null);
  /** The whole job while a rest job is loaded (for drawing what is already cut). */
  fullProgram = $derived<Program | null>(
    this.full ? readProgram(rotateProgram(this.full.text, this.rotation).text, { wco: this.wco ?? undefined }) : null,
  );
  #rotationFindings = $derived(this.#rotated.problems.map((p): Finding => ({ level: 'error', text: p.text, line: p.line, fix: 'zero' })));
  /** Everything found: lines that cannot be rotated, then the checks; lines as in the opened file. */
  findings = $derived(
    [...this.#rotationFindings, ...(this.checks?.findings ?? [])].map((f) => (f.line ? { ...f, line: this.fileLine(f.line) || undefined } : f)),
  );
  errors = $derived(this.findings.filter((f) => f.level === 'error'));
  hints = $derived(this.findings.filter((f) => f.level === 'hint'));
  /** Last program line the controller accepted. It runs ahead of the torch by the planner buffer. */
  currentLine = $derived(this.acked > 0 ? (this.#sourceLine[this.acked - 1] ?? 0) : 0);
  /** `currentLine` in the opened file (differs for a rest job). */
  currentFileLine = $derived(this.fileLine(this.currentLine));

  /** Line of the loaded text → line in the file the operator opened (0: added by Kerf). */
  fileLine(line: number): number {
    const r = this.#rest;
    if (!r || line <= 0) return line;
    return line <= r.head ? 0 : line - r.head + r.fromLine - 1;
  }

  /** True while the controller may be cutting this job (also after the link dropped). */
  get busy() {
    return this.run === 'running' || this.run === 'detached';
  }
  /** A job run of the loaded job is on (not a frame or probe test, nor a job taken over). */
  #jobBusy = $derived(this.kind === 'job' && this.busy && !this.adopted);

  /** Program time up to the last accepted line of the job run, for drawing progress (also where it ended). */
  sentT = $derived.by(() => {
    if (!this.program) return 0;
    if (this.#jobBusy) return timeAtLine(this.program, this.currentLine);
    const last = this.#lastJob;
    if (!last) return 0;
    return last.end === 'done' ? Infinity : timeAtLine(this.program, last.line);
  });

  /** The running job in numbers (contour, share, time left); null unless a job runs. */
  progress = $derived(
    this.#jobBusy && this.program
      ? runProgress({ program: this.program, full: this.fullProgram, resumedAt: this.resumedAt, line: this.currentLine, feedPct: machine.feedOverride })
      : null,
  );

  /** A job runs where Kerf can follow it: the machine view shows the run display. */
  runDisplay = $derived(this.#jobBusy && (this.run === 'running' || machine.link === 'connected'));

  /** How the last job run ended and where it can go on; null while a job runs or before the first. */
  outcome = $derived(
    this.#lastJob && !this.#jobBusy && !this.adopted && this.program
      ? runOutcome({
          end: this.#lastJob.end,
          result: this.#lastJob.result,
          program: this.program,
          full: this.fullProgram,
          resumedAt: this.resumedAt,
          line: this.#lastJob.line,
          alarm: machine.alarm !== null || machine.status?.state.kind === 'alarm',
          homed: machine.homed,
        })
      : null,
  );

  /** The status bar showed the end of the job run; it can go. */
  markEndSeen() {
    this.endSeen = true;
  }

  /** Lines surely done once the controller reports `pct` percent of the SD file (see sdLinesDone). */
  #linesRead(pct: number): number {
    return sdLinesDone(this.#lineEnds, pct);
  }

  /** Loads a job; refused (false) while one runs. A job from a file is the default. */
  load(name: string, text: string, origin: JobOrigin = { kind: 'file' }): boolean {
    if (this.busy) return false;
    const prev = this.name === null ? null : { origin: this.origin, text: this.full?.text ?? this.text, stamps: this.stamps };
    this.stamps = nextStamps(prev, origin, text, Date.now());
    this.origin = origin;
    this.#loadWhole(name, text);
    return true;
  }

  /** The playhead reached the end of the preview once. */
  markPreviewSeen() {
    if (this.name !== null && !this.stamps.previewSeen) this.stamps = { ...this.stamps, previewSeen: true };
  }

  #loadWhole(name: string, text: string) {
    this.restMade = null;
    this.full = null;
    this.resumedAt = 0;
    this.#rest = null;
    this.#load(name, text);
  }

  #load(name: string, text: string) {
    this.adopted = null;
    this.name = name;
    this.text = text;
    this.run = 'idle';
    this.#lastJob = null;
    this.acked = 0;
    this.total = 0;
    this.result = null;
    this.playhead = 0;
  }

  async loadFile(file: File) {
    this.load(file.name, await file.text(), { kind: 'file' });
  }

  /** The connection is gone; a running job cannot report its end any more. */
  connectionLost(dropped: boolean) {
    // A job taken over that the backend sends stops with the session: the reset on purpose, the
    // stream with a dropped link. A file job goes on, as a detached one does.
    if (this.run === 'detached' && this.adopted === 'stream') return this.#adoptedEnded(false, 'Der Job von vorher wurde mit der Verbindung beendet. Werkstück prüfen.');
    if (this.run !== 'running') return;
    // Disconnecting on purpose resets the controller (see src-tauri machine.rs `close`).
    if (this.via === 'sd' && dropped) {
      this.run = 'detached';
      this.#atRest.reset();
      this.result = 'Verbindung unterbrochen. Der Job läuft auf der Steuerung weiter; Kerf verbindet sich neu.';
      return;
    }
    this.#ended('failed', 'lost', 'Abgebrochen: Verbindung getrennt');
  }

  /**
   * The backend handed back a session on which a job runs (the window was reloaded mid-job). The
   * store knows nothing of that job but that it runs: it is followed like a detached SD job, so
   * the Job tab and the status bar show it and "Trennen" asks first.
   */
  adopt(c: { session: number; busy: 'stream' | 'sd' | null; target: Target }) {
    if (!c.busy || this.busy) return;
    this.run = 'detached';
    this.#atRest.reset();
    this.adopted = c.busy;
    this.kind = 'job';
    this.via = c.busy;
    this.ranOn = c.target;
    this.#runSession = c.session;
    this.#sdPercent = 0;
    this.result = ADOPTED_TEXT;
    // A job the backend sends reports its end as a job event of that session.
    this.#listen().catch(() => {});
  }

  /** The job taken over has ended; the loaded job's stamps and result stay as they were. */
  #adoptedEnded(ok: boolean, result: string) {
    this.run = ok ? 'done' : 'failed';
    this.adopted = null;
    this.result = result;
  }

  /** "Job anhalten und trennen": the reset on disconnect stopped the detached SD job. */
  stoppedOnDisconnect() {
    if (this.run !== 'detached') return;
    if (this.adopted) return this.#adoptedEnded(false, 'Beim Trennen angehalten. Die Maschine braucht eine Referenzfahrt.');
    this.#ended('failed', 'cancelled', 'Beim Trennen angehalten. Die Maschine braucht eine Referenzfahrt.');
  }

  /** Reports at rest in a row, before a job Kerf does not follow counts as ended. */
  #atRest = new RestWatch();

  /**
   * A report while a job runs on the controller without Kerf following it (detached, or taken
   * over after a reload). It ends in an alarm, or once the controller has been at rest without
   * the SD job for several reports: a single Idle comes with every pierce dwell and arc wait.
   * A job the backend sends (taken over, `stream`) ends only by its job event or with the link,
   * as FluidNC reports Idle while M3 waits for the arc.
   */
  detachedReport(now: Target | null, status: MachineStatus | null, at = Date.now()) {
    if (this.run !== 'detached' || this.adopted === 'stream' || !status) return;
    const end = detachedEnd(this.ranOn, now, status);
    if (end?.alarm) return this.detachedEnded(true);
    if (this.#atRest.see(status, end !== null, at)) this.detachedEnded(false);
  }

  /** After reconnecting, the controller no longer runs the SD job it ran when the link dropped. */
  detachedEnded(alarm: boolean) {
    if (this.run !== 'detached') return;
    if (this.adopted) {
      return this.#adoptedEnded(
        !alarm,
        alarm ? 'Der Job von vorher wurde abgebrochen (Alarm). Werkstück prüfen.' : 'Der Job von vorher ist zu Ende. Kerf hat ihn nicht verfolgt, Werkstück prüfen.',
      );
    }
    // Idle without the SD field also follows a controller restart (e.g. plasma noise): only a
    // file read to its end counts as done.
    const complete = !alarm && this.sdPercent >= 99.5;
    this.#ended(
      complete ? 'done' : 'failed',
      alarm ? 'alarm' : complete ? 'done' : 'lost',
      alarm
        ? 'Steuerung steht im Alarm; der Job wurde während der Unterbrechung abgebrochen.'
        : complete
          ? 'Job auf der Steuerung beendet. Was während der Unterbrechung geschah, hat Kerf nicht gesehen.'
          : `Job während der Unterbrechung beendet oder abgebrochen (zuletzt ${Math.round(this.sdPercent)} % gelesen). Werkstück prüfen.`,
    );
  }

  #ended(run: 'done' | 'failed', end: EndKind, result: string) {
    this.run = run;
    if (this.kind !== 'job') return this.#sideEnded(run === 'done' ? null : endReason(result));
    this.result = result;
    this.#lastJob = { end, line: this.currentLine, result };
    this.endSeen = false;
    // The sheet is cut (or partly): the list asks for zero, preview and outline again before a
    // new start from the top. A refused start cut nothing.
    if (end !== 'refused') this.stamps = { ...this.stamps, doneAt: Date.now(), previewSeen: false };
  }

  /**
   * Replaces the loaded job by the part from contour `index` (0-based) on, e.g. after an arc
   * loss. Works on the file as loaded, so the rotation is applied on top as usual.
   */
  resumeFrom(index: number): string | null {
    if (this.busy) return 'Job läuft noch';
    if (!this.name) return 'Kein Job geladen';
    const base = this.full ?? { name: this.name, text: this.text };
    // `index` counts in the loaded program; a rest job starts at contour resumedAt of the whole.
    const at = this.full ? index + this.resumedAt - 1 : index;
    if (at === 0) {
      // From the first contour: the whole job again, ready for a new start.
      if (this.full) this.restoreFull();
      else this.#load(this.name, this.text);
      return null;
    }
    const prog = readProgram(base.text, { wco: this.wco ?? undefined });
    const rest = restFrom(base.text, prog, at, this.wco);
    if (typeof rest === 'string') return rest;
    this.full = base;
    // The interrupted run is the last one, also when that was a rest job itself.
    this.restMade = { at: Date.now(), after: this.stamps.doneAt };
    this.resumedAt = at + 1;
    this.#rest = { head: rest.head, fromLine: rest.fromLine };
    this.#load(base.name, rest.text);
    return null;
  }

  /** Back to the whole job after a resume; the same job, so origin and stamps stay. */
  restoreFull() {
    if (this.busy || !this.full) return;
    const { name, text } = this.full;
    this.#loadWhole(name, text);
  }

  /** A new angle turns the program: a preview or outline run of the old one no longer counts. */
  setRotation(deg: number) {
    if (this.busy || deg === this.rotation) return;
    this.rotation = deg;
    this.stamps = { ...this.stamps, previewSeen: false, framedAt: null };
  }

  /**
   * Undo of a new sheet corner: the old angle, and with it the preview and outline run that were
   * done for it, as long as the same job is loaded.
   */
  restoreRotation(deg: number, before: JobStamps) {
    if (this.busy) return;
    this.setRotation(deg);
    if (this.stamps.loadedAt === before.loadedAt) this.stamps = { ...this.stamps, previewSeen: before.previewSeen, framedAt: before.framedAt };
  }

  clear() {
    if (this.busy) return;
    this.full = null;
    this.resumedAt = 0;
    this.#rest = null;
    this.name = null;
    this.text = '';
    this.origin = null;
    this.run = 'idle';
    this.#lastJob = null;
    this.result = null;
  }

  /** Starts the loaded job on the machine; refused unless connected, idle and the report is fresh. */
  async start() {
    if (!this.program || this.errors.length || this.run === 'running' || this.run === 'detached' || machine.offsetPending || !this.wco) return;
    // The panel checks this too, but a start can come late (after the THC set point was awaited).
    if (machine.link !== 'connected' || machine.stale || machine.status?.state.kind !== 'idle') return;
    const lines: string[] = [JOB_PREAMBLE];
    const sourceLine = [0];
    this.effectiveText.split(/\r?\n/).forEach((raw, i) => {
      const line = sendableLine(raw);
      if (line === null) return;
      lines.push(line);
      sourceLine.push(i + 1);
    });
    await this.#send(lines, sourceLine, machine.sd === 'ready' ? 'sd' : 'stream', 'job');
  }

  /**
   * An outline run or sequence ended: `why` it stopped early, null when it went through. The
   * outline run says so in a notice; a sequence's caller does (see sequence).
   */
  #sideEnded(why: string | null) {
    this.task = null;
    const waiters = this.#endWaiters;
    this.#endWaiters = [];
    for (const done of waiters) done(why);
    if (this.kind !== 'frame') return;
    if (why === null) notice.show('Umriss abgefahren.');
    else notice.show(`Umriss abfahren abgebrochen (${why}).`, null, 'warn');
  }

  /** Moves around the job's outline at safe height, torch off: does the sheet fit? */
  async frame() {
    const b = this.program?.bounds;
    const wco = this.wco;
    if (!b || !wco || this.busy || machine.offsetPending) return;
    if (!this.checks?.xyTravelOk) return; // out of travel: framing would end in ALARM:2
    // Z15 above work zero may be above the top of travel when the zero sits high.
    const z = Math.min(FRAME_Z, TRAVEL.z[1] - FRAME_TOP_MARGIN - wco[2]);
    const lines = [
      'G90 G21 G54',
      `G0 Z${n(z)}`,
      `G0 X${n(b.minX)} Y${n(b.minY)}`,
      `G0 X${n(b.maxX)}`,
      `G0 Y${n(b.maxY)}`,
      `G0 X${n(b.minX)}`,
      `G0 Y${n(b.minY)}`,
    ];
    await this.#send(lines, lines.map(() => 0), 'stream', 'frame', 'Umriss läuft');
  }

  /**
   * Short command sequences that must not interleave with the console (probe test, "Z antasten").
   * `task` shows while it runs. Resolves once it ended: null when the controller took every line,
   * else why it stopped ("Gestoppt", the alarm …). The caller tells the operator.
   */
  async sequence(lines: string[], task: string): Promise<string | null> {
    if (this.busy) return 'Ein Job läuft';
    const ended = new Promise<string | null>((done) => this.#endWaiters.push(done));
    await this.#send(lines, lines.map(() => 0), 'stream', 'sequence', task);
    return ended;
  }

  /** "Antasten testen": down until the float switch triggers, then back up (see probeTest). */
  async testProbe(lines: string[]) {
    const why = await this.sequence(lines, 'Antasten wird getestet …');
    if (why === null) notice.show('Antasten getestet: Der Schwimmer hat ausgelöst.');
    else notice.show(`Antasten testen abgebrochen (${why}).`, null, 'warn');
  }

  /** Waiting for the end of the sequence under way (see sequence). */
  #endWaiters: ((why: string | null) => void)[] = [];

  async #send(lines: string[], sourceLine: number[], via: Via, kind: RunKind, task: string | null = null) {
    // Claimed before the first await, so a double tap cannot start a second run.
    if (this.run === 'running' || this.run === 'detached') return;
    this.run = 'running';
    this.kind = kind;
    if (kind === 'job') {
      this.#lastJob = null;
      this.endSeen = true;
      this.starts += 1;
      for (const fn of this.#startListeners) fn();
    }
    this.via = via;
    this.#sdPercent = 0;
    this.#sourceLine = sourceLine;
    this.#lineEnds = lineEnds(lines);
    this.#runSession = machine.session;
    this.ranOn = machine.target;
    this.acked = 0;
    this.total = lines.length;
    this.task = task;
    if (kind === 'job') this.result = null;
    try {
      await this.#listen();
      await backend.jobStart(lines, via === 'sd');
      // Only a job the controller took counts as started (the next load is for a new plate).
      if (kind === 'job') this.stamps = { ...this.stamps, started: true };
    } catch (e) {
      this.#ended('failed', 'refused', String(e));
    }
  }

  #listen() {
    this.#listening ??= backend.onJobEvent((ev) => this.#onEvent(ev)).catch((e: unknown) => {
      this.#listening = null; // listen again with the next run
      throw e;
    });
    return this.#listening;
  }

  #onEvent({ session, event }: SessionJobEvent) {
    if (this.adopted && this.run === 'detached' && session === this.#runSession) {
      if (event.type !== 'end') return;
      const ok = event.value.kind === 'done';
      this.#adoptedEnded(ok, ok ? 'Der Job von vorher ist zu Ende. Kerf hat ihn nicht verfolgt, Werkstück prüfen.' : 'Der Job von vorher wurde abgebrochen. Werkstück prüfen.');
      return;
    }
    if (this.run !== 'running' || session !== this.#runSession) return;
    if (event.type === 'progress') {
      this.acked = event.value.acked;
      return;
    }
    const end = event.value;
    if (end.kind === 'done' && this.kind === 'frame') this.stamps = { ...this.stamps, framedAt: Date.now() };
    if (end.kind === 'detached') {
      this.run = 'detached';
      this.#atRest.reset();
      this.result = this.#endText(end);
      return;
    }
    this.#ended(end.kind === 'done' ? 'done' : 'failed', end.kind, this.#endText(end));
  }

  #endText(end: JobEnd): string {
    switch (end.kind) {
      case 'done':
        return 'Fertig';
      case 'rejected':
        // An SD job reports the lines surely done before the error, not the line itself.
        return rejectedText({
          line: this.fileLine(this.#sourceLine[end.index] ?? 0),
          code: end.code,
          exact: this.via !== 'sd',
          step: this.kind === 'job' ? undefined : end.index + 1,
        });
      case 'alarm':
        return `Abgebrochen: ${alarmText(end.code)}`;
      case 'cancelled':
        return 'Gestoppt';
      case 'lost':
        return `Abgebrochen: ${end.reason}`;
      case 'detached':
        return `Verbindung unterbrochen (${end.reason}). Der Job läuft auf der Steuerung weiter.`;
    }
  }
}

function n(v: number): string {
  return String(Math.round(v * 1000) / 1000);
}

export const job = new JobStore();
