import { afterEach, describe, expect, it } from 'vitest';
import { locale } from './i18n/i18n.svelte';
import { nextButton } from './next-state';
import { cornerLock, interruption, machinePhase, stopReason, zeroLock, type InterruptFacts, type PhaseFacts } from './phase';

afterEach(() => {
  locale.lang = 'de';
});

const setup: PhaseFacts = { jobRuns: false, held: false, stopped: false, outcome: null, refused: false, left: false };

describe('machine phase', () => {
  it('is set-up before the first run and while a start was refused', () => {
    expect(machinePhase(setup)).toBe('setup');
    expect(machinePhase({ ...setup, outcome: { kind: 'aborted' }, refused: true })).toBe('setup');
  });

  it('runs, and pauses while the controller holds', () => {
    expect(machinePhase({ ...setup, jobRuns: true })).toBe('running');
    expect(machinePhase({ ...setup, jobRuns: true, held: true })).toBe('paused');
    // A new run of an interrupted job is a run, not the old interruption.
    expect(machinePhase({ ...setup, jobRuns: true, stopped: true })).toBe('running');
  });

  it('is interrupted while a stop point is kept, also after a refused start of the rest', () => {
    expect(machinePhase({ ...setup, stopped: true })).toBe('interrupted');
    expect(machinePhase({ ...setup, stopped: true, outcome: { kind: 'aborted' }, refused: true })).toBe('interrupted');
  });

  it('is finished once every contour is cut, also after a stop past the last one', () => {
    expect(machinePhase({ ...setup, outcome: { kind: 'done' } })).toBe('finished');
    expect(machinePhase({ ...setup, outcome: { kind: 'stopped' } })).toBe('finished');
  });

  it('goes back to set-up once a way on is picked, and runs again from there', () => {
    expect(machinePhase({ ...setup, outcome: { kind: 'done' }, left: true })).toBe('setup');
    expect(machinePhase({ ...setup, outcome: { kind: 'done' }, left: true, jobRuns: true })).toBe('running');
    // A way on never ends an interruption: only "Job beenden" does.
    expect(machinePhase({ ...setup, stopped: true, left: true })).toBe('interrupted');
  });
});

describe('the corner lock', () => {
  it('locks corner and angle (not Z) under "Weitere Teile" while the sheet has locked areas', () => {
    expect(cornerLock({ phase: 'setup', resumedAt: 0, usedMore: true })).toBe(
      'Ecke und Winkel gesperrt: die gesperrten Flächen gelten nur mit ihnen. „Neues Blech …“ in Schneiden gibt sie frei.',
    );
    expect(cornerLock({ phase: 'setup', resumedAt: 0, usedMore: false })).toBeNull();
    // An interruption says its own reason first; it locks every axis.
    expect(cornerLock({ phase: 'interrupted', resumedAt: 0, usedMore: true })).toBe('Ecke gesperrt, bis der Job beendet ist');
    expect(cornerLock({ phase: 'setup', resumedAt: 7, usedMore: false })).toBe(zeroLock({ phase: 'setup', resumedAt: 7 }));
  });

  it('holds while interrupted or while a rest job is loaded, naming the way out', () => {
    expect(zeroLock({ phase: 'interrupted', resumedAt: 0 })).toBe('Ecke gesperrt, bis der Job beendet ist');
    expect(zeroLock({ phase: 'interrupted', resumedAt: 7 })).toBe('Ecke gesperrt, bis der Job beendet ist');
    // A rest job picked in the preview without a stop: "Ganzen Job laden" frees the corner.
    expect(zeroLock({ phase: 'setup', resumedAt: 7 })).toBe('Ecke gesperrt, solange der Restjob geladen ist. „Ganzen Job laden“ gibt sie frei.');
    for (const p of ['setup', 'running', 'paused', 'finished'] as const) expect(zeroLock({ phase: p, resumedAt: 0 })).toBeNull();
    // A rest job that cut everything leaves nothing to keep the corner for.
    expect(zeroLock({ phase: 'finished', resumedAt: 7 })).toBeNull();
    locale.lang = 'en';
    expect(zeroLock({ phase: 'interrupted', resumedAt: 0 })).toBe('Corner locked until the job is ended');
  });
});

