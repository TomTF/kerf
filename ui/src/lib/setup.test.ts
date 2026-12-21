import { afterEach, describe, expect, it } from 'vitest';
import { locale } from './i18n/i18n.svelte';
import { NO_ZERO, preflight, type PreflightFacts } from './job/preflight';
import { NO_JOB, nextStep, setupSteps, startButton, type FormFacts, type HoleFacts, type JobFacts, type SetupFacts, type ThcFacts } from './setup';

/** Local wall-clock times on one day. */
const at = (h: number, m: number) => new Date(2026, 11, 17, h, m).getTime();

const facts = (over: Partial<SetupFacts> = {}): SetupFacts => ({
  connected: true,
  busy: false,
  jog: null,
  alarm: false,
  limits: '',
  homed: false,
  homedAt: null,
  wcoKnown: false,
  xyOk: false,
  zOk: false,
  used: false,
  zero: NO_ZERO,
  unhomed: false,
  zeroLock: null,
  aligning: false,
  tilt: null,
  rotation: 0,
  probing: false,
  noRoomProbe: false,
  noRoomTest: false,
  ...over,
});

const list = (over: Partial<PreflightFacts> = {}) =>
  preflight({
    homed: true,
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
  ...NO_JOB,
  name: 'a.nc',
  items: list(items),
  ...over,
});
/** A loaded job whose preview was seen. */
const seen = (over: Partial<JobFacts> = {}, items: Partial<PreflightFacts> = {}) => loaded(over, { previewSeen: true, ...items });

const byId = (f: SetupFacts, j: JobFacts = NO_JOB) => Object.fromEntries(setupSteps(f, j).steps.map((s) => [s.id, s]));
const primaries = (f: SetupFacts, j: JobFacts = NO_JOB) => {
  const s = setupSteps(f, j);
  return [...s.steps.filter((st) => st.primary).map((st) => st.id), ...s.sheet.parts.filter((p) => p.primary).map((p) => p.id)];
};
const parts = (f: SetupFacts, j: JobFacts = NO_JOB) => Object.fromEntries(setupSteps(f, j).sheet.parts.map((p) => [p.id, p]));
const zero = { x: at(10, 42), y: at(10, 42), z: at(10, 43) };
/** The cut voltage: the job's and the THC's set point (null: the THC is away). */
const thcAt = (job: number | null, set: number | null, over: Partial<ThcFacts> = {}): ThcFacts => ({ job, set, lock: null, without: false, ...over });
const homed = { homed: true, homedAt: at(10, 20) };
/** Homed, corner and surface set. */
const set = facts({ ...homed, xyOk: true, zOk: true, zero });

afterEach(() => {
  locale.lang = 'de';
});

describe('setupSteps: the four steps', () => {
  it('lists Referenzfahrt, Job, Blech; Schneidspannung only when the job names one', () => {
    expect(setupSteps(facts()).steps.map((s) => s.id)).toEqual(['home', 'job', 'sheet']);
    expect(setupSteps(facts(), seen({ thc: thcAt(127, 120) })).steps.map((s) => s.id)).toEqual(['home', 'job', 'sheet', 'thc']);
  });

  it('goes one step after the other: the first open step carries the one accent', () => {
    expect(primaries(facts())).toEqual(['home']);
    expect(byId(facts()).home).toMatchObject({ next: true, state: 'jetzt dran' });
    expect(byId(facts()).job).toMatchObject({ next: false, state: 'offen' });
    // The sheet waits for the job.
    expect(byId(facts()).sheet!.state).toBe('erst Job');
    expect(primaries(facts(homed))).toEqual(['job']);
    expect(primaries(facts(homed), loaded())).toEqual(['job']);
    // Preview seen: the sheet is next, its corner carries the accent.
    expect(primaries(facts(homed), seen())).toEqual(['corner']);
    expect(primaries(facts({ ...homed, xyOk: true, zero }), seen())).toEqual(['surface']);
    expect(primaries(set, seen())).toEqual([]);
  });

  it('counts the steps done and names the open ones; ready once all are done', () => {
    const open = setupSteps(facts(homed), loaded());
    expect(open).toMatchObject({ ready: false, done: 1, open: ['Job', 'Blech'] });
    expect(nextStep(open)!.id).toBe('job');
    const done = setupSteps(set, seen());
    expect(done).toMatchObject({ ready: true, done: 3, open: [] });
    expect(nextStep(done)).toBeNull();
  });

  it('says when the homing was done', () => {
    expect(byId(facts(homed)).home!.state).toBe('erledigt 10:20');
    expect(byId(facts({ homed: true })).home!.state).toBe('erledigt');
  });
});

