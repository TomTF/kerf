import { untrack } from 'svelte';
import { backend } from '../backend';
import { plate } from '../cam/plate.svelte';
import type { Contact, JobEnd, MachineStatus, SessionJobEvent, Target } from '../backend/types';
import { detachedEnd, storage } from '../connection';
import { m } from '../i18n/i18n.svelte';
import { machine } from '../machine.svelte';
import { TRAVEL } from '../machine-limits';
import { notice } from '../notice.svelte';
import { profiles } from '../profile/profile.svelte';
import { RestWatch } from '../rest-watch';
import { approachLines, shownWay, type ApproachFacts } from './approach';
import { checkProgram, type Finding } from './checks';
import { foreignProbe } from './contact';
import { frameLines } from './frame';
import { readProgram, sendableLine, type Program, type Vec3 } from './program';
import { endReason, endText, lineEnds, openContour, runOutcome, runProgress, sdLinesDone, timeAtLine, type Contacts, type EndKind, type RunNote } from './run';
import type { RestMade } from './preflight';
import { nextStamps, type JobOrigin, type JobStamps } from './sheet-job';
import { readStopPoint, restoredStop, saveStopPoint, stopCause, type StopPoint } from './stop-point';
import { restFrom, rotateProgram } from './transform';
import { reloadPageOnHotUpdate } from '../hot-reload';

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

/** How far (mm) the probe test may search below the place where a probe ended without a contact. */
const BELOW_STOP = 5;
const NO_CONTACTS: Contacts = { all: 0, float: 0, contour: 0 };

