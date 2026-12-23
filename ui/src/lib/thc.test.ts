// The THC store against fake backends: when settings may be changed, when they are read again,
// and what happens when the THC goes silent.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MachineBackend, MachineStatus, SessionEvent, ThcBackend, ThcEvent, ThcSettings, ThcStatus } from './backend/types';

const fake = vi.hoisted(() => ({
  machineHandler: null as ((ev: SessionEvent) => void) | null,
  thcHandler: null as ((ev: ThcEvent) => void) | null,
  machineSession: 0,
  thcSession: 0,
  thcConnects: 0,
  settingsCalls: 0,
  sets: [] as Record<string, number>[],
  /** What the THC holds. */
  settings: { targetVolts: 120, gain: 0.4 } as Record<string, number>,
}));

vi.mock('./backend', () => {
  const backend: MachineBackend = {
    async setLanguage() {},
    async connect() {
      fake.machineSession += 1;
      return { session: fake.machineSession, url: 'ws://127.0.0.1:9000/', name: null };
    },
    async disconnect() {
      return false;
    },
    async send() {},
    async realtime() {},
    async onEvent(handler) {
      fake.machineHandler = handler;
      return () => {};
    },
    async jobStart() {},
    async sdReady() {
      return false;
    },
    async scan() {
      return [];
    },
    async onJobEvent() {
      return () => {};
    },
  };
  const thcBackend: ThcBackend = {
    async connect() {
      fake.thcConnects += 1;
      fake.thcSession += 1;
      return { session: fake.thcSession, url: 'ws://127.0.0.1:9001/' };
    },
    async disconnect() {},
    async settings() {
      fake.settingsCalls += 1;
      return { ...fake.settings };
    },
    async set(values: ThcSettings) {
      fake.sets.push(values);
      Object.assign(fake.settings, values);
      return { ...fake.settings };
    },
    async onEvent(handler) {
      fake.thcHandler = handler;
      return () => {};
    },
  };
  return { backend, thcBackend, isTauri: false };
});

function machineReport(session: number, kind: 'idle' | 'run') {
  const value: MachineStatus = {
    state: { kind },
    mpos: { x: 0, y: 0, z: 0 },
    wpos: { x: 0, y: 0, z: 0 },
    wco: { x: 0, y: 0, z: 0 },
    feed: 0,
    spindle: 0,
    pins: { limitX: false, limitY: false, limitZ: false, probe: false, toolsetter: false, door: false, hold: false, reset: false, cycleStart: false },
    overrides: null,
    sd: null,
  };
  fake.machineHandler?.({ session, event: { type: 'message', value: { type: 'status', value } } });
}

function thcReport(s: Partial<ThcStatus> = {}) {
  const status: ThcStatus = {
    state: 'AUS',
    code: 0,
    hold: '',
    volts: 0,
    target: fake.settings.targetVolts!,
    offset: 0,
    enable: false,
    arcOk: false,
    adcOk: true,
    muxFault: false,
    lost: 0,
    rssi: -60,
    ...s,
  };
  fake.thcHandler?.({ session: fake.thcSession, status, closed: null });
}