describe('setupSteps: the job', () => {
  it('asks for the preview, then names the job with it seen', () => {
    expect(byId(facts(homed), loaded()).job).toMatchObject({ done: false, state: 'Vorschau ansehen' });
    expect(byId(facts(homed), seen()).job).toMatchObject({ done: true, state: 'a.nc · Vorschau ✓' });
    expect(byId(facts(homed), seen({ hints: 2 })).job).toMatchObject({ done: true, warn: true, state: 'a.nc · Vorschau ✓ · 2 Hinweise' });
  });

  it('pierces without probing are amber (Kerf can add the probes) and keep the step open; errors are red', () => {
    const s = byId(facts(homed), seen({ unprobed: 12 }));
    expect(s.job).toMatchObject({ done: false, bad: false, warn: true, next: true, state: '12 Zündungen ohne Antasten' });
    expect(s.sheet!.state).toBe('erst Job');
    expect(byId(facts(homed), seen({ errors: 2 })).job).toMatchObject({ bad: true, state: '2 Fehler' });
    expect(byId(facts(homed), seen({ errors: 2, unprobed: 3 })).job).toMatchObject({ bad: true, warn: false, state: '2 Fehler' });
  });
});

describe('setupSteps: the sheet', () => {
  it('corner, then surface; the outline is offered, recommended when the sheet lies turned', () => {
    const p = parts(facts(homed), seen());
    expect(p.corner).toMatchObject({ now: true, done: false, state: '' });
    expect(p.surface).toMatchObject({ now: false, state: 'danach' });
    expect(p.outline).toMatchObject({ optional: true, recommended: false, state: 'wahlweise, Brenner aus' });
    const after = parts(facts({ ...homed, xyOk: true, zero }), seen());
    expect(after.corner).toMatchObject({ done: true, set: true, state: '10:42 · liegt gerade' });
    expect(after.surface).toMatchObject({ now: true, state: '' });
    const turned = parts(facts({ ...homed, xyOk: true, zero, rotation: 22.4 }), seen());
    expect(turned.corner!.state).toBe('10:42 · gedreht 22,4°');
    expect(turned.outline).toMatchObject({ recommended: true, state: 'empfohlen bei schiefem Blech' });
  });

  it('is done with corner and surface, and says where the corner is', () => {
    expect(byId(set, seen()).sheet).toMatchObject({ done: true, state: 'Ecke 10:42 · liegt gerade' });
    expect(parts(set, seen()).surface!.state).toBe('gesetzt 10:43');
  });

  it('keeps the corner open while "Ausrichten" runs, also once point 1 set the zero', () => {
    const mid = parts(facts({ ...homed, xyOk: true, zero, aligning: true }), seen());
    expect(mid.corner).toMatchObject({ done: false, set: true, now: true, state: '10:42' });
    expect(mid.surface!.reason).toBe('Ausrichten läuft');
  });

  it('marks a corner from before, set before the homing, or one a cut used, in amber', () => {
    expect(parts(facts({ ...homed, wcoKnown: true }), seen()).corner).toMatchObject({ warn: true, state: 'alter Nullpunkt der Steuerung – neu setzen' });
    expect(parts(facts({ ...homed, wcoKnown: true, unhomed: true }), seen()).corner!.state).toBe('vor der Referenzfahrt gesetzt – neu setzen');
    expect(parts(facts({ ...homed, used: true }), seen()).corner!.state).toBe('schon geschnitten – neu setzen');
    // The step itself only says its turn: the corner says why, once (folded: "erst Job").
    expect(byId(facts({ ...homed, wcoKnown: true }), loaded()).sheet).toMatchObject({ warn: false, state: 'erst Job' });
    expect(byId(facts({ ...homed, wcoKnown: true }), seen()).sheet).toMatchObject({ warn: false, state: 'jetzt dran' });
  });

  it('after Fertig: the next sheet at the same stop says so, a new sheet is plainly open', () => {
    const same = facts({ ...homed, xyOk: true, zOk: true, zero, way: 'next' });
    expect(byId(same, seen()).sheet).toMatchObject({ done: true, state: 'gleicher Anschlag' });
    expect(parts(same, seen()).corner!.state).toBe('gleicher Anschlag · 10:42');
    // "Neues Blech einrichten": the corner is the next thing to do, not amber "schon geschnitten".
    expect(parts(facts({ ...homed, used: true, wcoKnown: true, way: 'new' }), seen()).corner).toMatchObject({ warn: false, now: true, state: '' });
  });

  it('after "Weitere Teile aus diesem Blech": the same sheet with parts beside, the cut job does not start again', () => {
    const beside = facts({ ...homed, xyOk: true, zOk: true, zero, way: 'more' });
    expect(byId(beside, seen()).sheet).toMatchObject({ done: true, state: 'gleiches Blech, Teile daneben' });
    expect(parts(beside, seen()).corner!.state).toBe('gleiches Blech, Teile daneben · 10:42');
    expect(setupSteps(beside, seen()).ready).toBe(true);
    // The job that was cut is still loaded: its step is open, in amber, and Start waits.
    const again = setupSteps({ ...beside, cutAgain: true }, seen());
    expect(again.steps.find((st) => st.id === 'job')).toMatchObject({ done: false, warn: true, state: 'schon geschnitten – neue Teile aus Schneiden holen' });
    expect(again.job.cutAgain).toBe(true);
    expect(again.ready).toBe(false);
    // A job that cuts into a locked area, or the corner moved since the areas were cut: held too.
    const into = setupSteps({ ...beside, onUsed: 'into' }, seen());
    expect(into.steps.find((st) => st.id === 'job')).toMatchObject({ done: false, warn: true, state: 'Job schneidet in gesperrte Fläche' });
    expect(into.job).toMatchObject({ cutAgain: false, onUsed: 'into' });
    expect(into.ready).toBe(false);
    const moved = setupSteps({ ...beside, onUsed: 'moved' }, seen());
    expect(moved.steps.find((st) => st.id === 'job')!.state).toBe('Ecke/Winkel neu: gesperrte Flächen stimmen nicht mehr');
    // The job cut itself says that first.
    expect(setupSteps({ ...beside, cutAgain: true, onUsed: 'into' }, seen()).job.onUsed).toBeNull();
  });

  it('checks the travel once the corner is set: the corner stays open, the note says where', () => {
    const j = seen({ travelXY: 'Job ragt 20 mm rechts über den Verfahrweg' });
    const s = setupSteps(facts({ ...homed, xyOk: true, zero }), j);
    expect(s.sheet.parts[0]).toMatchObject({ done: false, warn: true, state: 'passt nicht in den Verfahrweg' });
    expect(s.sheet.note).toBe('Job ragt 20 mm rechts über den Verfahrweg');
    expect(s.steps.find((st) => st.id === 'sheet')).toMatchObject({ warn: false, state: 'jetzt dran' });
    // Not before the corner is set.
    expect(setupSteps(facts(homed), j).sheet.note).toBeNull();
  });

  it('a line that cannot be turned with the sheet has its own words, not the travel ones', () => {
    const j = seen({ turn: 'X/Y in Maschinen- oder Nullpunktbefehl; gedreht nicht möglich (Zeile 4)' });
    const s = setupSteps(facts({ ...homed, xyOk: true, zero, rotation: 3 }), j);
    expect(s.sheet.parts[0]).toMatchObject({ done: false, warn: true, state: 'Job lässt sich nicht drehen' });
    expect(s.sheet.note).toBe('X/Y in Maschinen- oder Nullpunktbefehl; gedreht nicht möglich (Zeile 4)');
  });

  it('locks its points with the reason: homing first, while probing, without a connection', () => {
    expect(parts(facts({ xyOk: true })).surface!.reason).toBe('Erst Referenzfahrt');
    expect(parts(facts({ ...homed, noRoomProbe: true })).surface!.reason).toBe('Z steht ganz unten');
    expect(parts(facts({ ...homed, xyOk: true, zero, probing: true }), seen()).surface).toMatchObject({
      busy: true,
      reason: null,
      primary: false,
      state: 'wird angetastet …',
    });
    const off = parts(facts({ connected: false, jog: 'Nicht verbunden' }));
    expect(off.corner!.reason).toBe('Nicht verbunden');
    expect(parts(facts({ ...homed, zeroLock: 'Ecke gesperrt, bis der Job beendet ist' }), seen()).corner!.reason).toBe(
      'Ecke gesperrt, bis der Job beendet ist',
    );
    expect(parts(facts(homed)).outline!.reason).toBe('erst Job');
  });
});