/** The loaded job, its checks, and the run on the machine. */
class JobStore {
  constructor() {
    machine.onConnected((c) => this.adopt(c));
    const saved = readStopPoint(storage());
    if (saved) this.#restore(restoredStop(saved, Date.now()));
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
  /**
   * Where the interrupted job goes on (phase "Unterbrochen", see stop-point.ts); null when no job
   * is interrupted. Kept over loading the rest job and over a restart, until "Job beenden" or a
   * run that cuts the rest.
   */
  stopPoint = $state<StopPoint | null>(null);
  /** The stop point of the job run under way, as it is when Kerf loses sight of it. */
  #runStart: StopPoint | null = null;
  /** Why the sheet rotation may not change now (set by the phase, like machine.lockOffsets). */
  #rotationLock: () => string | null = () => null;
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
  note = $state<RunNote | null>(null);
  /** `note` as the panel shows it, in the current language. */
  get result(): string | null {
    return this.note && endText(this.note);
  }
  /** Makes the text of the outline run or sequence under way, so it follows a language switch. */
  #task = $state<(() => string) | null>(null);
  /** What the outline run or sequence under way does ("Umriss läuft", "Z wird angetastet …"); null otherwise. */
  get task(): string | null {
    return this.#task?.() ?? null;
  }
  /** With ohmic sensing: what stopped the probes of the current or last job run. */
  contacts = $state<Contacts>(NO_CONTACTS);
  /** What stopped the last probe of the current or last run. */
  #contact: Contact | null = null;
  /**
   * After a job stopped because neither contact showed: the machine Z a probe test must not go
   * below (see probeTest), until a test found a contact.
   */
  probeFloor = $state<number | null>(null);
  /** What the probe test found since then. */
  tested = $state<Contact | null>(null);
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
  #lastJob = $state<{ end: EndKind; line: number; note: RunNote } | null>(null);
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
  /** The whole job while a rest job is loaded (for drawing what is already cut). */
  fullProgram = $derived<Program | null>(
    this.full ? readProgram(rotateProgram(this.full.text, this.rotation).text, { wco: this.wco ?? undefined }) : null,
  );
  #torchPlace(): Vec3 | null {
    const at = machine.status?.mpos;
    return at && this.wco ? [at.x - this.wco[0], at.y - this.wco[1], at.z - this.wco[2]] : null;
  }
  /** Where the torch stood when the last job run started (work X/Y/Z). */
  #ranFrom = $state<Vec3 | null>(null);
  #stoodAt = '';
  /** Where the torch stands (work X/Y/Z, whole mm); while it moves, where it stood before. */
  #standsAt = $derived.by(() => {
    const at = this.#torchPlace();
    if (!at) return (this.#stoodAt = '');
    if (machine.status?.state.kind === 'idle' || !this.#stoodAt) this.#stoodAt = at.map(Math.round).join();
    return this.#stoodAt;
  });
  /**
   * `program` as the pictures show it: a rest job begins with the way Kerf puts before it, from
   * where the torch stands (once it was started, from where it stood then). Its lines are the same.
   */
  shown = $derived.by<Program | null>(() => {
    if (!this.program || this.resumedAt < 2) return this.program;
    // The way round the parts needs the CAM core.
    void plate.ready;
    const ran = this.#jobBusy || this.#lastJob;
    const at = ran ? this.#ranFrom : this.#standsAt ? (this.#standsAt.split(',').map(Number) as Vec3) : null;
    const way = shownWay(this.program, this.#restFacts, at);
    return way ? readProgram(this.effectiveText, { wco: this.wco ?? undefined, way }) : this.program;
  });
  /** `shown` begins where the torch stands; false while nobody knows where that is. */
  showsWay = $derived(this.shown?.moves[0]?.line === 0);
  checks = $derived(
    this.program
      ? checkProgram(this.program, this.wco, this.fullProgram && this.resumedAt > 1 ? { program: this.fullProgram, count: this.resumedAt - 1 } : undefined)
      : null,
  );
  #rotationFindings = $derived(this.#rotated.problems.map((p): Finding => ({ level: 'error', text: p.text, line: p.line, fix: 'zero', turn: true })));
  /** With ohmic sensing Kerf sets the height itself after a probe: it has to know the lines for it. */
  #probeFindings = $derived.by((): Finding[] => {
    if (this.name === null || !profiles.active.equipment.ohmic) return [];
    const own = this.effectiveText.split(/\r?\n/).flatMap((raw, i) => {
      const line = sendableLine(raw);
      return line === null ? [] : [{ line, at: i + 1 }];
    });
    const i = foreignProbe(own.map((l) => l.line));
    return i < 0 ? [] : [{ level: 'error', text: m().checks.foreignProbe, line: own[i]!.at, fix: 'sheet' }];
  });
  /** Everything found: lines that cannot be rotated, then the checks; lines as in the opened file. */
  findings = $derived(
    [...this.#rotationFindings, ...this.#probeFindings, ...(this.checks?.findings ?? [])].map((f) => (f.line ? { ...f, line: this.fileLine(f.line) || undefined } : f)),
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

  /** Time in `shown` up to the last accepted line of the job run, for drawing progress (also where it ended). */
  sentT = $derived.by(() => {
    const line = this.#jobBusy ? this.currentLine : (this.#lastJob?.line ?? 0);
    if (!this.#jobBusy && this.#lastJob?.end === 'done') return Infinity;
    return this.shown && line ? timeAtLine(this.shown, line) : 0;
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
          note: this.#lastJob.note,
          program: this.program,
          full: this.fullProgram,
          resumedAt: this.resumedAt,
          line: this.#lastJob.line,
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

  /**
   * Loads a job; refused (false) while one runs, and while a job is interrupted unless `end`: the
   * operator confirmed ending it ("Job beenden"), so going on is given up. A file is the default.
   */
  load(name: string, text: string, origin: JobOrigin = { kind: 'file' }, end = false): boolean {
    if (this.busy || (this.stopPoint && !end)) return false;
    this.#setStop(null);
    const prev = this.name === null ? null : { origin: this.origin, text: this.full?.text ?? this.text, stamps: this.stamps };
    this.stamps = nextStamps(prev, origin, text, Date.now());
    this.origin = origin;
    this.#loadWhole(name, text);
    return true;
  }

  /** The job turned a lot on the sheet (an unusual angle): the preview is to be watched again. */
  unseePreview() {
    if (this.stamps.previewSeen) this.stamps = { ...this.stamps, previewSeen: false };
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
    this.note = null;
    this.contacts = NO_CONTACTS;
    this.playhead = 0;
  }

  /** A picked file as the job; false when load refuses it (a job runs or is interrupted). */
  async loadFile(file: File): Promise<boolean> {
    return this.load(file.name, await file.text(), { kind: 'file' });
  }

  /** The connection is gone; a running job cannot report its end any more. */
  connectionLost(dropped: boolean) {
    // A job taken over that the backend sends stops with the session: the reset on purpose, the
    // stream with a dropped link. A file job goes on, as a detached one does.
    if (this.run === 'detached' && this.adopted === 'stream') return this.#adoptedEnded(false, { kind: 'adoptedEnd', how: 'link' });
    if (this.run !== 'running') return;
    // Disconnecting on purpose resets the controller (see src-tauri machine.rs `close`).
    if (this.via === 'sd' && dropped) {
      this.run = 'detached';
      this.#atRest.reset();
      this.note = { kind: 'dropped' };
      return;
    }
    this.#ended('failed', 'lost', { kind: 'disconnected' });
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
    this.note = { kind: 'adopted' };
    // A job the backend sends reports its end as a job event of that session.
    this.#listen().catch(() => {});
  }

  /**
   * The job taken over has ended; the loaded job's stamps and result stay as they were. When it is
   * the interrupted job Kerf ran before the reload (its stop point was restored), it is interrupted
   * again unless it went to its end.
   */
  #adoptedEnded(ok: boolean, note: RunNote) {
    const now = Date.now();
    machine.cutAt = now;
    this.run = ok ? 'done' : 'failed';
    this.adopted = null;
    this.note = note;
    const p = this.stopPoint;
    if (!p) return;
    const alarm = note.kind === 'adoptedEnd' && note.how === 'alarm';
    this.#setStop(ok ? null : { ...p, cause: alarm ? 'alarm' : 'other', note, limits: activeLimits(), at: now });
  }

  /** "Job anhalten und trennen": the reset on disconnect stopped the detached SD job. */
  stoppedOnDisconnect() {
    if (this.run !== 'detached') return;
    if (this.adopted) return this.#adoptedEnded(false, { kind: 'stoppedOnDisconnect' });
    this.#ended('failed', 'cancelled', { kind: 'stoppedOnDisconnect' });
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
      return this.#adoptedEnded(!alarm, { kind: 'adoptedEnd', how: alarm ? 'alarm' : 'done' });
    }
    // Idle without the SD field also follows a controller restart (e.g. plasma noise): only a
    // file read to its end counts as done.
    const complete = !alarm && this.sdPercent >= 99.5;
    const how = alarm ? 'alarm' : complete ? 'done' : 'lost';
    this.#ended(complete ? 'done' : 'failed', how, { kind: 'detachedEnd', how, pct: this.sdPercent });
  }

  #ended(run: 'done' | 'failed', end: EndKind, note: RunNote) {
    this.run = run;
    if (this.kind !== 'job') return this.#sideEnded(run === 'done' ? null : endReason(note));
    this.note = note;
    this.#lastJob = { end, line: this.currentLine, note };
    this.endSeen = false;
    // The sheet is cut (or partly): the list asks for the corner and the outline again before a
    // new start from the top. The preview belongs to the job and stays seen: a new sheet does not
    // change the job. A refused start cut nothing: an interruption from before stays.
    if (end === 'refused') return this.#save(this.stopPoint);
    const now = Date.now();
    this.stamps = { ...this.stamps, doneAt: now };
    machine.cutAt = now;
    this.#setStop(this.#stopAfter(end, note, now));
  }

  /** Where the job run that ended goes on; null when it cut everything. */
  #stopAfter(end: EndKind, note: RunNote, at: number): StopPoint | null {
    const start = this.#runStart;
    const p = this.program;
    if (end === 'done' || !start || !p) return null;
    const open = openContour(p, this.currentLine);
    if (open >= p.contours.length) return null;
    return { ...start, contour: open + (this.resumedAt || 1), cause: stopCause(end), note, limits: activeLimits(), at };
  }

  #setStop(p: StopPoint | null) {
    this.stopPoint = p;
    this.#save(p);
  }

  /** To the browser storage; when it is full the operator hears that a restart would lose the stop. */
  #save(p: StopPoint | null) {
    if (!saveStopPoint(storage(), p) && p) notice.show(m().machine.interrupted.notSaved, null, 'warn');
  }

  /**
   * After a restart: the interrupted job as it was, its rest still to be loaded. A job from the
   * sheet comes without its text; restoreSheet gives it once the sheet is loaded.
   */
  #restore(p: StopPoint) {
    this.origin = p.origin;
    this.rotation = p.rotation;
    this.#loadWhole(p.name, p.text);
    this.stamps = { loadedAt: Date.now(), previewSeen: false, framedAt: null, started: true, doneAt: p.at };
    this.endSeen = true;
    this.#setStop(p);
  }

  /** A job from the sheet was restored without its text (see #restore): it waits for restoreSheet. */
  get awaitsSheet(): boolean {
    return this.stopPoint !== null && this.stopPoint.text === '' && this.text === '';
  }

  /**
   * The text of a restored sheet job, made again from the sheet in Schneiden; null when the sheet
   * is no longer the one it was cut from: then going on is impossible and the stop is dropped.
   */
  restoreSheet(text: string | null) {
    const p = this.stopPoint;
    if (!p || !this.awaitsSheet) return;
    if (text === null) {
      this.dropStop();
      notice.show(m().machine.interrupted.sheetChanged, null, 'warn');
      return;
    }
    this.stopPoint = { ...p, text };
    this.#loadWhole(p.name, text);
  }

  /**
   * Gives up the interruption without loading anything: its record cannot be used (the sheet
   * changed), or a browser preview starts from a known state (`?reset`). No job afterwards.
   */
  dropStop() {
    if (this.busy) return;
    this.#setStop(null);
    this.clear();
  }

  /**
   * Replaces the loaded job by the part from contour `index` (0-based) on, e.g. after an arc
   * loss. Works on the file as loaded, so the rotation is applied on top as usual.
   */
  resumeFrom(index: number): string | null {
    if (this.busy) return m().jobRun.refuse.stillRunning;
    if (!this.name) return m().jobRun.refuse.noJob;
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

  /**
   * The same sheet job made again with other cut data (the feed of the last run kept for the
   * material): the stamps and how the last run ended stay, so Fertig stays. After a rest job the
   * whole job behind it is replaced; it is loaded with the next way on. False while a job runs or
   * waits to go on.
   */
  retake(text: string, origin: JobOrigin): boolean {
    if (this.busy || this.stopPoint || this.name === null) return false;
    // The last run's line (#lastJob) stays valid: a feed changes F words only, not the lines.
    this.origin = origin;
    if (this.full) this.full = { ...this.full, text };
    else this.text = text;
    return true;
  }

  /** Back to the whole job after a resume; the same job, so origin and stamps stay. */
  restoreFull() {
    if (this.busy || !this.full) return;
    const { name, text } = this.full;
    this.#loadWhole(name, text);
  }

  /**
   * "Job beenden" in the phase Unterbrochen: no going on. The whole job is loaded again for the
   * next sheet; the run that cut this one marked the zero as used, so the corner is set anew.
   */
  endInterrupted() {
    if (this.busy || !this.name) return;
    const whole = this.stopPoint ?? this.full ?? { name: this.name, text: this.text };
    this.#setStop(null);
    this.#loadWhole(whole.name, whole.text);
    this.endSeen = true;
  }

  /** Injected by the phase: while it gives a reason, setRotation changes nothing. */
  lockRotation(why: () => string | null) {
    this.#rotationLock = why;
  }

  /**
   * A new angle turns the program on the sheet: an outline run of the old one no longer counts. The
   * preview stays seen: it belongs to the job, the angle to the sheet (the travel check of the
   * sheet runs again by itself).
   */
  setRotation(deg: number) {
    if (this.busy || deg === this.rotation || this.#rotationLock()) return;
    this.rotation = deg;
    this.stamps = { ...this.stamps, framedAt: null };
  }

  /**
   * "Neues Blech einrichten" after Fertig: the old sheet's angle and outline run go with it; the
   * job and its seen preview stay (they belong to the job, not to the sheet).
   */
  newSheet() {
    if (this.busy || this.#rotationLock()) return;
    this.rotation = 0;
    this.stamps = { ...this.stamps, framedAt: null };
  }

  /**
   * Undo of a new sheet corner: the old angle, and with it the outline run that was done for it,
   * as long as the same job is loaded.
   */
  restoreRotation(deg: number, before: JobStamps) {
    if (this.busy) return;
    this.setRotation(deg);
    if (this.stamps.loadedAt === before.loadedAt) this.stamps = { ...this.stamps, framedAt: before.framedAt };
  }

  clear() {
    if (this.busy || this.stopPoint) return;
    this.full = null;
    this.resumedAt = 0;
    this.#rest = null;
    this.name = null;
    this.text = '';
    this.origin = null;
    this.run = 'idle';
    this.#lastJob = null;
    this.note = null;
  }

  /** Starts the loaded job on the machine; refused unless connected, idle and the report is fresh. */
  async start() {
    if (!this.program || this.errors.length || this.run === 'running' || this.run === 'detached' || machine.offsetPending || !this.wco) return;
    // The panel checks this too, but a start can come late (after the THC set point was awaited).
    if (machine.link !== 'connected' || machine.stale || machine.status?.state.kind !== 'idle') return;
    const from = this.#torchPlace();
    const facts = this.#restFacts;
    const lines: string[] = [JOB_PREAMBLE, ...(facts && from ? approachLines({ ...facts, from: [from[0], from[1]] }) : [])];
    this.#ranFrom = from;
    const sourceLine = lines.map(() => 0);
    this.effectiveText.split(/\r?\n/).forEach((raw, i) => {
      const line = sendableLine(raw);
      if (line === null) return;
      lines.push(line);
      sourceLine.push(i + 1);
    });
    // Ohmic sensing: Kerf sees after each probe which contact it was, so it sends the job itself.
    const sd = machine.sd === 'ready' && !profiles.active.equipment.ohmic;
    await this.#send(lines, sourceLine, sd ? 'sd' : 'stream', 'job');
  }

  /** What the way to a rest job goes by (from where the torch stands, round the free parts); null for a whole job. */
  get #restFacts(): Omit<ApproachFacts, 'from'> | null {
    if (!this.program || !this.fullProgram || !this.wco || this.resumedAt < 2) return null;
    const { rapidClearance, torchRadius, slatSpacing } = plate.options;
    return { program: this.program, full: this.fullProgram, resumedAt: this.resumedAt, wco: this.wco, air: rapidClearance, torchRadius, slatSpacing };
  }

  /**
   * An outline run or sequence ended: `why` it stopped early, null when it went through. The
   * outline run says so in a notice; a sequence's caller does (see sequence).
   */
  #sideEnded(why: string | null) {
    this.#task = null;
    const waiters = this.#endWaiters;
    this.#endWaiters = [];
    for (const done of waiters) done(why);
    if (this.kind !== 'frame') return;
    const t = m().jobRun.notice;
    if (why === null) notice.show(t.framed);
    else notice.show(t.frameStopped(why), null, 'warn');
  }

  /** Moves around the job's outline at safe height, torch off: does the sheet fit? */
  /**
   * "Umriss abfahren": the rectangle around the job at Z15, torch off. With `laser` (the crosshair's
   * offset to the torch, Optionen "Umriss abfahren mit Laser") the torch runs that much aside, so
   * the crosshair goes round the outline.
   */
  async frame(laser: { x: number; y: number } | null = null) {
    const b = this.program?.bounds;
    const wco = this.wco;
    if (!b || !wco || this.busy || machine.offsetPending) return;
    if (!this.checks?.xyTravelOk) return; // out of travel: framing would end in ALARM:2
    const dx = laser?.x ?? 0;
    const dy = laser?.y ?? 0;
    const x0 = b.minX - dx;
    const x1 = b.maxX - dx;
    const y0 = b.minY - dy;
    const y1 = b.maxY - dy;
    // The torch beside the job can leave the travel where the job itself does not.
    const inside = wco[0] + x0 >= TRAVEL.x[0] && wco[0] + x1 <= TRAVEL.x[1] && wco[1] + y0 >= TRAVEL.y[0] && wco[1] + y1 <= TRAVEL.y[1];
    if (!inside) {
      notice.show(m().jobRun.notice.frameLaserTravel, null, 'warn');
      return;
    }
    // Z15 above work zero may be above the top of travel when the zero sits high.
    const z = Math.min(FRAME_Z, TRAVEL.z[1] - FRAME_TOP_MARGIN - wco[2]);
    const lines = frameLines({ minX: x0, minY: y0, maxX: x1, maxY: y1 }, z);
    await this.#send(lines, lines.map(() => 0), 'stream', 'frame', () => m().jobRun.task.frame);
  }

  /**
   * Short command sequences that must not interleave with the console (probe test, "Z antasten").
   * `task` shows while it runs; it is a function (`() => m().….probing`) so it follows a language
   * switch. Resolves once it ended: null when the controller took every line, else why
   * it stopped ("Gestoppt", the alarm …). The caller tells the operator.
   */
  async sequence(lines: string[], task: () => string): Promise<string | null> {
    if (this.busy) return m().jobRun.refuse.jobRuns;
    const ended = new Promise<string | null>((done) => this.#endWaiters.push(done));
    await this.#send(lines, lines.map(() => 0), 'stream', 'sequence', task);
    return ended;
  }

  /** "Antasten testen": down until the float switch triggers, then back up (see probeTest). */
  async testProbe(lines: string[]) {
    const why = await this.sequence(lines, () => m().jobRun.task.probeTest);
    const t = m().jobRun.notice;
    if (why === null && this.#contact) {
      this.tested = this.#contact;
      this.probeFloor = null;
    }
    if (why === null && this.#contact === 'ohmic') notice.show(t.probeTestedOhmic);
    else if (why === null && this.#contact === 'float') notice.show(t.probeTestedFloat, null, 'warn');
    else if (why === null) notice.show(t.probeTested);
    else notice.show(t.probeTestStopped(why), null, 'warn');
  }

  /** Waiting for the end of the sequence under way (see sequence). */
  #endWaiters: ((why: string | null) => void)[] = [];

  async #send(lines: string[], sourceLine: number[], via: Via, kind: RunKind, task: (() => string) | null = null) {
    // Claimed before the first await, so a double tap cannot start a second run.
    if (this.run === 'running' || this.run === 'detached') return;
    this.run = 'running';
    this.kind = kind;
    if (kind === 'job') {
      this.#lastJob = null;
      this.endSeen = true;
      this.starts += 1;
      this.contacts = NO_CONTACTS;
      this.probeFloor = this.tested = null;
      // Saved before the controller has it: a reload mid-run still knows the job and the corner.
      const whole = this.full ?? { name: this.name ?? '', text: this.text };
      this.#runStart = {
        name: whole.name,
        text: whole.text,
        origin: this.origin,
        rotation: this.rotation,
        wco: this.wco,
        target: machine.target && { ...machine.target },
        homed: machine.homed,
        contour: this.resumedAt || 1,
        cause: 'other',
        note: null,
        limits: '',
        at: null,
      };
      this.#save(this.#runStart);
      for (const fn of this.#startListeners) fn();
    }
    this.via = via;
    this.#contact = null;
    this.#sdPercent = 0;
    this.#sourceLine = sourceLine;
    this.#lineEnds = lineEnds(lines);
    this.#runSession = machine.session;
    this.ranOn = machine.target;
    this.acked = 0;
    this.total = lines.length;
    this.#task = task;
    if (kind === 'job') this.note = null;
    try {
      await this.#listen();
      await backend.jobStart(lines, via === 'sd', profiles.active.equipment.ohmic);
      // Only a job the controller took counts as started (the next load is for a new plate).
      if (kind === 'job') this.stamps = { ...this.stamps, started: true };
    } catch (e) {
      this.#ended('failed', 'refused', { kind: 'refused', error: String(e) });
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
      this.#adoptedEnded(ok, { kind: 'adoptedEnd', how: ok ? 'done' : 'aborted' });
      return;
    }
    if (this.run !== 'running' || session !== this.#runSession) return;
    if (event.type === 'progress') {
      this.acked = event.value.acked;
      return;
    }
    if (event.type === 'probed') return this.#probed(event.value.index, event.value.by);
    const end = event.value;
    if (end.kind === 'done' && this.kind === 'frame') this.stamps = { ...this.stamps, framedAt: Date.now() };
    if (end.kind === 'detached') {
      this.run = 'detached';
      this.#atRest.reset();
      this.note = end;
      return;
    }
    const z = machine.status?.mpos?.z;
    if (end.kind === 'noContact' && this.kind === 'job' && z !== undefined) this.probeFloor = z - BELOW_STOP;
    this.#ended(end.kind === 'done' ? 'done' : 'failed', end.kind, this.#endNote(end));
  }

  /** A probe ended: counted for the job, so a shield that finds no contact is told. */
  #probed(index: number, by: Contact) {
    this.#contact = by;
    if (this.kind !== 'job' || !this.program) return;
    const { all, float, contour } = this.contacts;
    const here = openContour(this.program, this.#sourceLine[index] ?? 0) + (this.resumedAt || 1);
    this.contacts = by === 'float' ? { all: all + 1, float: float + 1, contour: here } : { all: all + 1, float, contour };
  }

  /** The controller's end as a note; a rejected line is named in the opened file. */
  #endNote(end: Exclude<JobEnd, { kind: 'detached' }>): RunNote {
    if (end.kind === 'noContact') return { kind: 'noContact' };
    if (end.kind !== 'rejected') return end;
    // An SD job reports the lines surely done before the error, not the line itself.
    return {
      kind: 'rejected',
      line: this.fileLine(this.#sourceLine[end.index] ?? 0),
      code: end.code,
      exact: this.via !== 'sd',
      step: this.kind === 'job' ? undefined : end.index + 1,
    };
  }
}

/** Limit switches that report "triggered" now, e.g. `X, Y`. */
function activeLimits(): string {
  return (['X', 'Y', 'Z'] as const).filter((a) => machine.status?.pins[`limit${a}`]).join(', ');
}

export const job = new JobStore();

reloadPageOnHotUpdate(import.meta.hot);
