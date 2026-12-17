import { backend } from '../backend';
import type { JobEnd, SessionJobEvent } from '../backend/types';
import { errorText, alarmText } from '../machine-format';
import { machine } from '../machine.svelte';
import { TRAVEL } from '../machine-limits';
import { checkProgram } from './checks';
import { parseLine, readProgram, type Program, type Vec3 } from './program';

export type RunState = 'idle' | 'running' | 'done' | 'failed';

/** Safe height for framing (mm above work zero). */
const FRAME_Z = 15;
/** Keep framing this far below the top of Z travel (mm). */
const FRAME_TOP_MARGIN = 1;

/**
 * Sent before every job: the reader assumes these modes, and an aborted probe test or console
 * command may have left others (G91, G20, G55 …) active on the controller.
 */
export const JOB_PREAMBLE = 'G90 G21 G17 G94 G54';

/** The loaded job, its checks, and the run on the machine. */
class JobStore {
  name = $state<string | null>(null);
  text = $state('');

  run = $state<RunState>('idle');
  acked = $state(0);
  total = $state(0);
  result = $state<string | null>(null);
  /** Simulation playhead in seconds; shared by the preview and the simulation view. */
  playhead = $state(0);

  /** Source line (1-based) for each line sent to the controller. */
  #sourceLine: number[] = [];
  #listening: Promise<unknown> | null = null;
  /** Session of the running job; events from another one are late leftovers. */
  #runSession = 0;

  // Through a string, so a new status with the same offset does not re-read the program.
  #wcoKey = $derived(machine.status?.wco ? `${machine.status.wco.x},${machine.status.wco.y},${machine.status.wco.z}` : '');
  wco = $derived<Vec3 | null>(this.#wcoKey ? (this.#wcoKey.split(',').map(Number) as Vec3) : null);
  /** Read again when the work offset changes: G53 moves depend on it. */
  program = $derived<Program | null>(this.name === null ? null : readProgram(this.text, { wco: this.wco ?? undefined }));
  checks = $derived(this.program ? checkProgram(this.program, this.wco) : null);
  errors = $derived(this.checks?.findings.filter((f) => f.level === 'error') ?? []);
  hints = $derived(this.checks?.findings.filter((f) => f.level === 'hint') ?? []);
  /** Last program line the controller accepted. It runs ahead of the torch by the planner buffer. */
  currentLine = $derived(this.acked > 0 ? (this.#sourceLine[this.acked - 1] ?? 0) : 0);
  /** Program time up to the last accepted line, for drawing progress. */
  sentT = $derived.by(() => {
    if (this.run === 'done') return Infinity;
    if (this.run !== 'running' || !this.program) return 0;
    const line = this.currentLine;
    let t = 0;
    for (const mv of this.program.moves) {
      if (mv.line > line) break;
      t = mv.t1;
    }
    return t;
  });

  load(name: string, text: string) {
    if (this.run === 'running') return;
    this.name = name;
    this.text = text;
    this.run = 'idle';
    this.acked = 0;
    this.total = 0;
    this.result = null;
    this.playhead = 0;
  }

  async loadFile(file: File) {
    this.load(file.name, await file.text());
  }

  /** The connection is gone; a running job cannot report its end any more. */
  connectionLost() {
    if (this.run !== 'running') return;
    this.run = 'failed';
    this.result = 'Abgebrochen: Verbindung getrennt';
  }

  clear() {
    if (this.run === 'running') return;
    this.name = null;
    this.text = '';
    this.run = 'idle';
    this.result = null;
  }

  /** Starts the loaded job on the machine. */
  async start() {
    if (!this.program || this.errors.length || this.run === 'running' || machine.offsetPending || !this.wco) return;
    const lines: string[] = [JOB_PREAMBLE];
    const sourceLine = [0];
    this.text.split(/\r?\n/).forEach((raw, i) => {
      const words = parseLine(raw);
      if (!words?.length) return;
      lines.push(raw.replace(/\(.*?\)/g, '').replace(/;.*$/, '').trim());
      sourceLine.push(i + 1);
    });
    await this.#send(lines, sourceLine);
  }

  /** Moves around the job's outline at safe height, torch off: does the sheet fit? */
  async frame() {
    const b = this.program?.bounds;
    const wco = this.wco;
    if (!b || !wco || this.run === 'running' || machine.offsetPending) return;
    if (!this.checks?.summary[0]?.ok) return; // out of travel: framing would end in ALARM:2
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
    await this.#send(lines, lines.map(() => 0));
  }

  /** Short command sequences that must not interleave with the console (probe test). */
  async sequence(lines: string[]) {
    if (this.run === 'running') return;
    await this.#send(lines, lines.map(() => 0));
  }

  async #send(lines: string[], sourceLine: number[]) {
    // Claimed before the first await, so a double tap cannot start a second run.
    if (this.run === 'running') return;
    this.run = 'running';
    this.#sourceLine = sourceLine;
    this.#runSession = machine.session;
    this.acked = 0;
    this.total = lines.length;
    this.result = null;
    try {
      this.#listening ??= backend.onJobEvent((ev) => this.#onEvent(ev));
      await this.#listening;
      await backend.jobStart(lines);
    } catch (e) {
      this.run = 'failed';
      this.result = String(e);
    }
  }

  #onEvent({ session, event }: SessionJobEvent) {
    if (this.run !== 'running' || session !== this.#runSession) return;
    if (event.type === 'progress') {
      this.acked = event.value.acked;
      return;
    }
    const end = event.value;
    this.run = end.kind === 'done' ? 'done' : 'failed';
    this.result = this.#endText(end);
  }

  #endText(end: JobEnd): string {
    switch (end.kind) {
      case 'done':
        return 'Fertig';
      case 'rejected': {
        const line = this.#sourceLine[end.index];
        return `Abgebrochen: Zeile ${line || end.index + 1} abgelehnt (error:${end.code} – ${errorText(end.code)})`;
      }
      case 'alarm':
        return `Abgebrochen: ${alarmText(end.code)}`;
      case 'cancelled':
        return 'Gestoppt';
      case 'lost':
        return `Abgebrochen: ${end.reason}`;
    }
  }
}

function n(v: number): string {
  return String(Math.round(v * 1000) / 1000);
}

export const job = new JobStore();