describe('interruption', () => {
  const base: InterruptFacts = {
    stop: { contour: 7, cause: 'stop', homed: false, wco: [5, 25, -15], at: 1000, target: { kind: 'controller', url: 'ws://192.168.0.190/' } },
    reason: null,
    resumedAt: 0,
    total: 27,
    alarm: false,
    homed: false,
    homedAt: null,
    wco: [5, 25, -15],
    probes: false,
    target: { kind: 'controller', url: 'ws://192.168.0.190:80/' },
    connected: true,
    idle: true,
  };

  it('goes on from the contour the stop hit, amber, with nothing in the way', () => {
    expect(interruption(base)).toEqual({
      contour: 7,
      from: 7,
      total: 27,
      index: 6,
      alarm: false,
      stopped: true,
      reason: null,
      at: 1000,
      home: false,
      homedAfter: null,
      elsewhere: null,
      lock: null,
    });
  });

  it('after an alarm is red and wants the homing; an unlock alone does not do', () => {
    const alarm = { ...base, stop: { ...base.stop, cause: 'alarm' as const } };
    expect(interruption({ ...alarm, alarm: true, idle: false })).toMatchObject({ alarm: true, stopped: false, home: true, lock: 'home' });
    // Unlocked: idle, no alarm any more, still not homed.
    expect(interruption(alarm)).toMatchObject({ alarm: true, home: true, lock: 'home' });
    expect(interruption({ ...alarm, homed: true, homedAt: 2000 })).toMatchObject({ alarm: true, home: false, homedAfter: 2000, lock: null });
    // A homing from before the stop is no homing after it.
    expect(interruption({ ...alarm, homed: true, homedAt: 500 }).homedAfter).toBeNull();
  });

  it('wants the homing when the run started homed and the position is lost since, without an alarm', () => {
    const homed = { ...base, stop: { ...base.stop, homed: true } };
    expect(interruption(homed)).toMatchObject({ alarm: false, home: true, lock: 'home' });
    expect(interruption({ ...homed, homed: true, homedAt: 500 })).toMatchObject({ home: false, lock: null });
  });

  it('is locked without a link, with another work zero, and while the machine is not at rest', () => {
    expect(interruption({ ...base, connected: false, idle: false }).lock).toBe('offline');
    expect(interruption({ ...base, wco: [5.5, 25, -15] }).lock).toBe('zeroMoved');
    expect(interruption({ ...base, wco: [5.005, 25, -15] }).lock).toBeNull();
    expect(interruption({ ...base, wco: [5, 25, -14] }).lock).toBe('zeroMoved');
    // A job that probes every contour sets Z itself at each pierce: only X/Y count then.
    expect(interruption({ ...base, probes: true, wco: [5, 25, -14] }).lock).toBeNull();
    expect(interruption({ ...base, probes: true, wco: [5.5, 25, -15] }).lock).toBe('zeroMoved');
    expect(interruption({ ...base, idle: false }).lock).toBe('notReady');
  });

  it('goes on only on the machine it stopped on', () => {
    expect(interruption(base)).toMatchObject({ elsewhere: null, lock: null });
    const sim = { kind: 'simulator' } as const;
    expect(interruption({ ...base, target: sim })).toMatchObject({ elsewhere: base.stop.target, lock: 'elsewhere' });
    expect(interruption({ ...base, target: { kind: 'controller', url: 'ws://192.168.0.191/' } }).lock).toBe('elsewhere');
    expect(interruption({ ...base, stop: { ...base.stop, target: sim }, target: sim }).elsewhere).toBeNull();
    // A record from before the machine was stored, or no machine chosen yet: nothing to compare.
    expect(interruption({ ...base, stop: { ...base.stop, target: null } }).elsewhere).toBeNull();
    expect(interruption({ ...base, target: null }).elsewhere).toBeNull();
  });

  it('with a rest job loaded starts it as it is, from the contour picked for it', () => {
    expect(interruption({ ...base, resumedAt: 7 })).toMatchObject({ contour: 7, from: 7, index: null });
    expect(interruption({ ...base, resumedAt: 5 })).toMatchObject({ contour: 7, from: 5, index: null });
    // Stopped in the first contour: the whole job is the rest.
    expect(interruption({ ...base, stop: { ...base.stop, contour: 1 } }).index).toBeNull();
  });
});

describe('why the run ended', () => {
  it('names the limit switch and that the plasma is off after an alarm, nothing after Stopp', () => {
    expect(stopReason({ cause: 'stop', note: { kind: 'cancelled' }, limits: '' })).toBeNull();
    expect(stopReason({ cause: 'alarm', note: { kind: 'alarm', code: 1 }, limits: 'X' })).toBe('Endschalter X ausgelöst · Plasma ist aus');
    expect(stopReason({ cause: 'alarm', note: { kind: 'alarm', code: 1 }, limits: '' })).toBe('Endschalter ausgelöst · Plasma ist aus');
    expect(stopReason({ cause: 'other', note: { kind: 'disconnected' }, limits: '' })).toBe('Verbindung getrennt');
    expect(stopReason({ cause: 'other', note: null, limits: '' })).toBe('Kerf wurde neu gestartet, während der Job lief');
    locale.lang = 'en';
    expect(stopReason({ cause: 'alarm', note: { kind: 'alarm', code: 1 }, limits: 'X' })).toBe('Limit switch X triggered · Plasma is off');
  });
});

describe('next button', () => {
  it('is locked with its reason, open with what is missing, else ready', () => {
    expect(nextButton({ lock: 'erst Referenzfahrt', open: 2 })).toEqual({ state: 'locked', why: 'erst Referenzfahrt' });
    expect(nextButton({ lock: null, open: 2 })).toEqual({ state: 'open', why: 'noch 2 Schritte ›' });
    expect(nextButton({ lock: null, open: 1 })).toEqual({ state: 'open', why: 'noch 1 Schritt ›' });
    expect(nextButton({ lock: null, open: 0 })).toEqual({ state: 'ready', why: null });
    locale.lang = 'en';
    expect(nextButton({ lock: null, open: 2 }).why).toBe('2 steps left ›');
  });
});