describe('setupSteps: the free sheet shape', () => {
  const form = (over: Partial<FormFacts> = {}): FormFacts => ({
    points: 6,
    closed: true,
    crossing: false,
    taken: true,
    check: false,
    margin: 10,
    outside: 0,
    probeInside: true,
    ...over,
  });

  it('is done only with a closed shape taken, its zero set, and the surface probed on it', () => {
    expect(byId(facts({ ...set, form: form() }), seen()).sheet!.done).toBe(true);
    expect(byId(facts({ ...set, form: form() }), seen()).sheet!.state).toBe('Form · 6 Punkte');
    // Still tracing, or closed but not taken: the shape is the point to do now.
    for (const f of [form({ closed: false, taken: false, points: 4 }), form({ taken: false })]) {
      const p = parts(facts({ ...set, form: f }), seen());
      expect(p.corner).toMatchObject({ done: false, now: true });
      expect(byId(facts({ ...set, form: f }), seen()).sheet!.done).toBe(false);
    }
    expect(parts(facts({ ...set, form: form({ closed: false, taken: false, points: 4 }) }), seen()).corner!.state).toBe('4 Punkte · Form noch offen');
    expect(parts(facts({ ...set, form: form({ taken: false }) }), seen()).corner!.state).toBe('6 Punkte, Rand 10 mm');
  });

  it('names crossing lines in amber', () => {
    const p = parts(facts({ ...set, form: form({ closed: false, taken: false, points: 5, crossing: true }) }), seen());
    expect(p.corner).toMatchObject({ state: 'Linien kreuzen sich', warn: true, done: false });
  });

  it('wants point 1 checked for a shape taken before the homing or reused', () => {
    const p = parts(facts({ ...set, form: form({ check: true }) }), seen());
    expect(p.corner).toMatchObject({ done: false, set: false, state: 'Punkt 1 prüfen' });
  });

  it('keeps the step open while parts reach over the margin', () => {
    const p = parts(facts({ ...set, form: form({ outside: 2 }) }), seen());
    expect(p.corner).toMatchObject({ done: false, warn: true, state: '2 Teile ragen über den Rand' });
    expect(startButton({ machine: null, offline: false, fileBad: false, open: setupSteps(facts({ ...set, form: form({ outside: 2 }) }), seen()).open }).state).toBe('open');
  });

  it('wants the surface probed on the sheet, and recommends the outline', () => {
    const p = parts(facts({ ...set, form: form({ probeInside: false }) }), seen());
    expect(p.surface).toMatchObject({ done: false, warn: true, state: 'neben dem Blech angetastet – nochmal' });
    expect(p.outline).toMatchObject({ recommended: true, state: 'empfohlen' });
  });

  it('a zero set elsewhere since: take the shape again', () => {
    const p = parts(facts({ ...homed, zOk: true, zero, form: form() }), seen());
    expect(p.corner).toMatchObject({ done: false, state: 'Nullpunkt verstellt – neu übernehmen' });
  });
});

