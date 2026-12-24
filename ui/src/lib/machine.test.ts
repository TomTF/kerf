// The machine store against a fake backend: the start sequence and what goes to the controller
// right after connecting.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Connected, MachineBackend, MachineStatus, SessionEvent, Target } from './backend/types';

const fake = vi.hoisted(() => {
  const state = {
    handler: null as ((ev: SessionEvent) => void) | null,
    /** What the next connect does; 'hold' waits for `release`. */
    answer: 'ok' as 'ok' | 'fail' | 'hold',
    /** Sending a line fails. */
    sendFails: false,
    /** Settles the held connects, oldest first. */
    held: [] as ((ok: boolean) => void)[],
    connects: [] as unknown[],
    /** Everything that would reach the controller apart from connecting. */
    sent: [] as string[],
    sdChecks: 0,
    /** Id of the last session the backend opened. */
    session: 0,
    /** A job the controller runs; a disconnect with `stop` resets it. */
    running: null as 'sd' | 'stream' | null,
    /** What the next connect reports as running on a taken-over session. */
    busy: null as 'sd' | 'stream' | null,
  };
  return state;
});

vi.mock('./backend', () => {
  const backend: MachineBackend = {
    async setLanguage() {},
    async connect(target: Target): Promise<Connected> {
      fake.connects.push(target);
      if (fake.answer === 'hold') {
        const ok = await new Promise<boolean>((resolve) => fake.held.push(resolve));
        if (!ok) throw new Error('keine Antwort innerhalb von 5 s');
      } else if (fake.answer === 'fail') {
        throw new Error('Keine Verbindung zu ws://192.168.0.190/: keine Antwort innerhalb von 5 s');
      }
      fake.session += 1;
      return {
        session: fake.session,
        url: target.kind === 'controller' ? target.url : 'ws://127.0.0.1:9000/',
        name: target.kind === 'controller' ? 'plasma' : null,
        busy: fake.busy,
      };
    },
    async disconnect(stop) {
      fake.sent.push(stop ? 'disconnect' : 'disconnect, job goes on');
      const reset = stop && fake.running !== null;
      if (reset) fake.running = null;
      return reset;
    },
    async send(line) {
      if (fake.sendFails) throw new Error('nicht verbunden');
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
const KEPT_FOR_JOB = 'Auf der Maschine läuft ein Job. Kerf bleibt verbunden, damit du ihn siehst und anhalten kannst.';

function report(
  machine: { session: number },
  kind: 'idle' | 'run' | 'home' | 'alarm' | 'hold' | 'door',
  sd: MachineStatus['sd'] = null,
  wco: MachineStatus['wco'] = null,
) {
  const value: MachineStatus = {
    state: kind === 'hold' || kind === 'door' ? { kind, code: 0 } : { kind },
    mpos: { x: 0, y: 0, z: 0 },
    wpos: { x: 0, y: 0, z: 0 },
    wco,
    feed: 0,
    spindle: 0,
    pins: { limitX: false, limitY: false, limitZ: false, probe: false, toolsetter: false, door: false, hold: false, reset: false, cycleStart: false },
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
  fake.held = [];
  fake.connects = [];
  fake.sent = [];
  fake.sendFails = false;
  fake.sdChecks = 0;
  fake.running = null;
  fake.busy = null;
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

describe('Stopp at rest (11.1)', () => {
  it('keeps the homing and the zero: a reset while idle is no alarm', async () => {
    const machine = await freshMachine();
    await machine.connect({ kind: 'simulator' });
    const wco = { x: 100, y: 50, z: -10 };
    homed(machine, wco);
    await machine.setOffset('G10 L20 P1 X0 Y0');
    const zero = machine.zero;
    await machine.realtime('reset');
    expect(fake.sent).toContain('realtime:reset');
    report(machine, 'idle', null, wco); // FluidNC answers a reset at rest with Idle, not ALARM:3
    expect(machine.homed).toBe(true);
    expect(machine.zero).toEqual(zero);
  });

  it('loses the homing only when the reset hits a movement (alarm)', async () => {
    const machine = await freshMachine();
    await machine.connect({ kind: 'simulator' });
    homed(machine, null);
    report(machine, 'run');
    await machine.realtime('reset');
    report(machine, 'alarm');
    expect(machine.homed).toBe(false);
  });
});

/** Homed, at rest with the work offset `wco`. */
function homed(machine: { session: number }, wco: MachineStatus['wco']) {
  report(machine, 'home', null, wco);
  report(machine, 'idle', null, wco);
}

describe('work zero time', () => {
  const OLD = { x: 100, y: 50, z: -10 };
  const NEW = { x: 210, y: 80, z: -10 };

  it('is stamped once the controller shows the new offset, with that offset', async () => {
    const machine = await freshMachine();
    await machine.connect({ kind: 'simulator' });
    homed(machine, OLD);
    vi.setSystemTime(new Date(2026, 11, 17, 10, 42));
    await machine.setOffset('G10 L20 P1 X0 Y0');
    expect(machine.zero).toEqual({ x: null, y: null, z: null, wco: null }); // not taken yet
    vi.setSystemTime(new Date(2026, 11, 17, 10, 43));
    report(machine, 'idle', null, NEW);
    const t = Date.now();
    expect(machine.zero).toEqual({ x: t, y: t, z: null, wco: { x: 210, y: 80, z: -10 } });
    expect(machine.zeroTimes).toEqual({ x: t, y: t, z: null });
    // Z alone leaves the X/Y stamp and stamps Z.
    vi.setSystemTime(new Date(2026, 11, 17, 10, 44));
    await machine.setOffset('G10 L20 P1 Z0');
    report(machine, 'idle', null, { ...NEW, z: -12 });
    expect(machine.zero).toEqual({ x: t, y: t, z: Date.now(), wco: { x: 210, y: 80, z: -12 } });
    expect(machine.zeroTimes).toEqual({ x: t, y: t, z: Date.now() });
  });

  it('stamps Z after a probe sequence once its offset shows, or after the short wait', async () => {
    const machine = await freshMachine();
    await machine.connect({ kind: 'simulator' });
    homed(machine, OLD);
    // The report during the probe already showed the new offset.
    report(machine, 'idle', null, { ...OLD, z: -78.5 });
    machine.offsetTaken(['z'], OLD, 1500);
    expect(machine.offsetPending).toBe(false);
    expect(machine.zero).toMatchObject({ x: null, y: null, z: Date.now(), wco: { z: -78.5 } });
    // The same offset again: stamped once the wait is over.
    vi.setSystemTime(Date.now() + 60_000);
    machine.offsetTaken(['z'], { ...OLD, z: -78.5 }, 1500);
    expect(machine.offsetPending).toBe(true);
    await vi.advanceTimersByTimeAsync(1500);
    expect(machine.offsetPending).toBe(false);
    expect(machine.zero.z).toBe(Date.now());
  });

  it('the same zero again is stamped after the wait', async () => {
    const machine = await freshMachine();
    await machine.connect({ kind: 'simulator' });
    homed(machine, OLD);
    await machine.setOffset('G10 L20 P1 X0 Y0');
    await vi.advanceTimersByTimeAsync(6000);
    expect(machine.offsetPending).toBe(false);
    expect(machine.zero.wco).toEqual({ x: 100, y: 50, z: -10 });
  });

  it('is not stamped when the line did not get out', async () => {
    const machine = await freshMachine();
    await machine.connect({ kind: 'simulator' });
    homed(machine, OLD);
    fake.sendFails = true;
    await machine.setOffset('G10 L20 P1 X0 Y0');
    fake.sendFails = false;
    expect(machine.offsetPending).toBe(false);
    report(machine, 'idle', null, NEW);
    expect(machine.zero).toEqual({ x: null, y: null, z: null, wco: null });
  });

  it('no longer counts once the offset changed elsewhere (console)', async () => {
    const machine = await freshMachine();
    await machine.connect({ kind: 'simulator' });
    homed(machine, OLD);
    await machine.setOffset('G10 L20 P1 X0 Y0');
    report(machine, 'idle', null, NEW);
    expect(machine.zeroTimes.x).not.toBeNull();
    report(machine, 'idle', null, { x: 300, y: 80, z: -10 }); // G92 or G10 typed in the console
    expect(machine.zeroTimes).toEqual({ x: null, y: null, z: null });
  });

  it('marks a zero set before the homing: it does not count, not even after the homing', async () => {
    const machine = await freshMachine();
    await machine.connect({ kind: 'simulator' });
    report(machine, 'idle', null, OLD);
    await machine.setOffset('G10 L20 P1 X0 Y0');
    report(machine, 'idle', null, NEW);
    expect(machine.zero).toMatchObject({ x: Date.now(), y: Date.now(), z: null, unhomed: ['x', 'y'] });
    expect(machine.zeroTimes).toEqual({ x: null, y: null, z: null });
    homed(machine, NEW);
    expect(machine.zeroTimes).toEqual({ x: null, y: null, z: null });
    // Set again after the homing: it counts.
    await machine.setOffset('G10 L20 P1 X0 Y0');
    report(machine, 'idle', null, OLD);
    expect(machine.zero.unhomed).toBeUndefined();
    expect(machine.zeroTimes).toEqual({ x: Date.now(), y: Date.now(), z: null });
  });

  it('is kept over a reconnect to the same target and forgotten on another', async () => {
    const machine = await freshMachine();
    await machine.connect({ kind: 'simulator' });
    homed(machine, OLD);
    await machine.setOffset('G10 L20 P1 X0 Y0');
    report(machine, 'idle', null, NEW);
    const stamp = machine.zero;
    await machine.disconnect();
    await machine.connect({ kind: 'simulator' });
    expect(machine.zero).toEqual(stamp);
    machine.cutAt = Date.now();
    await machine.disconnect();
    await machine.connect({ kind: 'simulator' });
    expect(machine.cutAt).not.toBeNull();
    // Another target: the zero and the last run say nothing about it.
    await machine.switchTo(CONTROLLER, false);
    expect(machine.zero).toEqual({ x: null, y: null, z: null, wco: null });
    expect(machine.cutAt).toBeNull();
  });
});

describe('undo of a zero', () => {
  const OLD = { x: 100, y: 50, z: -10 };
  const NEW = { x: 210, y: 80, z: -10 };

  it('sends the old offset, holds the checks until it shows, and puts the old stamp back', async () => {
    const machine = await freshMachine();
    await machine.connect({ kind: 'simulator' });
    homed(machine, OLD);
    vi.setSystemTime(new Date(2026, 11, 17, 10, 30));
    await machine.setOffset('G10 L20 P1 X0 Y0');
    report(machine, 'idle', null, { x: 101, y: 51, z: -10 });
    const first = { ...machine.zero };
    vi.setSystemTime(new Date(2026, 11, 17, 10, 42));
    await machine.setOffset('G10 L20 P1 X0');
    report(machine, 'idle', null, { ...NEW, y: 51 });
    expect(machine.zero.x).toBe(Date.now());

    fake.sent = [];
    await machine.restoreOffset('G10 L2 P1 X101', first);
    expect(fake.sent).toEqual(['G10 L2 P1 X101']);
    expect(machine.offsetPending).toBe(true);
    // Until the controller shows the old offset, the stamp does not count.
    expect(machine.zeroTimes).toEqual({ x: null, y: null, z: null });
    report(machine, 'idle', null, { x: 101, y: 51, z: -10 });
    expect(machine.offsetPending).toBe(false);
    expect(machine.zero).toEqual(first);
    expect(machine.zeroTimes).toEqual({ x: first.x, y: first.y, z: null });
  });

  it('keeps the new zero when the undo did not get out', async () => {
    const machine = await freshMachine();
    await machine.connect({ kind: 'simulator' });
    homed(machine, OLD);
    await machine.setOffset('G10 L20 P1 X0 Y0');
    report(machine, 'idle', null, NEW);
    const stamp = { ...machine.zero };
    fake.sendFails = true;
    await machine.restoreOffset('G10 L2 P1 X100 Y50', { x: null, y: null, z: null, wco: null });
    expect(machine.offsetPending).toBe(false);
    expect(machine.zero).toEqual(stamp);
  });
});

describe('controller restart', () => {
  it('loses the homing when the startup banner arrives', async () => {
    const machine = await freshMachine();
    await machine.connect(CONTROLLER);
    report(machine, 'home');
    report(machine, 'idle');
    expect(machine.homed).toBe(true);
    fake.handler?.({ session: machine.session, event: { type: 'message', value: { type: 'other', value: "Grbl 3.9 [FluidNC v4.0.3 (wifi) '$' for help]" } } });
    expect(machine.homed).toBe(false);
  });
});

/** Lets the awaited steps of a connect run. */
const settle = () => vi.advanceTimersByTimeAsync(0);
const answer = (machine: { session: number }, type: 'ok' | 'error') =>
  fake.handler?.({ session: machine.session, event: { type: 'message', value: type === 'ok' ? { type: 'ok' } : { type: 'error', value: 9 } } });

describe('cancelled and overtaken connects', () => {
  it('drops a connection that arrives after "Abbrechen"', async () => {
    const machine = await freshMachine();
    fake.answer = 'hold';
    const pending = machine.connect(CONTROLLER);
    await settle();
    expect(machine.link).toBe('connecting');
    await machine.disconnect();
    // Cancelling a connect never stops a file job there: nothing of it was seen.
    expect(fake.sent).toEqual(['disconnect, job goes on']);
    fake.held.shift()?.(true);
    await pending;
    expect(machine.link).toBe('disconnected');
    expect(machine.target).toBeNull();
    // The late connection is closed again, the same way.
    expect(fake.sent).toEqual(['disconnect, job goes on', 'disconnect, job goes on']);
  });

  it('keeps a late connection on which a job runs, instead of resetting it', async () => {
    const machine = await freshMachine();
    const seen: unknown[] = [];
    machine.onConnected((c) => seen.push(c.busy));
    fake.answer = 'hold';
    const pending = machine.connect(CONTROLLER);
    await settle();
    await machine.disconnect(); // "Abbrechen" on "Verbinde …"
    fake.busy = 'stream'; // the window was reloaded while the backend sent a job
    fake.held.shift()?.(true);
    await pending;
    expect(machine.link).toBe('connected');
    expect(seen).toEqual(['stream']); // the job store adopts it
    expect(fake.sent).toEqual(['disconnect, job goes on']); // no second close
    const { notice } = await import('./notice.svelte');
    expect(notice.current?.text).toBe(KEPT_FOR_JOB);
  });

  it('closes a late reconnect the way the operator chose: "Trotzdem trennen" sends no reset', async () => {
    const machine = await freshMachine();
    /** The link drops; the reconnect loop's attempt hangs until released. */
    async function lostAndRetrying() {
      await machine.connect(CONTROLLER);
      report(machine, 'run', { percent: 20, file: 'kerf-job.nc' });
      fake.answer = 'hold';
      fake.handler?.({ session: machine.session, event: { type: 'disconnected', value: 'keine Antwort seit 2 s' } });
      await vi.advanceTimersByTimeAsync(1000);
      expect(machine.reconnect).not.toBeNull();
      fake.answer = 'ok';
    }
    fake.running = 'sd';
    await lostAndRetrying();
    expect(await machine.disconnect(false)).toBe(false);
    fake.held.shift()?.(true);
    await settle();
    expect(machine.link).toBe('disconnected');
    expect(fake.sent).toEqual(['disconnect, job goes on', 'disconnect, job goes on']);
    expect(fake.running).toBe('sd');
    // "Nicht mehr versuchen" with no job known stops, the late connection too.
    fake.sent = [];
    fake.held = [];
    await lostAndRetrying();
    await machine.disconnect();
    fake.held.shift()?.(true);
    await settle();
    expect(fake.sent).toEqual(['disconnect', 'disconnect']);
  });

  it('lets a switch overtake an attempt of the reconnect loop', async () => {
    const machine = await freshMachine();
    await machine.connect(CONTROLLER);
    report(machine, 'idle');
    fake.answer = 'hold';
    fake.handler?.({ session: machine.session, event: { type: 'disconnected', value: 'keine Antwort seit 2 s' } });
    await vi.advanceTimersByTimeAsync(1000); // the first attempt starts and hangs
    expect(machine.link).toBe('connecting');
    expect(machine.reconnect?.inSeconds).toBe(0);
    fake.answer = 'ok';
    await machine.connect({ kind: 'simulator' });
    expect(machine.link).toBe('connected');
    expect(machine.targetKind).toBe('simulator');
    expect(machine.reconnect).toBeNull();
    // The old attempt answers late: ignored, and the new connection is not closed by it.
    fake.held.shift()?.(true);
    await settle();
    expect(machine.targetKind).toBe('simulator');
    expect(machine.link).toBe('connected');
    expect(fake.sent).toEqual([]);
  });

  it('a successful reconnect clears the loss and the failure', async () => {
    const machine = await freshMachine();
    await machine.connect(CONTROLLER);
    fake.answer = 'fail';
    fake.handler?.({ session: machine.session, event: { type: 'disconnected', value: 'keine Antwort seit 2 s' } });
    await vi.advanceTimersByTimeAsync(1000);
    expect(machine.failure).not.toBeNull();
    fake.answer = 'ok';
    await vi.advanceTimersByTimeAsync(2000);
    expect(machine.link).toBe('connected');
    expect(machine.reconnect).toBeNull();
    expect(machine.failure).toBeNull();
  });
});

describe('sd card check, more states', () => {
  it('waits in hold and with the door open, asks in an alarm, and once more per new session', async () => {
    const machine = await freshMachine();
    await machine.connect(CONTROLLER);
    report(machine, 'hold');
    report(machine, 'door');
    await settle();
    expect(fake.sdChecks).toBe(0);
    report(machine, 'alarm');
    await settle();
    expect(fake.sdChecks).toBe(1);
    // The link drops and comes back: a new session, a new check (the card may have changed).
    fake.handler?.({ session: machine.session, event: { type: 'disconnected', value: 'keine Antwort seit 2 s' } });
    await vi.advanceTimersByTimeAsync(1000);
    expect(machine.link).toBe('connected');
    report(machine, 'run', { percent: 10, file: 'kerf-job.nc' });
    await settle();
    expect(fake.sdChecks).toBe(1);
    report(machine, 'idle');
    await settle();
    expect(fake.sdChecks).toBe(2);
    expect(fake.sent).toEqual([]);
  });
});

describe('homing by its answer', () => {
  it('counts `$H` answered with ok and then Idle, though no poll saw Home', async () => {
    const machine = await freshMachine();
    await machine.connect(CONTROLLER);
    report(machine, 'idle');
    await machine.send('$H');
    report(machine, 'idle'); // still before the homing
    expect(machine.homed).toBe(false);
    answer(machine, 'ok');
    expect(machine.homed).toBe(false);
    report(machine, 'idle');
    expect(machine.homed).toBe(true);
  });

  it('does not count a homing answered with an error', async () => {
    const machine = await freshMachine();
    await machine.connect(CONTROLLER);
    await machine.send('$H');
    answer(machine, 'error');
    report(machine, 'idle');
    expect(machine.homed).toBe(false);
    // An ok of another line later does not count either.
    answer(machine, 'ok');
    report(machine, 'idle');
    expect(machine.homed).toBe(false);
  });
});

describe('stale watchdog', () => {
  it('marks the values old once reports stop, and fresh with the next one', async () => {
    const machine = await freshMachine();
    const { jogBlock } = await import('./jog');
    await machine.connect(CONTROLLER);
    report(machine, 'idle');
    const facts = () => ({ connected: machine.link === 'connected', stale: machine.stale, run: 'idle' as const, state: machine.status?.state.kind });
    expect(jogBlock(facts())).toBeNull();
    await vi.advanceTimersByTimeAsync(1000);
    expect(machine.stale).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(machine.stale).toBe(true);
    // The last report still says idle, but nothing may move on old values.
    expect(machine.status?.state.kind).toBe('idle');
    expect(jogBlock(facts())).toBe('Keine Daten von der Steuerung');
    report(machine, 'idle');
    expect(machine.stale).toBe(false);
    expect(jogBlock(facts())).toBeNull();
  });

  it('stops with the connection', async () => {
    const machine = await freshMachine();
    await machine.connect(CONTROLLER);
    report(machine, 'idle');
    await vi.advanceTimersByTimeAsync(2000);
    expect(machine.stale).toBe(true);
    await machine.disconnect();
    expect(machine.stale).toBe(false);
    await vi.advanceTimersByTimeAsync(5000);
    expect(machine.stale).toBe(false);
  });
});

describe('alarm text', () => {
  it('comes with ALARM:n and stays until the machine is idle again', async () => {
    const machine = await freshMachine();
    const { alarmText } = await import('./machine-format');
    await machine.connect(CONTROLLER);
    report(machine, 'idle');
    fake.handler?.({ session: machine.session, event: { type: 'message', value: { type: 'alarm', value: 2 } } });
    expect(machine.alarm).toBe(alarmText(2));
    report(machine, 'alarm');
    expect(machine.alarm).toBe(alarmText(2));
    report(machine, 'home');
    expect(machine.alarm).toBe(alarmText(2));
    report(machine, 'idle');
    expect(machine.alarm).toBeNull();
  });

  it('keeps the code: the text follows a language switch', async () => {
    const machine = await freshMachine();
    const { locale } = await import('./i18n/i18n.svelte');
    await machine.connect(CONTROLLER);
    report(machine, 'idle');
    fake.handler?.({ session: machine.session, event: { type: 'message', value: { type: 'alarm', value: 1 } } });
    expect(machine.alarmCode).toBe(1);
    expect(machine.alarm).toBe('Endschalter ausgelöst');
    try {
      locale.lang = 'en';
      expect(machine.alarm).toBe('Limit switch triggered');
    } finally {
      locale.lang = 'de';
    }
  });

  it('and the last status and SD card go with a new connect: they belong to the old one', async () => {
    const machine = await freshMachine();
    const { alarmText } = await import('./machine-format');
    await machine.connect(CONTROLLER);
    report(machine, 'alarm');
    fake.handler?.({ session: machine.session, event: { type: 'message', value: { type: 'alarm', value: 2 } } });
    await vi.advanceTimersByTimeAsync(0);
    expect(machine.alarm).toBe(alarmText(2));
    expect(machine.sd).toBe('ready');
    fake.answer = 'hold';
    const switching = machine.connect({ kind: 'simulator' });
    expect(machine.alarm).toBeNull();
    expect(machine.status).toBeNull();
    expect(machine.sd).toBe('unknown');
    await vi.advanceTimersByTimeAsync(0); // the attempt reaches the backend and waits there
    fake.held.shift()?.(true);
    await switching;
    expect(machine.link).toBe('connected');
  });
});

describe('disconnect on purpose', () => {
  it('stops a job unless asked to leave a file job running, and says whether a reset went out', async () => {
    const machine = await freshMachine();
    fake.running = 'sd';
    await machine.connect(CONTROLLER);
    report(machine, 'run', { percent: 30, file: 'kerf-job.nc' });
    expect(await machine.disconnect()).toBe(true);
    expect(fake.running).toBeNull();
    fake.running = 'sd';
    await machine.connect(CONTROLLER);
    report(machine, 'run', { percent: 35, file: 'kerf-job.nc' });
    expect(await machine.disconnect(false)).toBe(false);
    expect(fake.running).toBe('sd');
    expect(fake.sent).toEqual(['disconnect', 'disconnect, job goes on']);
  });

  it('reports no reset for a machine at rest', async () => {
    const machine = await freshMachine();
    await machine.connect(CONTROLLER);
    report(machine, 'idle');
    expect(await machine.disconnect()).toBe(false);
  });

  it('tells its listeners what runs on a taken-over session', async () => {
    const machine = await freshMachine();
    const seen: unknown[] = [];
    machine.onConnected((c) => seen.push(c));
    fake.busy = 'sd';
    await machine.connect(CONTROLLER);
    const first = machine.session;
    fake.busy = null;
    await machine.connect({ kind: 'simulator' });
    expect(seen).toEqual([
      { session: first, busy: 'sd', target: CONTROLLER },
      { session: machine.session, busy: null, target: { kind: 'simulator' } },
    ]);
  });
});

describe('events', () => {
  it('of an earlier connection change nothing', async () => {
    const machine = await freshMachine();
    await machine.connect(CONTROLLER);
    const old = machine.session;
    await machine.connect(CONTROLLER);
    report(machine, 'idle');
    fake.handler?.({ session: old, event: { type: 'message', value: { type: 'alarm', value: 1 } } });
    fake.handler?.({ session: old, event: { type: 'disconnected', value: 'alt' } });
    expect(machine.alarm).toBeNull();
    expect(machine.link).toBe('connected');
    expect(machine.status?.state.kind).toBe('idle');
  });

  it('that arrive while connecting count once the connection is there, if they are its own', async () => {
    const machine = await freshMachine();
    fake.answer = 'hold';
    const connecting = machine.connect(CONTROLLER);
    await vi.advanceTimersByTimeAsync(0);
    expect(machine.link).toBe('connecting');
    const status = (kind: 'alarm' | 'idle'): MachineStatus => ({
      state: { kind },
      mpos: null,
      wpos: null,
      wco: null,
      feed: 0,
      spindle: 0,
      pins: { limitX: false, limitY: false, limitZ: false, probe: false, toolsetter: false, door: false, hold: false, reset: false, cycleStart: false },
      overrides: { feed: 120, rapid: 100, spindle: 100 },
      sd: null,
    });
    const coming = fake.session + 1;
    fake.handler?.({ session: coming - 1, event: { type: 'message', value: { type: 'status', value: status('idle') } } });
    fake.handler?.({ session: coming, event: { type: 'message', value: { type: 'status', value: status('alarm') } } });
    expect(machine.status).toBeNull();
    fake.held.shift()!(true);
    await connecting;
    expect(machine.session).toBe(coming);
    // Only the report of this connection counts.
    expect(machine.status?.state.kind).toBe('alarm');
    expect(machine.feedOverride).toBe(120);
  });
});
