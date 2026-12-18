import { afterEach, describe, expect, it } from 'vitest';
import { locale } from './i18n/i18n.svelte';
import { NO_ZERO, preflight, type PreflightFacts } from './job/preflight';
import { NO_JOB, nextStep, setupSteps, type JobFacts, type SetupFacts } from './setup';

/** Local wall-clock times on one day. */
const at = (h: number, m: number) => new Date(2026, 11, 17, h, m).getTime();

const facts = (over: Partial<SetupFacts> = {}): SetupFacts => ({
  connected: true,
  busy: false,
  jog: null,
  alarm: false,
  limits: '',
  homed: false,
  wcoKnown: false,
  xyOk: false,
  zOk: false,
  used: false,
  zero: NO_ZERO,
  unhomed: false,
  zeroLock: null,
  aligning: false,
  probing: false,
  noRoomProbe: false,
  noRoomTest: false,
  ...over,
});

const list = (over: Partial<PreflightFacts> = {}) =>
  preflight({
    homed: false,
    wcoKnown: true,
    zTop: false,
    zero: NO_ZERO,
    loadedAt: at(10, 30),
    previewSeen: false,
    framedAt: null,
    doneAt: null,
    cutAt: null,
    thc: null,
    ...over,
  });

/** A loaded job named a.nc with its list. */
const loaded = (over: Partial<JobFacts> = {}, items: Partial<PreflightFacts> = {}): JobFacts => ({
  name: 'a.nc',
  items: list(items),
  errors: 0,
  hints: 0,
  frame: null,
  ...over,
});

const byId = (f: SetupFacts, j: JobFacts = NO_JOB) => Object.fromEntries(setupSteps(f, j).steps.map((s) => [s.id, s]));
const primaries = (f: SetupFacts, j: JobFacts = NO_JOB) => setupSteps(f, j).steps.filter((s) => s.primary).map((s) => s.id);
const zero = { x: at(10, 42), y: at(10, 42), z: at(10, 43) };
/** Everything set at the machine. */
const set = facts({ homed: true, xyOk: true, zOk: true, zero });

afterEach(() => {
  locale.lang = 'de';
});

describe('setupSteps: the order', () => {
  it('lists homing, job, X/Y, Z, preview, outline (THC only with a THC line)', () => {
    expect(setupSteps(facts()).steps.map((s) => s.id)).toEqual(['home', 'job', 'zero', 'zeroZ', 'preview', 'frame']);
    const thc = loaded({}, { thc: { job: 120, set: 110 } });
    expect(setupSteps(facts(), thc).steps.map((s) => s.id)).toEqual(['home', 'job', 'zero', 'zeroZ', 'preview', 'frame', 'thc']);
  });

  it('goes one step after the other: the first open step is the one primary', () => {
    expect(primaries(facts())).toEqual(['home']);
    expect(byId(facts()).home).toMatchObject({ done: false, next: true, reason: null, state: 'jetzt dran' });
    expect(byId(facts()).zero).toMatchObject({ done: false, next: false, state: 'offen' });
    // Homed, no job: loading the job is next, the zero waits its turn.
    expect(primaries(facts({ homed: true }))).toEqual(['job']);
    expect(byId(facts({ homed: true })).zero!.primary).toBe(false);
    expect(primaries(facts({ homed: true }), loaded())).toEqual(['zero']);
    expect(primaries(facts({ homed: true, xyOk: true }), loaded())).toEqual(['zeroZ']);
    expect(primaries(set, loaded({}, { homed: true, zero }))).toEqual(['preview']);
    // The outline is optional: after the preview the accent goes straight to Start.
    expect(primaries(set, loaded({}, { homed: true, zero, previewSeen: true }))).toEqual([]);
  });

  it('is ready once every step is done, and names the open ones otherwise', () => {
    const done = loaded({}, { homed: true, zero, previewSeen: true, framedAt: at(10, 50) });
    const all = setupSteps(set, done);
    expect(all.ready).toBe(true);
    expect(all.open).toEqual([]);
    expect(nextStep(all)).toBeNull();
    expect(all.steps.some((s) => s.primary)).toBe(false);
    // Not traced: still ready, the outline is optional.
    const untraced = setupSteps(set, loaded({}, { homed: true, zero, previewSeen: true }));
    expect(untraced.ready).toBe(true);
    expect(untraced.open).toEqual([]);
    expect(untraced.steps.find((s) => s.id === 'frame')).toMatchObject({ done: false, next: false, primary: false, optional: true, state: 'optional' });
    const open = setupSteps(set, loaded({}, { homed: true, zero }));
    expect(open.ready).toBe(false);
    expect(open.open).toEqual(['Vorschau prüfen']);
  });

  it('zeroing before loading counts (home, zero, then the job)', () => {
    const s = setupSteps(set);
    expect(nextStep(s)!.id).toBe('job');
    expect(s.steps.find((x) => x.id === 'zero')).toMatchObject({ done: true, state: 'gesetzt 10:42' });
  });
});