describe('setupSteps: the cut voltage', () => {
  it('names the THC value while it differs, offers "Auf 127 V", and is done when it matches', () => {
    const differs = setupSteps(set, seen({ thc: thcAt(127, 120) }));
    expect(differs.steps.find((s) => s.id === 'thc')).toMatchObject({ done: false, next: true, primary: true, state: 'eingestellt 120 V' });
    expect(differs.thc).toMatchObject({ job: 127, set: 120, offerSet: true, offerWithout: false });
    expect(differs.ready).toBe(false);
    // Before its turn it says the same (the button is there anyway).
    expect(byId(facts(homed), seen({ thc: thcAt(127, 120) })).thc!.state).toBe('eingestellt 120 V');
    const same = setupSteps(set, seen({ thc: thcAt(127, 127.02) }));
    expect(same.steps.find((s) => s.id === 'thc')).toMatchObject({ done: true, state: '127 V wie im Job' });
    expect(same.thc!.offerSet).toBe(false);
  });

  it('waits for the job, and a job that names no set point takes the THC as it is', () => {
    expect(byId(facts(homed), loaded({ thc: thcAt(null, 120) })).thc).toMatchObject({ done: false, state: 'erst Job' });
    expect(setupSteps(facts(homed), loaded({ thc: thcAt(null, 120) })).done).toBe(1);
    expect(byId(set, seen({ thc: thcAt(null, 120) })).thc).toMatchObject({ done: true, state: 'eingestellt 120 V' });
  });

  it('says why it cannot be set, once: under its button, the state stays what the THC has', () => {
    const s = byId(set, seen({ thc: thcAt(127, 120, { lock: 'Nur bei ausgeschaltetem THC' }) }));
    expect(s.thc).toMatchObject({ reason: 'Nur bei ausgeschaltetem THC', primary: false, state: 'eingestellt 120 V' });
  });

  it('a job that uses the THC while it is away: open and amber, until the operator cuts without it', () => {
    const away = setupSteps(set, seen({ thc: thcAt(127, null) }));
    expect(away.steps.find((s) => s.id === 'thc')).toMatchObject({ done: false, warn: true, next: true, state: 'THC nicht verbunden' });
    expect(away.thc).toMatchObject({ offerSet: false, offerWithout: true });
    // Start is not green behind its back.
    expect(away.ready).toBe(false);
    const without = setupSteps(set, seen({ thc: thcAt(127, null, { without: true }) }));
    expect(without.steps.find((s) => s.id === 'thc')).toMatchObject({ done: true, warn: false, state: 'ohne Verbindung zum THC' });
    expect(without.thc!.offerWithout).toBe(false);
    expect(without.ready).toBe(true);
  });
});

