import { afterEach, describe, expect, it } from 'vitest';
import { locale } from '../i18n/i18n.svelte';
import { PLATE_WITH_HOLE } from './fixtures';
import { readProgram } from './program';
import { nextStamps, planSummary, sheetMatch, sheetSubtitle, takeReason, takeStep, type JobStamps, type LoadedJob, type TakeState } from './sheet-job';

const SHEET = { kind: 'sheet', key: 'abc' } as const;
const FILE = { kind: 'file' } as const;

describe('sheetMatch', () => {
  it('tells this state, an older one, a file and no job apart', () => {
    expect(sheetMatch(null, 'abc')).toBe('none');
    expect(sheetMatch(FILE, 'abc')).toBe('file');
    expect(sheetMatch(SHEET, 'abc')).toBe('current');
    expect(sheetMatch(SHEET, 'xyz')).toBe('stale');
  });
});

describe('takeStep', () => {
  const none: TakeState = { origin: null, name: null, text: '', resumedAt: 0, stopAt: null };
  const current: TakeState = { origin: SHEET, name: 'Kerf.nc', text: 'G0 X1', resumedAt: 0, stopAt: null };

  it('only goes to the machine when this sheet state is the job already', () => {
    expect(takeStep(current, 'abc', 'G0 X1')).toEqual({ kind: 'open' });
    // A rest job of this sheet stays too.
    expect(takeStep({ ...current, resumedAt: 3 }, 'abc', 'G0 X1')).toEqual({ kind: 'open' });
  });

  it('loads without asking over nothing or an older state of the sheet', () => {
    expect(takeStep(none, 'abc', 'G0 X1')).toEqual({ kind: 'load' });
    expect(takeStep(current, 'xyz', 'G0 X2')).toEqual({ kind: 'load' });
    expect(takeStep(current, 'abc', 'G0 X2')).toEqual({ kind: 'load' });
  });

  it('asks before a rest job or a job from a file goes', () => {
    expect(takeStep({ ...current, resumedAt: 3 }, 'xyz', 'G0 X2')).toEqual({
      kind: 'ask',
      question: 'Die Fortsetzung ab Kontur 3 verwerfen und die Tafel laden?',
    });
    expect(takeStep({ origin: FILE, name: 'Fusion.nc', text: 'G0 X1', resumedAt: 0, stopAt: null }, 'abc', 'G0 X1')).toEqual({
      kind: 'ask',
      question: 'An der Maschine liegt „Fusion.nc“ aus einer Datei. Durch die Tafel ersetzen?',
    });
  });

  it('asks "Job beenden" first while a job is interrupted, whatever else is loaded', () => {
    const question = 'Der Job ist bei Kontur 7 unterbrochen. Job beenden und die Tafel laden? Fortsetzen geht danach nicht mehr.';
    expect(takeStep({ ...current, stopAt: 7 }, 'xyz', 'G0 X2')).toEqual({ kind: 'ask', question });
    expect(takeStep({ ...current, resumedAt: 7, stopAt: 7 }, 'xyz', 'G0 X2')).toEqual({ kind: 'ask', question });
    expect(takeStep({ ...current, origin: FILE, stopAt: 7 }, 'abc', 'G0 X1')).toEqual({ kind: 'ask', question });
  });
});

