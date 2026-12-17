// The machine store against a fake backend: the start sequence and what goes to the controller
// right after connecting.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Connected, MachineBackend, MachineStatus, SessionEvent, Target } from './backend/types';

const fake = vi.hoisted(() => {
  const state = {
    handler: null as ((ev: SessionEvent) => void) | null,
    /** What the next connect does. */
    answer: 'ok' as 'ok' | 'fail',
    connects: [] as unknown[],
    /** Everything that would reach the controller apart from connecting. */
    sent: [] as string[],
    sdChecks: 0,
  };
  return state;
});

vi.mock('./backend', () => {
  let session = 0;
  const backend: MachineBackend = {
    async connect(target: Target): Promise<Connected> {
      fake.connects.push(target);
      if (fake.answer === 'fail') throw new Error('Keine Verbindung zu ws://192.168.0.190/: keine Antwort innerhalb von 5 s');
      session += 1;
      return { session, url: target.kind === 'controller' ? target.url : 'ws://127.0.0.1:9000/', name: target.kind === 'controller' ? 'plasma' : null };
    },
    async disconnect() {},
    async send(line) {
      fake.sent.push(line);
    },
    async realtime(command) {
      fake.sent.push(`realtime:${command}`);
    },
    async onEvent(handler) {
      fake.handler = handler;
      return () => {};
    },
    async jobStart() {
      fake.sent.push('jobStart');
    },
    async sdReady() {
      fake.sdChecks += 1;
      return true;
    },
    async scan() {
      return [];
    },
    async onJobEvent() {
      return () => {};
    },
  };
  return { backend, isTauri: false };
});

const CONTROLLER: Target = { kind: 'controller', url: 'ws://192.168.0.190/' };

function report(machine: { session: number }, kind: 'idle' | 'run' | 'home' | 'alarm', sd: MachineStatus['sd'] = null) {
  const value: MachineStatus = {
    state: { kind },
    mpos: { x: 0, y: 0, z: 0 },
    wpos: { x: 0, y: 0, z: 0 },
    wco: null,
    feed: 0,
    spindle: 0,
    pins: { limitX: false, limitY: false, limitZ: false, probe: false, door: false, hold: false, reset: false, cycleStart: false },
    overrides: null,
    sd,
  };
  fake.handler?.({ session: machine.session, event: { type: 'message', value: { type: 'status', value } } });
}

/** A fresh store per test: it is a module singleton. */
async function freshMachine() {
  vi.resetModules();
  return (await import('./machine.svelte')).machine;
}

