import type { ThcBackend, ThcEvent, ThcSettings, ThcStatus } from './types';

/**
 * Browser-preview THC: reports a cut at about the set point while `cutting`, else off.
 * The real THC simulator is in kerf-sim behind the Tauri backend.
 */
export function createMockThc(opts: { cutting?: boolean; absent?: boolean } = {}): ThcBackend {
  const handlers = new Set<(ev: ThcEvent) => void>();
  let session = 0;
  let timer: ReturnType<typeof setInterval> | undefined;
  const settings: ThcSettings = { targetVolts: 120, pierceDelayMs: 500, deadbandVolts: 1, gain: 0.4, maxSpeed: 10, maxOffsetMm: 10, maxDownMm: 3, antiDiveDvDt: 60, cornerPct: 60 };
  let t = 0;
  const status = (): ThcStatus => ({
    state: opts.cutting ? 'AKTIV' : 'AUS',
    code: opts.cutting ? 3 : 0,
    hold: '',
    volts: opts.cutting ? Math.round((settings.targetVolts! + Math.sin(t) * 0.8) * 10) / 10 : 0,
    target: settings.targetVolts!,
    offset: opts.cutting ? 0.42 : 0,
    enable: !!opts.cutting,
    arcOk: !!opts.cutting,
    adcOk: true,
    muxFault: false,
    lost: 0,
    rssi: -58,
  });
  return {
    async connect() {
      if (opts.absent) throw new Error('THC nicht erreichbar: keine Antwort von thc-plasma.local');
      clearInterval(timer);
      session += 1;
      timer = setInterval(() => {
        t += 0.3;
        handlers.forEach((h) => h({ session, status: status(), closed: null }));
      }, 100);
      return { session, url: 'ws://thc-plasma.local:81/' };
    },
    async disconnect() {
      clearInterval(timer);
    },
    async settings() {
      return { ...settings };
    },
    async set(values) {
      if (opts.cutting) throw new Error('THC ist nicht aus');
      Object.assign(settings, values);
      return { ...settings };
    },
    async onEvent(handler) {
      handlers.add(handler);
      return () => handlers.delete(handler);
    },
  };
}
