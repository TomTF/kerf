// The card "Ablauf" rendered as HTML (svelte/server) in both languages, for a few states of its steps.
// Start (StartBox) needs the browser; `start: false` leaves it out, its rules are in setup.test.ts.
import { afterEach, describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import WorkflowCard from './WorkflowCard.svelte';
import { locale } from '../i18n/i18n.svelte';
import { NO_ZERO, preflight } from '../job/preflight';
import { NO_JOB, setupSteps, type JobFacts, type SetupFacts } from '../setup';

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

const job = (over: Partial<JobFacts> = {}, previewSeen = false): JobFacts => ({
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
  errors: 0,
  hints: 0,
  frame: null,
  ...over,
});

const html = (over: Partial<SetupFacts> = {}, j: JobFacts = NO_JOB) =>
  render(WorkflowCard, { props: { setup: setupSteps(facts(over), j), start: false } }).body;
/** Accent buttons (variant primary) in the markup. */
const accents = (body: string) => body.match(/class="btn primary/g)?.length ?? 0;
const set = { homed: true, xyOk: true, zOk: true, zero: { x: 1, y: 1, z: 1 } };

afterEach(() => {
  locale.lang = 'de';
});

describe('Ablauf card', () => {
  it('speaks German: the six steps in order; only the next one is open', () => {
    const body = html();
    expect(body).toContain('Ablauf');
    expect(body).toContain('Schritt 1 von 6: Referenzfahrt, jetzt dran');
    expect(body).toContain('Schritt 2 von 6: Job laden, offen');
    expect(body).toContain('Schritt 3 von 6: Blechecke (X/Y), offen');
    expect(body).toContain('Schritt 4 von 6: Blechoberfläche (Z), Erst Referenzfahrt');
    expect(body).toContain('Schritt 5 von 6: Vorschau prüfen, Erst Job laden');
    expect(body).toContain('Schritt 6 von 6: Umriss abfahren, Erst Job laden');
    expect(body).toContain('Fährt an die Endschalter, damit die Maschine weiß, wo sie steht');
    // The later steps are one line each, without what they do.
    expect(body).not.toContain('Brenner über die Blechecke fahren');
    // The float switch test is in the inputs.
    expect(body).not.toContain('Schwimmer prüfen');
  });

  it('opens "Job laden" once homed, the homing folded with "Nochmal"', () => {
    const body = html({ homed: true });
    // The line says what its two buttons do; the hint for finished programs below them.
    expect(body).toContain('Eine G-Code-Datei öffnen oder Teile auf der Tafel anordnen');
    expect(body).toContain('>Datei öffnen<');
    expect(body).toContain('>Teile anordnen<');
    expect(body).toContain('Fertige Programme, etwa aus Fusion (Plasma-Post)');
    expect(body).toContain('>Nochmal<');
    expect(body).not.toContain('Fährt an die Endschalter');
  });

  it('shows the loaded job by name, with "Anderer Job", and opens X/Y', () => {
    const body = html({ homed: true }, job());
    expect(body).toContain('Testplatte.nc');
    expect(body).toContain('Anderer Job');
    expect(body).toContain('Brenner über die Blechecke fahren, dann „Nullpunkt X/Y“ tippen');
    expect(body).toContain('Nullpunkt X/Y');
    expect(body).toContain('Blech ausrichten');
  });

  it('shows errors of the check in red on "Vorschau prüfen"', () => {
    const body = html(set, job({ errors: 1 }));
    expect(body).toMatch(/class="state[^"]*bad[^"]*">1 Fehler</);
    expect(body).toContain('Ansehen');
  });

  it('keeps a later step in red or amber right above Start, out of the scrolling list', () => {
    // X/Y is next; the preview's error waits below the list, above Start.
    const body = html({ homed: true }, job({ errors: 1 }));
    const pinned = body.slice(body.indexOf('class="pinned'));
    expect(pinned).toMatch(/>5<\/span>.*Vorschau prüfen.*class="state[^"]*bad[^"]*">1 Fehler</s);
    expect(body.slice(0, body.indexOf('class="pinned'))).not.toContain('1 Fehler');
    // The steps after it go with it, so the numbers stay in order.
    expect(pinned).toMatch(/1 Fehler<.*>6<\/span>.*Umriss abfahren/s);
    expect(body.slice(0, body.indexOf('class="pinned'))).not.toContain('Umriss abfahren');
    // An X/Y zero from before, folded: amber, in a word.
    expect(html({ wcoKnown: true })).toMatch(/class="pinned.*Blechecke \(X\/Y\).*class="state[^"]*warn[^"]*">alt</s);
    // Nothing red or amber: no such line.
    expect(html()).not.toContain('class="pinned');
  });

  it('keeps X/Y open while the sheet edge is aligned, after point 1 stamped the zero', () => {
    const body = html({ homed: true, xyOk: true, zero: { x: 1, y: 1, z: null }, aligning: true }, job());
    expect(body).toContain('Schritt 3 von 6: Blechecke (X/Y), jetzt dran');
    expect(body).toContain('Blech ausrichten');
    // Home and job ticked, X/Y not.
    expect(body.match(/aria-hidden="true">✓</g)?.length).toBe(2);
    // Z waits for the second point.
    expect(body).toContain('Schritt 4 von 6: Blechoberfläche (Z), Ausrichten läuft');
  });

  it('says a zero set before the homing must be set again', () => {
    const body = html({ homed: true, wcoKnown: true, unhomed: true }, job());
    expect(body).toContain('Schritt 3 von 6: Blechecke (X/Y), vor der Referenzfahrt gesetzt – neu setzen');
  });

  it('speaks English', () => {
    locale.lang = 'en';
    const body = html({ homed: true, xyOk: true }, job());
    expect(body).toContain('Workflow');
    expect(body).toContain('Step 1 of 6: Home machine, done');
    expect(body).toContain('Step 2 of 6: Load job, Testplatte.nc');
    expect(body).toContain('Step 3 of 6: Sheet corner (X/Y), done');
    expect(body).toContain('Step 4 of 6: Sheet surface (Z), next');
    expect(body).toContain('Sets Z0 on the sheet with the float switch');
    expect(body).toContain('Probe Z');
    expect(body).toContain('>Again<');
    expect(body).toContain('Other job');
    expect(body).not.toMatch(/Referenzfahrt|Blechecke|Schwimmer|Nochmal|Ablauf/);
  });

  it('has exactly one accent button, on the step to do now; none when all are done', () => {
    expect(accents(html())).toBe(1);
    expect(accents(html({ homed: true }))).toBe(1);
    expect(accents(html({ homed: true }, job()))).toBe(1);
    expect(accents(html({ homed: true, xyOk: true }, job()))).toBe(1);
    expect(accents(html(set, job()))).toBe(1);
    expect(accents(html({ connected: false, jog: 'Nicht verbunden' }))).toBe(0);
    // Preview seen, outline traced: Start (StartBox) takes the accent.
    const done = job({}, true);
    done.items = done.items!.map((i) => ({ ...i, ok: true }));
    expect(accents(html(set, done))).toBe(0);
  });

  it('offers the outline run as optional, with a quiet button and no accent', () => {
    // Preview seen, outline not traced: nothing left to wait for, Start (StartBox) takes the accent.
    const body = html(set, job({}, true));
    expect(body).toContain('Schritt 6 von 6: Umriss abfahren, optional');
    expect(body).toMatch(/class="step line optional.*class="btn quiet[^"]*"[^>]*><span class="moves-dot[^"]*"><\/span>Abfahren</s);
    expect(accents(body)).toBe(0);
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

  it('ticks off what is done', () => {
    const body = html({ homed: true, xyOk: true, zero: { x: 1, y: 1, z: null } }, job());
    expect(body.match(/aria-hidden="true">✓</g)?.length).toBe(3);
  });
});