describe('nextStamps', () => {
  const done: JobStamps = { loadedAt: 1000, previewSeen: true, framedAt: 2000, started: false, doneAt: null };
  const loaded = (over: Partial<LoadedJob> = {}): LoadedJob => ({ origin: SHEET, text: 'G0 X1', stamps: done, ...over });
  const fresh = { loadedAt: 5000, previewSeen: false, framedAt: null, started: false, doneAt: null };

  it('starts fresh without a job before', () => {
    expect(nextStamps(null, SHEET, 'G0 X1', 5000)).toEqual(fresh);
  });

  it('keeps everything for the same program', () => {
    expect(nextStamps(loaded(), { kind: 'sheet', key: 'other' }, 'G0 X1', 5000)).toBe(done);
  });

  it('keeps only the load time for a newer state of the same sheet', () => {
    expect(nextStamps(loaded(), { kind: 'sheet', key: 'new' }, 'G0 X2', 5000)).toEqual({ ...fresh, loadedAt: 1000 });
  });

  it('never keeps the load time for a hole pattern: other holes want their tour, holes and sheet their own zero', () => {
    const holes = { kind: 'sheet', key: 'h', holes: 'corner' } as const;
    // Pattern changed in Zeichnen and taken again: a new job, its tour not done.
    expect(nextStamps(loaded({ origin: holes }), { ...holes, key: 'h2' }, 'G0 X2', 5000)).toEqual(fresh);
    // A sheet after a hole pattern and the other way round.
    expect(nextStamps(loaded({ origin: holes }), SHEET, 'G0 X2', 5000)).toEqual(fresh);
    expect(nextStamps(loaded(), holes, 'G0 X2', 5000)).toEqual(fresh);
    // The same pattern again keeps everything.
    expect(nextStamps(loaded({ origin: holes }), holes, 'G0 X1', 5000)).toBe(done);
  });

  it('starts fresh after the job was started: the next one is a new plate; the same job keeps its preview', () => {
    const started = loaded({ stamps: { ...done, started: true } });
    expect(nextStamps(started, SHEET, 'G0 X1', 5000)).toEqual({ ...fresh, previewSeen: done.previewSeen });
    expect(nextStamps(started, SHEET, 'G0 X2', 5000)).toEqual(fresh);
  });

  it('starts fresh between a file and the sheet', () => {
    expect(nextStamps(loaded({ origin: FILE }), SHEET, 'G0 X2', 5000)).toEqual(fresh);
    expect(nextStamps(loaded(), FILE, 'G0 X2', 5000)).toEqual(fresh);
    expect(nextStamps(loaded({ origin: FILE }), SHEET, 'G0 X1', 5000)).toEqual(fresh);
  });
});

describe('planSummary', () => {
  it('reads pierces, length and time the way the job tab and the preview do', () => {
    const p = readProgram(PLATE_WITH_HOLE);
    const s = planSummary(PLATE_WITH_HOLE);
    expect(s.pierces).toBe(2);
    expect(s.duration).toBe(p.duration);
    // A 50 mm square and a hole of 5 mm radius.
    expect(s.length).toBe(((200 + 2 * Math.PI * 5 + 2) / 1000).toFixed(2).replace('.', ','));
  });
});

describe('sheetSubtitle', () => {
  it('names material, parts and time', () => {
    expect(sheetSubtitle('Baustahl', 3, 8, { pierces: 30, length: '4,10', duration: 192 })).toBe('Baustahl 3 mm · 8 Teile · ca. 3:12 min');
    expect(sheetSubtitle('Edelstahl', 1.5, 1, null)).toBe('Edelstahl 1,5 mm · 1 Teil');
  });
});

describe('takeReason', () => {
  const ok = { busy: false, blocker: null, planError: null, needsAck: false };
  it('never replaces a running job, then names the first thing in the way', () => {
    expect(takeReason(ok)).toBeNull();
    expect(takeReason({ ...ok, busy: true, blocker: 'Noch keine Teile auf der Tafel' })).toBe('An der Maschine läuft gerade ein Job');
    expect(takeReason({ ...ok, blocker: 'Material und Dicke wählen', needsAck: true })).toBe('Material und Dicke wählen');
    expect(takeReason({ ...ok, planError: 'Kontur offen' })).toBe('Kontur offen');
    expect(takeReason({ ...ok, needsAck: true })).toBe('Hinweise erst bestätigen');
  });
});

describe('in English', () => {
  afterEach(() => {
    locale.lang = 'de';
  });

  it('writes the sheet line and the question with a decimal point', () => {
    locale.lang = 'en';
    expect(sheetSubtitle('Mild steel', 1.5, 8, { pierces: 30, length: '4.10', duration: 192 })).toBe('Mild steel 1.5 mm · 8 parts · approx. 3:12 min');
    expect(planSummary(PLATE_WITH_HOLE).length).toMatch(/^0\.\d\d$/);
    const cur: TakeState = { origin: { kind: 'file' }, name: 'a.nc', text: '', resumedAt: 2, stopAt: null };
    expect(takeStep(cur, 'k', 'x')).toEqual({ kind: 'ask', question: 'Discard the resume from contour 2 and load the sheet?' });
  });
});
