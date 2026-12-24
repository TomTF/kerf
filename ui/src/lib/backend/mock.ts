import type { JobEvent, MachineBackend, MachineEvent, MachineStatus, SessionEvent, SessionJobEvent, Target } from './types';
import type { Lang } from '../i18n/languages';

/**
 * A job held in contour `contour` (1-based) for screenshots, then ended as `end` says:
 * 'run' keeps it running, 'hold' too but paused (feed hold, torch off), 'stop' as after Stopp,
 * 'alarm' by a limit switch alarm (switch X stays
 * triggered), 'unlocked' the same and then unlocked as after a tap on "Entsperren" (the mock does
 * that itself, nothing sends `$X`), 'done' to the end. Only the first job is held: going on from a
 * contour then runs through like any other job, and after the alarm a homing (`$H`) or unlock
 * (`$X`) brings the mock back to Idle and lets the switch go (moving off it is not modelled).
 *
 * Browser preview URL params (parsed in backend/index.ts, started by job/run-preview.svelte.ts):
 * - `?job=sheet&demo&run=7`: the demo sheet (27 contours) running in contour 7, THC cutting
 *   while it runs (see `cutting`);
 *   `?job&run=2` the small test plate (2 contours).
 * - `&end=stop`: stopped there ("Gestoppt in Kontur 7"); `&end=alarm`: aborted by an alarm
 *   (with the list after an alarm); `&end=done`: finished; `&end=hold`: paused there.
 * - `&feed=90`: the feed override goes to 90 % in that contour ("ab Kontur 7"); without a run, from
 *   the start. `&end=done` ends the job half a second after the change.
 * - Add `&ready` for a ticked list "Vor dem Start", `&view=draw|cut|library` for the status bar
 *   in another view, `&tab=thc` for another tab beside the run display.
 */
export interface MockRun {
  contour: number;
  end: 'run' | 'hold' | 'stop' | 'alarm' | 'unlocked' | 'done';
}

/** Lines a held job is acked past the pierce of its contour (inside the cut). */
const HOLD_INSIDE = 4;
/** Hard limit alarm: what `end: 'alarm'` reports. */
const LIMIT_ALARM = 1;
/** A probe that reached its target without touching the sheet. */
const PROBE_ALARM = 5;
/**
 * Machine Z where the float switch triggers on the sheet. With the switch travel of 1,5 mm the
 * default zero below (Z −15,8) lies on its surface, as after "Z antasten".
 */
const SHEET_Z = -17.3;

/**
 * Stand-in for screenshots of the browser preview, asked for by a URL param (backend/index.ts): it
 * stands in a given state and only ticks a job's lines off, nothing moves. The simulator that
 * drives is `kerf-sim`, behind the Tauri backend and in the browser (sim.ts).
 */
/**
 * `alarm`: 'start' = locked after power-on with unwired limit switches, 'code' = soft-limit alarm.
 * `controller`: how a real controller answers: 'fail' = no answer (after a short wait), 'hang' =
 * the attempt never ends; both only away from `foundAt`, where the network search finds it.
 */
/**
 * `adopt`: the connect takes over a session on which a job runs (the window was reloaded mid-job):
 * 'sd' a file job at 42 %, 'stream' a job the backend sends. `lateMs`: the first status report
 * comes this late (the disconnect question waits for it). `zTop`: the Z zero still at the top of
 * the travel, the torch up there too (after power-on and homing, before "Z antasten"). `feed`:
 * the feed override at the start (%).
 *
 * Realtime commands act as on the controller, as far as the preview needs them: feed hold pauses
 * a running job (Hold) and cycle start goes on, the feed override steps by 10 % within 10 … 200 %
 * and is reported, a reset ends the job as stopped and puts the override back to 100 %.
 */
