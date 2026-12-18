import type { JobEvent, MachineBackend, MachineEvent, MachineStatus, SessionEvent, SessionJobEvent, Target } from './types';

/**
 * A job held in contour `contour` (1-based) for screenshots, then ended as `end` says:
 * 'run' keeps it running, 'stop' as after Stopp, 'alarm' by a limit switch alarm, 'done' to the end.
 *
 * Browser preview URL params (parsed in backend/index.ts, started by job/run-preview.svelte.ts):
 * - `?job=sheet&demo&run=7`: the demo sheet (27 contours) running in contour 7, THC cutting;
 *   `?job&run=2` the small test plate (2 contours).
 * - `&end=stop`: stopped there ("Gestoppt in Kontur 7"); `&end=alarm`: aborted by an alarm
 *   (with the list after an alarm); `&end=done`: finished.
 * - Add `&ready` for a ticked list "Vor dem Start", `&view=draw|cut|library` for the status bar
 *   in another view, `&tab=thc` for another tab beside the run display.
 */
export interface MockRun {
  contour: number;
  end: 'run' | 'stop' | 'alarm' | 'done';
}

/** Lines a held job is acked past the pierce of its contour (inside the cut). */
const HOLD_INSIDE = 4;
/** Hard limit alarm: what `end: 'alarm'` reports. */
const LIMIT_ALARM = 1;

/**
 * Stand-in for the browser preview (`npm run dev:ui` without Tauri), used for UI work and screenshots.
 * Answers like an idle, unlocked machine. The real simulator is `kerf-sim` behind the Tauri backend.
 */
/**
 * `alarm`: 'start' = locked after power-on with unwired limit switches, 'code' = soft-limit alarm.
 * `controller`: how a real controller answers: 'fail' = no answer (after a short wait), 'hang' =
 * the attempt never ends; both only away from `foundAt`, where the network search finds it.
 */
/**
 * `adopt`: the connect takes over a session on which a job runs (the window was reloaded mid-job):
 * 'sd' a file job at 42 %, 'stream' a job the backend sends. `lateMs`: the first status report
 * comes this late (the disconnect question waits for it).
 */
export function createMockBackend(
  opts: {
    alarm?: 'start' | 'code';
    sd?: boolean;
    drop?: boolean;
    controller?: 'fail' | 'hang';
    foundAt?: string;
    run?: MockRun;
    adopt?: 'sd' | 'stream';
    lateMs?: number;
  } = {},
): MachineBackend {
  const handlers = new Set<(ev: SessionEvent) => void>();
  const jobHandlers = new Set<(ev: SessionJobEvent) => void>();
  const emitJob = (event: JobEvent) => jobHandlers.forEach((h) => h({ session, event }));
  let session = 0;
  const emit = (event: MachineEvent) => handlers.forEach((h) => h({ session, event }));
  let timer: ReturnType<typeof setInterval> | undefined;
  let dropped = false;
  /** State of a held job (`opts.run`); null: as `opts.alarm` says. */
  let held: 'run' | 'idle' | 'alarm' | null = null;
  const mpos = { x: 452, y: 233.5, z: -12 };
  // A zero near the table corner, so the demo sheet (`?demo`) fits the travel. "Null" moves it.
  const wco = { x: 5.853, y: 25.802, z: -15.8 };
  const status = (): MachineStatus => ({
    state: { kind: opts.adopt ? 'run' : (held ?? (opts.alarm ? 'alarm' : 'idle')) },
    mpos: { ...mpos },
    wpos: { x: mpos.x - wco.x, y: mpos.y - wco.y, z: mpos.z - wco.z },
    wco: { ...wco },
    feed: 0,
    spindle: 0,
    pins: { limitX: opts.alarm === 'start', limitY: opts.alarm === 'start', limitZ: false, probe: false, door: false, hold: false, reset: false, cycleStart: false },
    overrides: { feed: 100, rapid: 100, spindle: 100 },
    sd: opts.adopt === 'sd' ? { percent: 42, file: 'kerf-job.nc' } : null,
  });

  return {
    async connect(target: Target) {
      clearInterval(timer);
      // The controller answers only where the search found it.
      const away = target.kind === 'controller' && target.url !== opts.foundAt;
      if (away && opts.controller === 'hang') await new Promise(() => {});
      if (away && opts.controller === 'fail') {
        await new Promise((r) => setTimeout(r, 2500));
        throw new Error(`Keine Verbindung zu ${target.url}: keine Antwort innerhalb von 5 s`);
      }
      if (dropped) throw new Error('Keine Verbindung zu ws://192.168.0.190/: keine Antwort innerhalb von 5 s');
      session += 1;
      if (opts.drop) {
        setTimeout(() => {
          dropped = true;
          clearInterval(timer);
          emit({ type: 'disconnected', value: 'keine Daten seit 2 s' });
        }, 800);
      }
      const poll = () => (timer = setInterval(() => emit({ type: 'message', value: { type: 'status', value: status() } }), 200));
      if (opts.lateMs) timer = setTimeout(poll, opts.lateMs) as unknown as ReturnType<typeof setInterval>;
      else poll();
      if (opts.alarm === 'code') setTimeout(() => emit({ type: 'message', value: { type: 'alarm', value: 2 } }), 300);
      const busy = opts.adopt ?? null;
      return target.kind === 'controller' ? { session, url: target.url, name: 'fluidnc', busy } : { session, url: 'mock://vorschau', name: null, busy };
    },
    async disconnect(stop) {
      // The reset on disconnect stops a held job; without `stop` it goes on, as a file job would.
      const reset = stop && (held === 'run' || opts.adopt !== undefined);
      if (reset) held = 'alarm';
      clearInterval(timer);
      emit({ type: 'disconnected', value: 'getrennt' });
      return reset;
    },
    async send(line) {
      setOffset(line);
      emit({ type: 'message', value: { type: 'ok' } });
    },
    async realtime() {},
    async onEvent(handler) {
      handlers.add(handler);
      return () => handlers.delete(handler);
    },
    async jobStart(lines) {
      const pierces = lines.flatMap((l, i) => (/^M0*[34]\b/i.test(l) ? [i] : []));
      if (opts.run && pierces.length) {
        holdJob(lines.length, pierces, opts.run);
        return;
      }
      // Pretends the controller accepts one line every 50 ms.
      let acked = 0;
      const tick = setInterval(() => {
        acked += 1;
        emitJob({ type: 'progress', value: { acked, total: lines.length } });
        if (acked >= lines.length) {
          clearInterval(tick);
          emitJob({ type: 'end', value: { kind: 'done' } });
        }
      }, 50);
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

  /** Acks the job into contour `run.contour` at once and holds or ends it there. */
  function holdJob(total: number, pierces: number[], run: MockRun) {
    const pierce = pierces[Math.min(Math.max(run.contour, 1), pierces.length) - 1]!;
    const acked = run.end === 'done' ? total : Math.min(pierce + HOLD_INSIDE, total - 1);
    held = 'run';
    setTimeout(() => {
      emitJob({ type: 'progress', value: { acked, total } });
      if (run.end === 'run') return;
      held = run.end === 'alarm' ? 'alarm' : 'idle';
      if (run.end === 'alarm') emit({ type: 'message', value: { type: 'alarm', value: LIMIT_ALARM } });
      emitJob({ type: 'end', value: run.end === 'done' ? { kind: 'done' } : run.end === 'alarm' ? { kind: 'alarm', code: LIMIT_ALARM } : { kind: 'cancelled' } });
    }, 300);
  }
}