describe('setupSteps: homing and locks', () => {
  it('with triggered limit switches: no accent on Home, the wiring first, in amber', () => {
    const f = facts({ alarm: true, limits: 'X, Y', jog: 'Erst entsperren oder Referenzfahrt' });
    expect(byId(f).home).toMatchObject({ primary: false, next: true, warn: true, state: 'prüfen', note: 'Endschalter X, Y ausgelöst – Verkabelung prüfen' });
    expect(primaries(f)).toEqual([]);
    expect(byId(facts({ limits: 'X' })).home!.note).toBeNull();
  });

  it('locks the homing without a connection', () => {
    const f = facts({ connected: false, jog: 'Nicht verbunden' });
    expect(byId(f).home).toMatchObject({ reason: 'Nicht verbunden', state: 'Nicht verbunden', primary: false });
    expect(primaries(f)).toEqual([]);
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

describe('startButton', () => {
  const go = { machine: null, offline: false, fileBad: false, open: [] as string[] };

  it('is green when every step is done and the machine takes the job', () => {
    expect(startButton(go)).toEqual({ state: 'ready', why: null });
  });

  it('is open naming the steps left, two at most and how many more, for sheets and hole patterns alike', () => {
    expect(startButton({ ...go, open: ['Blech', 'Schneidspannung'] })).toEqual({ state: 'open', why: 'noch offen: Blech, Schneidspannung ›' });
    expect(startButton({ ...go, open: ['Teil', 'Schneidspannung'] })).toEqual({ state: 'open', why: 'noch offen: Teil, Schneidspannung ›' });
    expect(startButton({ ...go, open: ['Schneidspannung'] })).toEqual({ state: 'open', why: 'noch offen: Schneidspannung ›' });
    expect(startButton({ ...go, open: ['Referenzfahrt', 'Job', 'Blech', 'Schneidspannung'] }).why).toBe('noch offen: Referenzfahrt, Job +2 ›');
    // The machine's reason waits while steps are open: the steps come first.
    expect(startButton({ ...go, open: ['Job', 'Blech'], machine: 'Maschine ist nicht bereit' }).state).toBe('open');
  });

  it('is locked with the reason: a bad file, no connection, or the machine at the end', () => {
    expect(startButton({ ...go, open: ['Job', 'Blech'], fileBad: true })).toEqual({ state: 'locked', why: 'Datei hat einen Fehler' });
    expect(startButton({ ...go, open: ['Referenzfahrt', 'Job', 'Blech'], offline: true, machine: 'Nicht verbunden' })).toEqual({ state: 'locked', why: 'Nicht verbunden' });
    expect(startButton({ ...go, machine: 'Ein Job läuft' })).toEqual({ state: 'locked', why: 'Ein Job läuft' });
  });
});

describe('in English', () => {
  it('speaks English', () => {
    locale.lang = 'en';
    const s = byId(facts({ ...homed, wcoKnown: true }), seen({ thc: thcAt(127, 120) }));
    expect(s.home!.state).toBe('done 10:20');
    expect(s.job!.state).toBe('a.nc · preview ✓');
    expect(s.thc!.state).toBe('set to 120 V');
    expect(parts(facts({ ...homed, wcoKnown: true }), seen()).corner!.state).toBe('old controller zero – set again');
    expect(byId(facts(homed), seen({ unprobed: 3 })).job!.state).toBe('3 pierces without probing');
    expect(byId(set, seen({ thc: thcAt(127, null) })).thc!.state).toBe('THC not connected');
    expect(byId(facts()).sheet!.state).toBe('job first');
    expect(parts(facts({ ...homed, xyOk: true, zero, rotation: -22.4 }), seen()).corner!.state).toBe('10:42 · turned 22.4°');
    expect(startButton({ machine: null, offline: false, fileBad: true, open: ['Job'] }).why).toBe('File has an error');
    expect(startButton({ machine: null, offline: false, fileBad: false, open: ['Sheet', 'Cut voltage', 'x'] }).why).toBe('still open: Sheet, Cut voltage +1 ›');
  });
});

describe('setupSteps: a hole pattern (6b)', () => {
  const holes = (tour: HoleFacts['tour'], tourAt: number | null = null) => ({ holes: { tour, tourAt } });

  it('calls the step "Teil" and leads from the reference to the tour, then the surface', () => {
    const open = setupSteps(facts({ ...homed, ...holes('open') }), seen());
    expect(open.open).toEqual(['Teil']);
    expect(primaries(facts({ ...homed, ...holes('open') }), seen())).toEqual(['corner']);
    // Reference set: the tour is next and blue, the surface waits.
    const ref = facts({ ...homed, xyOk: true, zero, ...holes('open') });
    expect(primaries(ref, seen())).toEqual(['outline']);
    expect(parts(ref, seen()).outline).toMatchObject({ now: true, done: false, optional: true, recommended: true });
    // Toured or passed over: the surface is next.
    for (const f of [facts({ ...homed, xyOk: true, zero, ...holes('done', at(10, 44)) }), facts({ ...homed, xyOk: true, zero, ...holes('skipped') })])
      expect(primaries(f, seen())).toEqual(['surface']);
    expect(parts(facts({ ...homed, xyOk: true, zero, ...holes('done', at(10, 44)) }), seen()).outline!.state).toBe('abgefahren 10:44');
    expect(parts(facts({ ...homed, xyOk: true, zero, ...holes('skipped') }), seen()).outline!.state).toBe('nicht abgefahren');
  });

  it('never waits for the tour: reference and surface make the step done', () => {
    const s = setupSteps({ ...set, ...holes('skipped') }, seen());
    expect(s.ready).toBe(true);
    expect(s.open).toEqual([]);
    expect(setupSteps({ ...set, ...holes('first') }, seen()).sheet.parts.find((p) => p.id === 'outline')!.state).toBe('beim ersten Teil abgefahren');
  });

  it('wants the reference before the tour', () => {
    expect(parts(facts({ ...homed, ...holes('open') }), seen()).outline!.reason).toBe('erst Bezug');
  });
});

describe('setupSteps: a hole pattern done without its tour', () => {
  it('says so plainly in the line of the step "Teil" (a choice, no warning)', () => {
    const s = setupSteps({ ...set, holes: { tour: 'skipped', tourAt: null } }, seen()).steps.find((x) => x.id === 'sheet')!;
    expect(s).toMatchObject({ done: true, warn: false, state: 'Bezug 10:42 · Löcher nicht abgefahren' });
    const toured = setupSteps({ ...set, holes: { tour: 'done', tourAt: at(10, 44) } }, seen()).steps.find((x) => x.id === 'sheet')!;
    expect(toured).toMatchObject({ done: true, warn: false, state: 'Bezug 10:42 · liegt gerade' });
  });
});

describe('setupSteps: the next part of a hole pattern', () => {
  it('says the zero of the last part is old, as for a new reference', () => {
    const next = facts({ ...homed, wcoKnown: true, way: 'new', holes: { tour: 'first', tourAt: null } });
    expect(parts(next, seen()).corner).toMatchObject({ set: false, warn: true });
    expect(parts(next, seen()).corner!.state).not.toBe('');
  });
});