describe('setupSteps: the job and its points', () => {
  it('shows the job name once loaded; preview, outline wait for a job', () => {
    expect(byId(set, loaded()).job).toMatchObject({ done: true, state: 'a.nc' });
    expect(byId(set).preview).toMatchObject({ done: false, reason: 'Erst Job laden', state: 'Erst Job laden' });
    expect(byId(set).frame!.reason).toBe('Erst Job laden');
    expect(byId(facts({ busy: true })).job!.reason).toBe('Ein Job läuft');
  });

  it('keeps the preview open and red while the check finds errors', () => {
    const p = byId(set, loaded({ errors: 1 }, { homed: true, zero, previewSeen: true })).preview!;
    expect(p).toMatchObject({ done: false, bad: true, primary: true, state: '1 Fehler' });
  });

  it('marks hints in amber, also once the preview was seen', () => {
    expect(byId(set, loaded({ hints: 2 }, { homed: true, zero })).preview).toMatchObject({ warn: true, state: '2 Hinweise' });
    expect(byId(set, loaded({ hints: 1 }, { homed: true, zero, previewSeen: true })).preview).toMatchObject({
      done: true,
      state: 'angesehen · 1 Hinweis',
    });
  });

  it('offers the outline run as optional, says why it is locked, and when it was traced', () => {
    const j = loaded({ frame: 'Maschine nicht bereit' }, { homed: true, zero, previewSeen: true });
    expect(byId(set, j).frame).toMatchObject({ next: false, primary: false, reason: 'Maschine nicht bereit', state: 'Maschine nicht bereit' });
    // Traced before the zero: no longer done, but still only offered.
    expect(byId(set, loaded({}, { homed: true, zero, previewSeen: true, framedAt: at(10, 40) })).frame).toMatchObject({
      done: false,
      primary: false,
      state: 'optional',
    });
    expect(byId(set, loaded({}, { homed: true, zero, previewSeen: true, framedAt: at(10, 50) })).frame).toMatchObject({ done: true, state: 'um 10:50' });
  });

  it('has a THC step when the set point differs, in amber', () => {
    const j = loaded({}, { homed: true, zero, previewSeen: true, framedAt: at(10, 50), thc: { job: 120, set: 110 } });
    expect(byId(set, j).thc).toMatchObject({ done: false, warn: true, primary: true, state: 'Job 120 V, THC 110 V' });
    expect(setupSteps(set, j).ready).toBe(false);
  });
});