export function createMockBackend(
  opts: {
    alarm?: 'start' | 'code';
    sd?: boolean;
    drop?: boolean;
    controller?: 'fail' | 'hang';
    foundAt?: string;
    run?: MockRun;
    /** The job after the held one (`run`) is held as this says, e.g. the new parts beside the cut ones. */
    runAgain?: MockRun;
    adopt?: 'sd' | 'stream';
    lateMs?: number;
    zTop?: boolean;
    feed?: number;
  } = {},
): MachineBackend & { cutting(): boolean } {
  const handlers = new Set<(ev: SessionEvent) => void>();
  const jobHandlers = new Set<(ev: SessionJobEvent) => void>();
  const emitJob = (event: JobEvent) => jobHandlers.forEach((h) => h({ session, event }));
  let session = 0;
  /** The language of the backend's own texts, as `setLanguage` set it (the Rust backend's default is German). */
  let lang: Lang = 'de';
  const say = (de: string, en: string) => (lang === 'de' ? de : en);
  const emit = (event: MachineEvent) => handlers.forEach((h) => h({ session, event }));
  let timer: ReturnType<typeof setInterval> | undefined;
  let dropped = false;
  /** State of a held job (`opts.run`); null: as `opts.alarm` says. */
  let held: 'run' | 'idle' | 'alarm' | null = null;
  /** The first job was held as `opts.run` says; later ones run through (the second as `opts.runAgain`). */
  let heldOnce = false;
  let heldTwice = false;
  /** The limit switch a held job's alarm hit (X) reports "triggered". */
  let limitHit = false;
  /** A job that runs through line by line (not held); its timer. */
  let ticking: ReturnType<typeof setInterval> | undefined;
  /** That job ignites (an outline run or a probe test does not). */
  let tickingCuts = false;
  /** Feed hold: the job stands until cycle start. */
  let paused = false;
  /** The feed override; `opts.feed` is set in the contour a held job stops in (`opts.run`). */
  let feed = opts.run ? 100 : (opts.feed ?? 100);
  const mpos = { x: 452, y: 233.5, z: opts.zTop ? 0 : -12 };
  // A zero near the table corner, so the demo sheet (`?demo`) fits the travel. "Null" moves it.
  const wco = { x: 5.853, y: 25.802, z: opts.zTop ? 0 : -15.8 };
  /** G91 is on (a probe sequence). */
  let relative = false;
  const status = (): MachineStatus => ({
    // Hold:0 is a hold that has come to a stop.
    state: paused ? { kind: 'hold', code: 0 } : { kind: opts.adopt ? 'run' : (held ?? (ticking ? 'run' : opts.alarm ? 'alarm' : 'idle')) },
    mpos: { ...mpos },
    wpos: { x: mpos.x - wco.x, y: mpos.y - wco.y, z: mpos.z - wco.z },
    wco: { ...wco },
    feed: 0,
    spindle: 0,
    pins: { limitX: opts.alarm === 'start' || limitHit, limitY: opts.alarm === 'start', limitZ: false, probe: false, toolsetter: false, door: false, hold: false, reset: false, cycleStart: false },
    overrides: { feed, rapid: 100, spindle: 100 },
    sd: opts.adopt === 'sd' ? { percent: 42, file: 'kerf-job.nc' } : null,
  });

  return {
    /**
     * The torch burns: a job runs and is not paused. The preview THC reports a cut only then, so
     * before the start it is off and its set point may be changed, as on the machine.
     */
    cutting() {
      return (held === 'run' || (ticking !== undefined && tickingCuts)) && !paused;
    },
    async connect(target: Target) {
      clearInterval(timer);
      // The controller answers only where the search found it.
      const away = target.kind === 'controller' && target.url !== opts.foundAt;
      if (away && opts.controller === 'hang') await new Promise(() => {});
      if (away && opts.controller === 'fail') {
        await new Promise((r) => setTimeout(r, 2500));
        throw new Error(say(`Keine Verbindung zu ${target.url}: keine Antwort innerhalb von 5 s`, `No connection to ${target.url}: no answer within 5 s`));
      }
      if (dropped) throw new Error(say('Keine Verbindung zu ws://192.168.0.190/: keine Antwort innerhalb von 5 s', 'No connection to ws://192.168.0.190/: no answer within 5 s'));
      session += 1;
      if (opts.drop) {
        setTimeout(() => {
          dropped = true;
          clearInterval(timer);
          emit({ type: 'disconnected', value: say('keine Daten seit 2 s', 'no data for 2 s') });
        }, 800);
      }
      const poll = () => (timer = setInterval(() => emit({ type: 'message', value: { type: 'status', value: status() } }), 200));
      if (opts.lateMs) timer = setTimeout(poll, opts.lateMs) as unknown as ReturnType<typeof setInterval>;
      else poll();
      if (opts.alarm === 'code') setTimeout(() => emit({ type: 'message', value: { type: 'alarm', value: 2 } }), 300);
      const busy = opts.adopt ?? null;
      return target.kind === 'controller' ? { session, url: target.url, name: 'fluidnc', busy } : { session, url: say('mock://vorschau', 'mock://preview'), name: null, busy };
    },
    async disconnect(stop) {
      // The reset on disconnect stops a held job; without `stop` it goes on, as a file job would.
      const reset = stop && (held === 'run' || opts.adopt !== undefined);
      if (reset) held = 'alarm';
      clearInterval(timer);
      emit({ type: 'disconnected', value: say('getrennt', 'disconnected') });
      return reset;
    },
    async send(line) {
      // Homing or unlocking ends the alarm a held job ended in.
      if (held === 'alarm' && /^\$[HX]$/i.test(line.trim())) {
        held = 'idle';
        limitHit = false;
      }
      setOffset(line);
      emit({ type: 'message', value: { type: 'ok' } });
    },
    async realtime(cmd) {
      const runs = held === 'run' || ticking !== undefined;
      if (cmd === 'feedHold' && runs) paused = true;
      else if (cmd === 'cycleStart') paused = false;
      else if (cmd === 'feedReset') feed = 100;
      else if (cmd === 'feedPlus10') feed = Math.min(200, feed + 10);
      else if (cmd === 'feedMinus10') feed = Math.max(10, feed - 10);
      else if (cmd === 'reset') {
        paused = false;
        feed = 100;
        if (!runs) return;
        clearInterval(ticking);
        ticking = undefined;
        if (held === 'run') held = 'idle';
        emitJob({ type: 'end', value: { kind: 'cancelled' } });
      }
    },
    async onEvent(handler) {
      handlers.add(handler);
      return () => handlers.delete(handler);
    },
    async jobStart(lines) {
      const pierces = lines.flatMap((l, i) => (/^M0*[34]\b/i.test(l) ? [i] : []));
      if (opts.run && pierces.length && !heldOnce) {
        heldOnce = true;
        holdJob(lines.length, pierces, opts.run);
        return;
      }
      if (opts.runAgain && pierces.length && heldOnce && !heldTwice) {
        heldTwice = true;
        holdJob(lines.length, pierces, opts.runAgain);
        return;
      }
      // Pretends the controller accepts one line every 50 ms, none while it holds.
      tickingCuts = pierces.length > 0;
      let acked = 0;
      const tick = setInterval(() => {
        if (paused) return;
        if (!moveZ(lines[acked] ?? '')) {
          clearInterval(tick);
          ticking = undefined;
          held = 'alarm';
          emit({ type: 'message', value: { type: 'alarm', value: PROBE_ALARM } });
          emitJob({ type: 'end', value: { kind: 'alarm', code: PROBE_ALARM } });
          return;
        }
        acked += 1;
        emitJob({ type: 'progress', value: { acked, total: lines.length } });
        if (acked >= lines.length) {
          clearInterval(tick);
          ticking = undefined;
          emitJob({ type: 'end', value: { kind: 'done' } });
        }
      }, 50);
      ticking = tick;
    },
    async sdReady() {
      return opts.sd ?? false;
    },
    async scan() {
      await new Promise((r) => setTimeout(r, 600));
      return [{ url: opts.foundAt ?? 'ws://192.168.0.190/', hostName: 'fluidnc', version: 'v4.0.3' }];
    },
    async onJobEvent(handler) {
      jobHandlers.add(handler);
      return () => jobHandlers.delete(handler);
    },
    async setLanguage(to) {
      lang = to;
    },
  };

  /** `G10 L20 P1 X0` (zero here) and `G10 L2 P1 X5.8` (offset back) change the work offset. */
  function setOffset(line: string) {
    const m = /^G10\s*L(2|20)\s*P1\s*(.*)$/i.exec(line.trim());
    if (!m) return;
    for (const [, axis, value] of m[2]!.matchAll(/([XYZ])\s*([-+]?[\d.]+)/gi)) {
      const a = axis!.toLowerCase() as 'x' | 'y' | 'z';
      wco[a] = m[1] === '2' ? Number(value) : mpos[a] - Number(value);
    }
  }

  /**
   * What a job line does to Z, as far as the preview needs it: G90/G91, Z moves, a probe that
   * stops on the sheet, G10. False when a probe found no sheet (the controller raises ALARM:5).
   */
  function moveZ(line: string): boolean {
    const l = line.toUpperCase();
    if (/G91(?![.\d])/.test(l)) relative = true;
    if (/G90(?![.\d])/.test(l)) relative = false;
    if (/^G10\b/.test(l)) {
      setOffset(line);
      return true;
    }
    const m = /Z\s*([-+]?[\d.]+)/.exec(l);
    if (!m) return true;
    const v = Number(m[1]);
    const target = /G53/.test(l) ? v : relative ? mpos.z + v : wco.z + v;
    if (!/G38\.2/.test(l)) {
      mpos.z = target;
      return true;
    }
    if (target > SHEET_Z) return false;
    mpos.z = SHEET_Z;
    return true;
  }

  /** Acks the job into contour `run.contour` at once and holds or ends it there. */
  function holdJob(total: number, pierces: number[], run: MockRun) {
    const pierce = pierces[Math.min(Math.max(run.contour, 1), pierces.length) - 1]!;
    const acked = Math.min(pierce + HOLD_INSIDE, total - 1);
    held = 'run';
    setTimeout(() => {
      emitJob({ type: 'progress', value: { acked, total } });
      // The override changes in that contour ("ab Kontur 7"); a status report carries it.
      if (opts.feed) feed = opts.feed;
      if (run.end === 'hold') paused = true;
      if (run.end === 'run' || run.end === 'hold') return;
      setTimeout(() => end(total, run), 500);
    }, 300);
  }

  /** Ends a held job as `run.end` says. */
  function end(total: number, run: MockRun) {
    // A Stopp in between ended it already.
    if (held !== 'run') return;
    if (run.end === 'done') emitJob({ type: 'progress', value: { acked: total, total } });
    const alarm = run.end === 'alarm' || run.end === 'unlocked';
    held = alarm ? 'alarm' : 'idle';
    limitHit = alarm;
    if (alarm) emit({ type: 'message', value: { type: 'alarm', value: LIMIT_ALARM } });
    emitJob({ type: 'end', value: run.end === 'done' ? { kind: 'done' } : alarm ? { kind: 'alarm', code: LIMIT_ALARM } : { kind: 'cancelled' } });
    if (run.end === 'unlocked') {
      setTimeout(() => {
        held = 'idle';
        limitHit = false;
      }, 600);
    }
  }
}
