import { describe, expect, it } from 'vitest';
import { nextStamps, planSummary, replaceNeedsConfirm, sheetMatch, sheetSubtitle, takeReason, type JobStamps, type LoadedJob } from './sheet-job';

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

describe('replaceNeedsConfirm', () => {
  it('asks only before replacing a job from a file', () => {
    expect(replaceNeedsConfirm(null)).toBe(false);
    expect(replaceNeedsConfirm(SHEET)).toBe(false);
    expect(replaceNeedsConfirm(FILE)).toBe(true);
  });
});

describe('nextStamps', () => {
  const done: JobStamps = { loadedAt: 1000, previewSeen: true, framedAt: 2000, started: false };
  const loaded = (over: Partial<LoadedJob> = {}): LoadedJob => ({ origin: SHEET, text: 'G0 X1', stamps: done, ...over });
  const fresh = { loadedAt: 5000, previewSeen: false, framedAt: null, started: false };

  it('starts fresh without a job before', () => {
    expect(nextStamps(null, SHEET, 'G0 X1', 5000)).toEqual(fresh);
  });

  it('keeps everything for the same program', () => {
    expect(nextStamps(loaded(), { kind: 'sheet', key: 'other' }, 'G0 X1', 5000)).toBe(done);
  });

  it('keeps only the load time for a newer state of the same sheet', () => {
    expect(nextStamps(loaded(), { kind: 'sheet', key: 'new' }, 'G0 X2', 5000)).toEqual({ ...fresh, loadedAt: 1000 });
  });

  it('starts fresh after the job was started: the next one is a new plate', () => {
    const started = loaded({ stamps: { ...done, started: true } });
    expect(nextStamps(started, SHEET, 'G0 X1', 5000)).toEqual(fresh);
    expect(nextStamps(started, SHEET, 'G0 X2', 5000)).toEqual(fresh);
  });

  it('starts fresh between a file and the sheet', () => {
    expect(nextStamps(loaded({ origin: FILE }), SHEET, 'G0 X2', 5000)).toEqual(fresh);
    expect(nextStamps(loaded(), FILE, 'G0 X2', 5000)).toEqual(fresh);
    expect(nextStamps(loaded({ origin: FILE }), SHEET, 'G0 X1', 5000)).toEqual(fresh);
  });
});

describe('planSummary', () => {
  it('reads the head line of a Kerf program', () => {
    const g = '%\n(Kerf Baustahl 3 mm)\n(Zündungen: 7, Schnittlänge: 1234.5 mm, Zeit ca. 2:05)\nG90\n';
    expect(planSummary(g)).toEqual({ pierces: 7, length: '1,23', time: '2:05' });
    expect(planSummary('G90\nG0 X0\n')).toBeNull();
  });
});

describe('sheetSubtitle', () => {
  it('names material, parts and time', () => {
    expect(sheetSubtitle('Baustahl', 3, 8, { pierces: 30, length: '4,10', time: '3:12' })).toBe('Baustahl 3 mm · 8 Teile · ca. 3:12 min');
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
