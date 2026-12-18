import type { ThcBackend, ThcEvent, ThcSettings, ThcStatus } from './types';
import { locale } from '../i18n/i18n.svelte';

/** The backend's texts in the UI language, as the Rust side words them after set_language. */
const say = (de: string, en: string) => (locale.lang === 'de' ? de : en);

/**
 * Browser-preview THC: reports a cut at about the set point while `cutting`, else off; `hold`:
 * cutting, but holding the height because the voltage is out of range (the longest phase text).
 * The real THC simulator is in kerf-sim behind the Tauri backend.
 */
export function createMockThc(opts: { cutting?: boolean; absent?: boolean; hold?: boolean } = {}): ThcBackend {
  const handlers = new Set<(ev: ThcEvent) => void>();
  let session = 0;
  let timer: ReturnType<typeof setInterval> | undefined;
  const settings: ThcSettings = { targetVolts: 120, pierceDelayMs: 500, deadbandVolts: 1, gain: 0.4, maxSpeed: 10, maxOffsetMm: 10, maxDownMm: 3, antiDiveDvDt: 60, cornerPct: 60 };
  let t = 0;
  const status = (): ThcStatus => ({
    // The device language, like the firmware and kerf-sim: for display only, Kerf goes by `code`.
    state: opts.hold ? say('HALTEN', 'HOLD') : opts.cutting ? say('AKTIV', 'ACTIVE') : say('AUS', 'OFF'),
    code: opts.hold ? 4 : opts.cutting ? 3 : 0,
    hold: opts.hold ? 'SPG' : '',
    volts: opts.cutting ? Math.round((settings.targetVolts! + Math.sin(t) * 0.8) * 10) / 10 : 0,
    target: settings.targetVolts!,
    offset: opts.cutting ? 0.42 : 0,
    enable: !!opts.cutting,
    arcOk: !!opts.cutting && !opts.hold,
    adcOk: true,
    muxFault: false,
    lost: 0,
    rssi: -58,
  });
  return {
    async connect() {
      if (opts.absent) throw new Error(say('THC nicht erreichbar: keine Antwort von thc-plasma.local', 'THC not reachable: no answer from thc-plasma.local'));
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
      // The simulator's refusal; the real firmware answers in German until it speaks English too.
      if (opts.cutting) throw new Error(say('THC ist nicht aus', 'THC is not off'));
      Object.assign(settings, values);
      return { ...settings };
    },
    async onEvent(handler) {
      handlers.add(handler);
      return () => handlers.delete(handler);
    },
  };
}