async function settle() {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

/** Machine on the simulator and idle, the THC with it, off and reporting. */
async function connected() {
  vi.resetModules();
  const { machine } = await import('./machine.svelte');
  const { job } = await import('./job/job.svelte');
  const { thc } = await import('./thc.svelte');
  await machine.connect({ kind: 'simulator' });
  machineReport(machine.session, 'idle');
  // What the module's effect does once the machine is connected (effects do not run in these tests).
  thc.follow(machine.targetKind);
  await settle();
  thcReport();
  return { machine, job, thc };
}

beforeEach(() => {
  fake.machineHandler = null;
  fake.thcHandler = null;
  fake.thcConnects = 0;
  fake.settingsCalls = 0;
  fake.sets = [];
  fake.settings = { targetVolts: 120, gain: 0.4 };
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('changing settings', () => {
  const REFUSED = 'Nur möglich, solange der THC aus ist und kein Job läuft';

  it('works while the THC is off, no job runs and the machine is idle', async () => {
    const { thc } = await connected();
    expect(thc.link).toBe('connected');
    expect(thc.settings).toEqual({ targetVolts: 120, gain: 0.4 });
    expect(thc.editable).toBe(true);
    expect(await thc.set({ targetVolts: 130 })).toBeNull();
    expect(fake.sets).toEqual([{ targetVolts: 130 }]);
    expect(thc.settings?.targetVolts).toBe(130);
  });

  it('is refused while a job runs, also between two contours', async () => {
    const { thc, job } = await connected();
    job.run = 'running';
    expect(await thc.set({ targetVolts: 130 })).toBe(REFUSED);
    job.run = 'detached';
    expect(await thc.set({ targetVolts: 130 })).toBe(REFUSED);
    expect(fake.sets).toEqual([]);
  });

  it('is refused while the THC regulates or is switched on', async () => {
    const { thc } = await connected();
    thcReport({ code: 3, state: 'AKTIV', enable: true, arcOk: true });
    expect(await thc.set({ targetVolts: 130 })).toBe(REFUSED);
    thcReport({ code: 0, enable: true });
    expect(await thc.set({ targetVolts: 130 })).toBe(REFUSED);
    expect(fake.sets).toEqual([]);
  });

  it('is refused while the machine moves', async () => {
    const { thc, machine } = await connected();
    machineReport(machine.session, 'run');
    expect(await thc.set({ targetVolts: 130 })).toBe(REFUSED);
    expect(fake.sets).toEqual([]);
  });

  it('is refused on old values', async () => {
    const { thc, machine } = await connected();
    await vi.advanceTimersByTimeAsync(2000);
    machineReport(machine.session, 'idle');
    expect(thc.stale).toBe(true);
    expect(await thc.set({ targetVolts: 130 })).toBe(REFUSED);
    expect(fake.sets).toEqual([]);
  });
});

describe('a set point changed at the THC', () => {
  it('reads the settings again, once', async () => {
    const { thc } = await connected();
    expect(fake.settingsCalls).toBe(1);
    // The knob turned to 125 V: the reports show it before Kerf's settings do.
    fake.settings.targetVolts = 125;
    thcReport({ target: 125 });
    thcReport({ target: 125 });
    thcReport({ target: 125 });
    expect(fake.settingsCalls).toBe(2);
    await settle();
    expect(thc.settings?.targetVolts).toBe(125);
    thcReport({ target: 125 });
    expect(fake.settingsCalls).toBe(2);
  });

  it('a difference within the display rounding is no change', async () => {
    await connected();
    thcReport({ target: 120.04 });
    expect(fake.settingsCalls).toBe(1);
  });
});

describe('a silent THC', () => {
  it('turns old after 1.5 s, counts as lost after 5 s and is tried again', async () => {
    const { thc } = await connected();
    await vi.advanceTimersByTimeAsync(1000);
    expect(thc.stale).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(thc.stale).toBe(true);
    expect(thc.link).toBe('connected');
    await vi.advanceTimersByTimeAsync(3600);
    expect(thc.link).toBe('off');
    expect(thc.error).toBe('THC sendet nichts mehr');
    // Kerf's own reason is worded when shown: it follows a language switch.
    const { locale } = await import('./i18n/i18n.svelte');
    locale.lang = 'en';
    expect(thc.error).toBe('THC stopped sending');
    locale.lang = 'de';
    expect(thc.status).toBeNull();
    expect(fake.thcConnects).toBe(1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(fake.thcConnects).toBe(2);
    expect(thc.link).toBe('connected');
  });

  it('a report in time keeps it fresh', async () => {
    const { thc } = await connected();
    await vi.advanceTimersByTimeAsync(1200);
    thcReport();
    await vi.advanceTimersByTimeAsync(1200);
    expect(thc.stale).toBe(false);
  });
});

describe('the last report', () => {
  it('stays when the THC goes silent or is closed, until a new report or forgetArc', async () => {
    const { thc } = await connected();
    thcReport({ arcOk: true, enable: true, code: 3, state: 'AKTIV' });
    await vi.advanceTimersByTimeAsync(6000); // silent: lost
    expect(thc.link).toBe('off');
    expect(thc.status).toBeNull();
    expect(thc.last?.arcOk).toBe(true);
    thc.follow(null); // the machine was closed ("Nicht mehr versuchen")
    await settle();
    expect(thc.last?.arcOk).toBe(true);
    thc.forgetArc();
    expect(thc.last).toBeNull();
  });

  it('is replaced by each report', async () => {
    const { thc } = await connected();
    thcReport({ arcOk: true, enable: true });
    thcReport();
    expect(thc.last?.arcOk).toBe(false);
  });
});

describe('forgetting the torch state', () => {
  it('not on the Idle of a pierce dwell, nor while a job runs; after a while at rest without a job', async () => {
    const { machine, thc } = await connected();
    thcReport({ arcOk: true, enable: true, code: 3, state: 'AKTIV' });
    const t = Date.now();
    const seen = (kind: 'idle' | 'run', dt: number, busy = false) => {
      machineReport(machine.session, kind);
      thc.machineSeen(machine.status, true, busy, t + dt);
    };
    seen('idle', 0); // one Idle: a dwell or the arc wait
    seen('run', 200);
    expect(thc.last?.arcOk).toBe(true);
    for (const dt of [400, 1000, 2000, 3000]) seen('idle', dt, true); // a job runs
    expect(thc.last?.arcOk).toBe(true);
    seen('idle', 3200);
    seen('idle', 4000);
    expect(thc.last?.arcOk).toBe(true);
    seen('idle', 4800);
    expect(thc.last).toBeNull();
  });
});