beforeEach(() => {
  fake.handler = null;
  fake.answer = 'ok';
  fake.connects = [];
  fake.sent = [];
  fake.sdChecks = 0;
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('start sequence', () => {
  it('does nothing without a last target', async () => {
    const machine = await freshMachine();
    await machine.startup(null);
    expect(fake.connects).toEqual([]);
    expect(machine.link).toBe('disconnected');
  });

  it('connects once to the last target and only reads', async () => {
    const machine = await freshMachine();
    await machine.startup(CONTROLLER);
    expect(machine.link).toBe('connected');
    expect(machine.name).toBe('plasma');
    expect(machine.lastTarget).toEqual(CONTROLLER);
    report(machine, 'idle');
    await vi.advanceTimersByTimeAsync(5000);
    // No unlock, reset, feed hold or anything else went out on its own.
    expect(fake.sent).toEqual([]);
  });

  it('tries once and explains a failure in plain words', async () => {
    const machine = await freshMachine();
    fake.answer = 'fail';
    await machine.startup(CONTROLLER);
    expect(machine.link).toBe('disconnected');
    expect(machine.reconnect).toBeNull();
    expect(machine.failure?.text).toBe('Keine Antwort von 192.168.0.190. Ist die Maschine eingeschaltet und im selben WLAN?');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fake.connects).toHaveLength(1);
  });

  it('leaves an open connection alone', async () => {
    const machine = await freshMachine();
    await machine.connect({ kind: 'simulator' });
    await machine.startup(CONTROLLER);
    expect(fake.connects).toEqual([{ kind: 'simulator' }]);
  });
});

describe('sd card check', () => {
  it('waits until a job still running on the controller has ended', async () => {
    const machine = await freshMachine();
    await machine.connect(CONTROLLER);
    expect(fake.sdChecks).toBe(0); // nothing known about the machine yet
    report(machine, 'run', { percent: 42, file: 'kerf-job.nc' });
    await vi.advanceTimersByTimeAsync(0);
    expect(fake.sdChecks).toBe(0);
    expect(machine.sd).toBe('unknown');
    report(machine, 'idle');
    await vi.advanceTimersByTimeAsync(0);
    expect(fake.sdChecks).toBe(1);
    expect(machine.sd).toBe('ready');
    report(machine, 'idle');
    await vi.advanceTimersByTimeAsync(0);
    expect(fake.sdChecks).toBe(1); // once per connection
    expect(fake.sent).toEqual([]);
  });
});

describe('switching target', () => {
  it('is refused while a job runs and done otherwise', async () => {
    const machine = await freshMachine();
    await machine.connect({ kind: 'simulator' });
    report(machine, 'idle');
    await machine.switchTo(CONTROLLER, true);
    expect(machine.targetKind).toBe('simulator');
    await machine.switchTo(CONTROLLER, false);
    expect(machine.targetKind).toBe('controller');
    expect(machine.savedUrl).toBe(CONTROLLER.url);
  });

  it('leaves nothing open when the new target does not answer', async () => {
    const machine = await freshMachine();
    await machine.connect({ kind: 'simulator' });
    report(machine, 'idle');
    fake.answer = 'fail';
    await machine.switchTo(CONTROLLER, false);
    expect(machine.link).toBe('disconnected');
    expect(machine.targetKind).toBeNull();
    expect(machine.failure?.target).toEqual(CONTROLLER);
    expect(machine.lastTarget).toEqual({ kind: 'simulator' });
  });

  it('keeps the remembered target after disconnecting on purpose', async () => {
    const machine = await freshMachine();
    await machine.connect({ kind: 'simulator' });
    await machine.disconnect();
    expect(machine.target).toBeNull();
    expect(machine.lastTarget).toEqual({ kind: 'simulator' });
  });
});

describe('dropped link', () => {
  it('keeps the target and retries without sending anything', async () => {
    const machine = await freshMachine();
    await machine.connect(CONTROLLER);
    report(machine, 'idle');
    fake.answer = 'fail';
    fake.handler?.({ session: machine.session, event: { type: 'disconnected', value: 'keine Antwort seit 2 s' } });
    expect(machine.reconnect).toEqual({ attempt: 1, inSeconds: 1 });
    await vi.advanceTimersByTimeAsync(4000);
    expect(machine.reconnect?.attempt).toBe(3);
    expect(machine.targetKind).toBe('controller');
    expect(fake.connects.length).toBeGreaterThan(1);
    expect(fake.sent).toEqual([]);
    await machine.disconnect();
    expect(machine.reconnect).toBeNull();
  });
});

describe('homing', () => {
  it('counts a homing reported from start to end, and loses it with an alarm', async () => {
    const machine = await freshMachine();
    await machine.connect(CONTROLLER);
    report(machine, 'idle');
    expect(machine.homed).toBe(false);
    report(machine, 'home');
    expect(machine.homed).toBe(false);
    report(machine, 'idle');
    expect(machine.homed).toBe(true);
    report(machine, 'alarm');
    expect(machine.homed).toBe(false);
  });

  it('keeps it over a dropped link, not over a new connection', async () => {
    const machine = await freshMachine();
    await machine.connect(CONTROLLER);
    report(machine, 'home');
    report(machine, 'idle');
    fake.handler?.({ session: machine.session, event: { type: 'disconnected', value: 'keine Antwort seit 2 s' } });
    await vi.advanceTimersByTimeAsync(1500);
    expect(machine.link).toBe('connected');
    expect(machine.homed).toBe(true);
    await machine.disconnect();
    expect(machine.homed).toBe(false);
  });
});

describe('work zero time', () => {
  it('records when X and Y were set, and forgets it on another target', async () => {
    const machine = await freshMachine();
    await machine.connect({ kind: 'simulator' });
    vi.setSystemTime(new Date(2026, 11, 17, 10, 42));
    await machine.setOffset('G10 L20 P1 X0 Y0');
    const t = Date.now();
    expect(machine.zero).toEqual({ x: t, y: t });
    vi.setSystemTime(new Date(2026, 11, 17, 10, 50));
    await machine.setOffset('G10 L20 P1 Z0');
    expect(machine.zero).toEqual({ x: t, y: t });
    await machine.disconnect();
    await machine.connect({ kind: 'simulator' });
    expect(machine.zero).toEqual({ x: t, y: t });
    await machine.switchTo(CONTROLLER, false);
    expect(machine.zero).toEqual({ x: null, y: null });
  });
});