describe('setupSteps: homing and zero', () => {
  it('points to the homing while an alarm locks the machine, beside "Nur entsperren"', () => {
    const s = byId(facts({ alarm: true, jog: 'Erst entsperren oder Referenzfahrt' }));
    expect(s.home).toMatchObject({ reason: null, primary: true, note: null });
    expect(s.zero!.reason).toBe('Erst Referenzfahrt');
    expect(s.zeroZ!.reason).toBe('Erst Referenzfahrt');
  });

  it('with triggered limit switches: no accent on Home, the wiring first, in amber', () => {
    const f = facts({ alarm: true, limits: 'X, Y', jog: 'Erst entsperren oder Referenzfahrt' });
    expect(byId(f).home).toMatchObject({
      primary: false,
      next: true,
      warn: true,
      state: 'prüfen',
      note: 'Endschalter X, Y ausgelöst – Verkabelung prüfen',
    });
    expect(primaries(f)).toEqual([]);
    // A switch seen during homing (not locked) is no fault.
    expect(byId(facts({ limits: 'X' })).home!.note).toBeNull();
  });

  it('says when a zero was set, and "erledigt" for the homing', () => {
    const s = byId(facts({ homed: true, xyOk: true, zOk: true, zero: { x: at(10, 42), y: at(10, 41), z: at(10, 44) } }));
    expect(s.home!.state).toBe('erledigt');
    expect(s.zero!.state).toBe('gesetzt 10:42');
    expect(s.zeroZ!.state).toBe('gesetzt 10:44');
    // Z counted by a run of this job (no stamp of its own): done without a time.
    expect(byId(facts({ zOk: true })).zeroZ!.state).toBe('erledigt');
  });

  it('marks a zero from before, or one a cut used, in amber, to be set again', () => {
    expect(byId(facts({ homed: true, wcoKnown: true }), loaded()).zero).toMatchObject({
      done: false,
      warn: true,
      primary: true,
      state: 'von früher – neu setzen',
      brief: 'von früher – neu setzen',
    });
    const used = facts({ homed: true, wcoKnown: true, used: true, zero: { x: at(9, 0), y: at(9, 0), z: null } });
    expect(byId(used, loaded()).zero).toMatchObject({ warn: true, state: 'schon geschnitten – neu setzen' });
    // Also amber while it is not the next step yet; folded, it says only "alt".
    expect(byId(facts({ wcoKnown: true })).zero).toMatchObject({ warn: true, state: 'von früher – neu setzen', brief: 'alt' });
    // Locked, the step says why, not in amber.
    expect(byId(facts({ wcoKnown: true, jog: 'Ein Job läuft' })).zero).toMatchObject({ warn: false, state: 'Ein Job läuft' });
  });

  it('a zero set before the homing is not set: it says so, in amber', () => {
    // Unlock, zero, home, load: the zero from before the homing does not count.
    const f = facts({ homed: true, wcoKnown: true, unhomed: true, zOk: true });
    const s = setupSteps(f, loaded({}, { homed: true, previewSeen: true, framedAt: at(10, 50) }));
    expect(s.steps.find((st) => st.id === 'zero')).toMatchObject({ done: false, next: true, warn: true, state: 'vor der Referenzfahrt gesetzt – neu setzen' });
    expect(s.ready).toBe(false);
  });

  it('keeps X/Y open while the sheet edge is aligned, also once point 1 stamped the zero', () => {
    // Point 1 is taken: X/Y is stamped (xyOk), point 2 is still to come.
    const mid = setupSteps(facts({ homed: true, xyOk: true, zero, aligning: true }), loaded());
    expect(mid.steps.find((st) => st.id === 'zero')).toMatchObject({ done: false, next: true });
    expect(nextStep(mid)!.id).toBe('zero');
    // Point 2 taken: the flow ends, X/Y is done and Z is next.
    const after = setupSteps(facts({ homed: true, xyOk: true, zero }), loaded());
    expect(after.steps.find((st) => st.id === 'zero')!.done).toBe(true);
    expect(nextStep(after)!.id).toBe('zeroZ');
  });

  it('locks every step without a connection, and then has no primary', () => {
    const s = byId(facts({ connected: false, jog: 'Nicht verbunden' }));
    expect(s.home).toMatchObject({ reason: 'Nicht verbunden', state: 'Nicht verbunden', primary: false });
    expect(s.zero!.reason).toBe('Nicht verbunden');
    expect(s.zeroZ!.reason).toBe('Nicht verbunden');
    expect(primaries(facts({ connected: false, jog: 'Nicht verbunden' }))).toEqual([]);
  });

  it('locks Z antasten until homed, and while the sheet edge is aligned', () => {
    expect(byId(facts({ xyOk: true })).zeroZ!.reason).toBe('Erst Referenzfahrt');
    expect(byId(facts({ homed: true, aligning: true })).zeroZ!.reason).toBe('Ausrichten läuft');
    expect(byId(facts({ homed: true, noRoomProbe: true })).zeroZ!.reason).toBe('Z steht ganz unten');
    // Homing itself is never locked by the alarm: it is the way out.
    expect(byId(facts({ alarm: true, jog: 'Erst entsperren oder Referenzfahrt' })).home!.reason).toBeNull();
  });

  it('keeps zeroing locked while the phase locks the corner, homing free', () => {
    const s = byId(facts({ homed: true, zeroLock: 'Ecke gesperrt, bis der Job beendet ist' }), loaded());
    expect(s.zero!.reason).toBe('Ecke gesperrt, bis der Job beendet ist');
    expect(s.zeroZ!.reason).toBe('Ecke gesperrt, bis der Job beendet ist');
    // The next step is locked: no primary anywhere.
    expect(primaries(facts({ homed: true, zeroLock: 'Ecke gesperrt, bis der Job beendet ist' }), loaded())).toEqual([]);
  });

  it('says that Z is being probed, and holds the button meanwhile', () => {
    const z = byId(facts({ homed: true, xyOk: true, probing: true }), loaded()).zeroZ!;
    expect(z).toMatchObject({ busy: true, reason: null, primary: false, state: 'wird angetastet …' });
  });

  it('offers "Nur entsperren" only while locked, and the float switch test with its own locks', () => {
    expect(setupSteps(facts()).unlock).toBe('hidden');
    expect(setupSteps(facts({ alarm: true })).unlock).toBe('on');
    expect(setupSteps(facts({ alarm: true, busy: true })).unlock).toBe('off');
    expect(setupSteps(facts()).test).toBeNull();
    expect(setupSteps(facts({ noRoomTest: true })).test).toBe('Z steht ganz unten');
    expect(setupSteps(facts({ jog: 'Ein Job läuft' })).test).toBe('Ein Job läuft');
  });
});

describe('setupSteps in English', () => {
  it('speaks English', () => {
    locale.lang = 'en';
    const s = byId(facts({ homed: true, wcoKnown: true }), loaded({ errors: 2 }));
    expect(s.home!.state).toBe('done');
    expect(s.job!.state).toBe('a.nc');
    expect(s.zero!.state).toBe('from before – set again');
    expect(s.zeroZ!.state).toBe('open');
    expect(s.preview!.state).toBe('2 errors');
    expect(byId(facts()).preview!.reason).toBe('Load a job first');
    expect(byId(facts({ alarm: true, limits: 'X', jog: 'x' })).home!.note).toBe('Limit switch X triggered – check wiring');
    expect(setupSteps(set, loaded({}, { homed: true, zero })).open).toEqual(['Check preview']);
    expect(byId(set, loaded({}, { homed: true, zero, previewSeen: true })).frame!.state).toBe('optional');
  });
});
