// The card "Einrichten" rendered as HTML (svelte/server) in both languages, for a few states of its steps.
// Start (StartBox) needs the browser; `start: false` leaves it out, its rules are in setup.test.ts.
import { afterEach, describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import WorkflowCard from './WorkflowCard.svelte';
import { locale } from '../i18n/i18n.svelte';
import { NO_ZERO, preflight } from '../job/preflight';
import { NO_JOB, setupSteps, startButton, type JobFacts, type SetupFacts } from '../setup';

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

const job = (over: Partial<JobFacts> = {}, previewSeen = false): JobFacts => ({
  ...NO_JOB,
  name: 'Testplatte.nc',
  items: preflight({
    homed: true,
    wcoKnown: true,
    zTop: false,
    zero: { x: 1, y: 1, z: 1 },
    loadedAt: 0,
    previewSeen,
    framedAt: null,
    doneAt: null,
    cutAt: null,
    thc: null,
  }),
  ...over,
});
/** The preview seen. */
const seen = (over: Partial<JobFacts> = {}) => job(over, true);

const html = (over: Partial<SetupFacts> = {}, j: JobFacts = NO_JOB) =>
  render(WorkflowCard, { props: { setup: setupSteps(facts(over), j), start: false } }).body;
/** Accent buttons (variant primary) in the markup. */
const accents = (body: string) => body.match(/class="btn primary/g)?.length ?? 0;
const ticks = (body: string) => body.match(/aria-hidden="true">✓</g)?.length ?? 0;
const homed = { homed: true };
const corner = { homed: true, xyOk: true, zero: { x: 1, y: 1, z: null } };
const set = { homed: true, xyOk: true, zOk: true, zero: { x: 1, y: 1, z: 1 } };
const thc = { thc: { job: 127, set: 120, lock: null, without: false } };

afterEach(() => {
  locale.lang = 'de';
});

describe('card Einrichten', () => {
  it('speaks German: four steps at most, only the next one open, the first time with what to look at', () => {
    const body = html();
    expect(body).toContain('Einrichten');
    expect(body).toContain('0 von 3 erledigt');
    expect(body).toContain('Schritt 1 von 3: Referenzfahrt, jetzt dran');
    expect(body).toContain('Schritt 2 von 3: Job, offen');
    expect(body).toContain('Schritt 3 von 3: Blech, erst Job');
    expect(body).toContain('Tisch frei? Brenner oben?');
    expect(body).not.toContain('Ecke hier');
    // The float switch test is in the inputs.
    expect(body).not.toContain('Schwimmer prüfen');
  });

  it('opens the job once homed, the homing folded to a line that opens it (12.7)', () => {
    const body = html(homed);
    expect(body).toContain('Eine G-Code-Datei öffnen oder Teile in Schneiden anordnen');
    expect(body).toContain('>Datei öffnen<');
    expect(body).toContain('>Teile anordnen<');
    expect(body).toContain('Fertige Programme, etwa aus Fusion (Plasma-Post)');
    expect(body).toMatch(/<button type="button" class="toggle[^"]*" aria-expanded="false"><span class="two[^"]*"><span class="name[^"]*">Referenzfahrt</);
    expect(body).not.toContain('>Nochmal<');
    expect(body).not.toContain('Tisch frei?');
  });

  it('shows the loaded job by name with "Anderer", and the preview to look at', () => {
    const body = html(homed, job());
    expect(body).toContain('Testplatte.nc');
    expect(body).toContain('>Anderer Job<');
    expect(body).toContain('Schritt 2 von 3: Job, Vorschau ansehen');
    expect(body).toMatch(/class="btn primary[^"]*"[^>]*>(<!---->)?Vorschau ansehen</);
  });

  it('a file that ignites without probing: the finding and "Antasten einfügen" in one amber box', () => {
    const body = html(homed, seen({ unprobed: 12 }));
    expect(body).toContain('Kann nicht starten:');
    expect(body).toContain('zündet ohne Antasten');
    expect(body).toContain('Der Brenner würde 12-mal zünden');
    expect(body).toMatch(/class="btn primary[^"]*"[^>]*>(<!---->)?Antasten einfügen</);
    expect(body).toContain('als DXF oder SVG speichern');
    // Amber like the box, not red: Kerf can fix it.
    expect(body).toMatch(/class="state[^"]*warn[^"]*">12 Zündungen ohne Antasten</);
    expect(body).not.toMatch(/class="state[^"]*bad/);
    expect(accents(body)).toBe(1);
  });

  it('the sheet: how to find the corner, "Ausrichten", its points and the free shape as a line', () => {
    const body = html(homed, seen());
    expect(body).toContain('Schritt 3 von 3: Blech, jetzt dran');
    // D1: the large picture is the middle column's; the small one beside the sentence shows only
    // below 1180 px (CSS), where the large one is behind a tab. "jetzt dran" only for screen readers.
    expect(body).toContain('class="small'); expect(body).toContain('aria-label="Blech mit Job, Ecke links vorne markiert"');
    expect(body).toMatch(/class="state[^"]*"><\/span>/);
    expect(body).toContain('Kein Rechteck?');
    expect(body).toContain('Freie Form abfahren ›');
    expect(body).toMatch(/Brenner über die <strong[^>]*>Ecke links vorne<\/strong> fahren\./);
    expect(body).toContain('Liegt das Blech schief?');
    expect(body).toContain('Ausrichten ›');
    expect(body).toMatch(/class="btn primary[^"]*"[^>]*>(<!---->)?Ecke hier</);
    expect(body).toContain('Oberfläche antasten');
    expect(body).toContain('Umriss abfahren');
    expect(body).toContain('wahlweise, Brenner aus');
    // The outline is offered once the corner is set.
    expect(body).not.toContain('Abfahren<');
    expect(accents(body)).toBe(1);
  });

  it('with the corner set: the surface is next, the outline offered quietly', () => {
    const body = html(corner, seen());
    expect(body).toContain('liegt gerade');
    expect(body).toMatch(/class="btn primary[^"]*"[^>]*><span class="moves-dot[^"]*"><\/span>Antasten</);
    expect(body).toMatch(/class="btn quiet[^"]*"[^>]*><span class="moves-dot[^"]*"><\/span>Abfahren</);
    // Aligning again is a text action now, not a button with a frame (12.7).
    expect(body).toMatch(/class="btn text[^"]*"[^>]*><!---->Ausrichten ›</);
    // Home, job and the corner ticked.
    expect(ticks(body)).toBe(3);
    expect(accents(body)).toBe(1);
  });

  it('recommends the outline when the sheet lies turned', () => {
    expect(html({ ...corner, rotation: 22.4 }, seen())).toMatch(/class="state[^"]*rec[^"]*">empfohlen bei schiefem Blech</);
  });

  it('says when the job does not fit the travel from the corner', () => {
    const body = html(corner, seen({ travelXY: 'Job ragt 20 mm rechts über den Verfahrweg' }));
    expect(body).toContain('passt nicht in den Verfahrweg');
    expect(body).toContain('Job ragt 20 mm rechts über den Verfahrweg');
  });

  it('the cut voltage: its button and what it does, also while an earlier step is open', () => {
    const open = html({}, seen(thc));
    expect(open).toContain('Schneidspannung');
    expect(open).toContain('eingestellt 120 V');
    // Before its turn a quiet button (Review-D1 5): the open step has the one strong one.
    expect(open).toMatch(/class="btn quiet[^"]*"[^>]*>(<!---->)?Auf 127 V</);
    expect(open).toContain('Job will 127 V. Damit hält der THC die Höhe.');
    expect(accents(open)).toBe(1);
    // Its turn: the accent.
    const next = html(set, seen(thc));
    expect(next).toMatch(/class="btn primary[^"]*"[^>]*>(<!---->)?Auf 127 V</);
    expect(accents(next)).toBe(1);
    // The same set point: one line, no button.
    const same = html(set, seen({ thc: { ...thc.thc, set: 127 } }));
    expect(same).toContain('127 V wie im Job');
    expect(same).not.toContain('Auf 127 V');
  });

  it('the cut voltage locked (THC on, a job on the machine): dashed with a lock, its reason once, not "jetzt dran"', () => {
    const why = 'Nur möglich, solange der THC aus ist und kein Job läuft';
    const steps = setupSteps(facts(set), seen({ thc: { ...thc.thc, lock: why } }));
    const body = html(set, seen({ thc: { ...thc.thc, lock: why } }));
    // Shown once (the line's label for a screen reader names it too).
    expect(body.split(`>${why}<`).length - 1).toBe(1);
    expect(body).toContain('eingestellt 120 V');
    expect(body).toMatch(/class="btn secondary[^"]*locked[^"]*"[^>]*disabled[^>]*>(<!---->)?Auf 127 V/);
    // Still the step to do now: the list scrolls to it and Start leads there (keepNext looks for .step.next).
    expect(body).toMatch(/class="step line thc[^"]*\bnext\b[^"]*locked/);
    expect(startButton({ machine: null, offline: false, fileBad: false, open: steps.open }).why).toBe('noch offen: Schneidspannung ›');
  });

  it('keeps a later step in red right above Start, out of the scrolling list', () => {
    // The homing is next; the job's error waits below the list, above Start, the sheet after it.
    const body = html({}, job({ errors: 1 }));
    const at = body.indexOf('class="pinned');
    expect(at).toBeGreaterThan(0);
    expect(body.slice(at)).toMatch(/>2<\/span>.*Job.*class="state[^"]*bad[^"]*">1 Fehler<.*>3<\/span>.*Blech/s);
    // A corner from before is not flagged on the folded step: the corner says it once it is open.
    expect(html({ homed: true, wcoKnown: true }, job())).not.toContain('class="pinned');
    expect(html()).not.toContain('class="pinned');
  });

  it('a job that uses the THC while it is away offers to cut without it, and asks first', () => {
    const body = html(set, seen({ thc: { job: 127, set: null, lock: null, without: false } }));
    expect(body).toMatch(/class="state[^"]*warn[^"]*">THC nicht verbunden</);
    expect(body).toMatch(/class="btn quiet[^"]*"[^>]*>(<!---->)?Ohne Verbindung schneiden</);
    expect(body).not.toContain('Auf 127 V');
  });

  it('has no accent when every step is done (Start takes it), and counts them', () => {
    const body = html(set, seen());
    expect(accents(body)).toBe(0);
    expect(body).toContain('3 von 3 erledigt');
    expect(accents(html({ connected: false, jog: 'Nicht verbunden' }))).toBe(0);
  });

  it('shows "Nur entsperren" only while the machine is locked', () => {
    expect(html()).not.toContain('Nur entsperren');
    expect(html({ alarm: true, jog: 'Erst entsperren oder Referenzfahrt' })).toContain('Nur entsperren');
  });

  it('with triggered limit switches, "Eingänge zeigen" is the accent, not Home', () => {
    const body = html({ alarm: true, limits: 'X, Y', jog: 'Erst entsperren oder Referenzfahrt' });
    expect(accents(body)).toBe(1);
    expect(body).toContain('Endschalter X, Y ausgelöst – Verkabelung prüfen');
    expect(body).toMatch(/class="btn primary[^"]*"[^>]*>(<!---->)?Eingänge zeigen</);
  });

  it('speaks English', () => {
    locale.lang = 'en';
    const body = html(corner, seen(thc));
    expect(body).toContain('Set up');
    expect(body).toContain('2 of 4 done');
    expect(body).toContain('Step 1 of 4: Home machine, done');
    expect(body).toContain('Step 3 of 4: Sheet, now');
    expect(body).toContain('Front left corner');
    expect(body).toContain('Probe surface');
    // The loaded job folds to a line that opens it; the ways to another job are inside.
    expect(body).toContain('Step 2 of 4: Job, Testplatte.nc · preview ✓');
    expect(body).toContain('Set 127 V');
    expect(body).toContain('The job wants 127 V. That way the THC holds the height.');
    expect(body).not.toMatch(/Referenzfahrt|Blech|Schneidspannung|Nochmal|Einrichten/);
  });
});
