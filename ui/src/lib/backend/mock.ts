import type { JobEvent, MachineBackend, MachineEvent, MachineStatus, SessionEvent, SessionJobEvent, Target } from './types';

/**
 * Stand-in for the browser preview (`npm run dev:ui` without Tauri), used for UI work and screenshots.
 * Answers like an idle, unlocked machine. The real simulator is `kerf-sim` behind the Tauri backend.
 */
/**
 * `alarm`: 'start' = locked after power-on with unwired limit switches, 'code' = soft-limit alarm.
 * `controller`: how a real controller answers: 'fail' = no answer (after a short wait), 'hang' =
 * the attempt never ends; both only away from `foundAt`, where the network search finds it.
 */
export function createMockBackend(
  opts: { alarm?: 'start' | 'code'; sd?: boolean; drop?: boolean; controller?: 'fail' | 'hang'; foundAt?: string } = {},
): MachineBackend {
  const handlers = new Set<(ev: SessionEvent) => void>();
  const jobHandlers = new Set<(ev: SessionJobEvent) => void>();
  const emitJob = (event: JobEvent) => jobHandlers.forEach((h) => h({ session, event }));
  let session = 0;
  const emit = (event: MachineEvent) => handlers.forEach((h) => h({ session, event }));
  let timer: ReturnType<typeof setInterval> | undefined;
  let dropped = false;
  const status = (): MachineStatus => ({
    state: { kind: opts.alarm ? 'alarm' : 'idle' },
    mpos: { x: 452, y: 233.5, z: -12 },
    // A zero near the table corner, so the demo sheet (`?demo`) fits the travel.
    wpos: { x: 446.147, y: 207.698, z: 3.8 },
    wco: { x: 5.853, y: 25.802, z: -15.8 },
    feed: 0,
    spindle: 0,
    pins: { limitX: opts.alarm === 'start', limitY: opts.alarm === 'start', limitZ: false, probe: false, door: false, hold: false, reset: false, cycleStart: false },
    overrides: { feed: 100, rapid: 100, spindle: 100 },
    sd: null,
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
      timer = setInterval(() => emit({ type: 'message', value: { type: 'status', value: status() } }), 200);
      if (opts.alarm === 'code') setTimeout(() => emit({ type: 'message', value: { type: 'alarm', value: 2 } }), 300);
      return target.kind === 'controller' ? { session, url: target.url, name: 'fluidnc' } : { session, url: 'mock://vorschau', name: null };
    },
    async disconnect() {
      clearInterval(timer);
      emit({ type: 'disconnected', value: 'getrennt' });
    },
    async send() {
      emit({ type: 'message', value: { type: 'ok' } });
    },
    async realtime() {},
    async onEvent(handler) {
      handlers.add(handler);
      return () => handlers.delete(handler);
    },
    async jobStart(lines) {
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
}
