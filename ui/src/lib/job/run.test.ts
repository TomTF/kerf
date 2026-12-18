import { afterEach, describe, expect, it } from 'vitest';
import { locale } from '../i18n/i18n.svelte';
import { PLATE_WITH_HOLE } from './fixtures';
import { readProgram } from './program';
import {
  adoptedNote,
  alarmStepsText,
  blockLine,
  blockText,
  resumeBlock,
  barText,
  contourText,
  endWord,
  lineEnds,
  openContour,
  endText,
  remainingSeconds,
  runOutcome,
  sideRun,
  endReason,
  runProgress,
  SD_PERCENT_STEP,
  sdLinesDone,
  timeAtLine,
  type OutcomeFacts,
  type RunNote,
} from './run';
import { sendableLines } from './program';
import { restFrom } from './transform';

// PLATE_WITH_HOLE: hole M3 line 10, M5 line 16; outline M3 line 23, M5 line 32; 35 lines.
const p = readProgram(PLATE_WITH_HOLE);
const rest = restFrom(PLATE_WITH_HOLE, p, 1, null);
if (typeof rest === 'string') throw new Error(rest);
const restProgram = readProgram(rest.text);
/** Line of the rest job's torch-off. */
const restOff = restProgram.marks.find((m) => m.kind === 'torchOff')!.line;

describe('openContour', () => {
  it('is the first contour whose torch-off was not accepted yet', () => {
    expect(openContour(p, 0)).toBe(0);
    expect(openContour(p, 10)).toBe(0);
    expect(openContour(p, 15)).toBe(0);
    // M5 waits for the planner: once accepted, the hole is cut.
    expect(openContour(p, 16)).toBe(1);
    expect(openContour(p, 20)).toBe(1);
    expect(openContour(p, 31)).toBe(1);
    expect(openContour(p, 32)).toBe(2);
    expect(openContour(p, 35)).toBe(2);
  });

  it('closes a contour at a motion line that carries the M5', () => {
    // The torch goes off before the motion of the same block.
    const q = readProgram('G0 X0 Y0\nG38.2 Z-5 F500\nM3\nG1 X10 F1000\nG1 X20 M5\nG0 X30\nG38.2 Z-5 F500\nM3\nG1 X40\nM5');
    expect(openContour(q, 4)).toBe(0);
    expect(openContour(q, 5)).toBe(1);
  });

  it('keeps a contour open whose torch never goes off', () => {
    const q = readProgram('G0 X0 Y0\nM3\nG1 X10 F1000\n');
    expect(openContour(q, 3)).toBe(0);
  });
});

describe('time', () => {
  it('follows the accepted line up to the whole duration', () => {
    expect(timeAtLine(p, 0)).toBe(0);
    expect(timeAtLine(p, 16)).toBeGreaterThan(0);
    expect(timeAtLine(p, 16)).toBeLessThan(timeAtLine(p, 30));
    expect(timeAtLine(p, 35)).toBeCloseTo(p.duration);
  });

  it('stretches cut and travel moves with the feed override, not rapids and dwells', () => {
    expect(remainingSeconds(p, 0, 100)).toBeCloseTo(p.duration);
    const fed = p.moves.filter((m) => m.kind !== 'rapid').reduce((s, m) => s + (m.t1 - m.t0), 0);
    expect(remainingSeconds(p, 0, 50)).toBeCloseTo(p.duration + fed);
    expect(remainingSeconds(p, 0, 200)).toBeCloseTo(p.duration - fed / 2);
    expect(remainingSeconds(p, p.duration, 100)).toBe(0);
    expect(remainingSeconds(p, p.duration + 5, 10)).toBe(0);
  });

  it('counts only the rest of a move cut halfway', () => {
    const mv = p.moves.find((m) => m.kind === 'cut' && m.t1 - m.t0 > 1)!;
    const mid = (mv.t0 + mv.t1) / 2;
    const after = p.moves.filter((m) => m.kind !== 'rapid' && m.t0 >= mv.t1).reduce((s, m) => s + (m.t1 - m.t0), 0);
    const fed = after + (mv.t1 - mid);
    expect(remainingSeconds(p, mid, 50)).toBeCloseTo(p.duration - mid + fed);
  });
});

describe('runProgress', () => {
  it('counts the contour, the share and the time left', () => {
    const r = runProgress({ program: p, full: null, resumedAt: 0, line: 20, feedPct: 100 });
    expect(r).toMatchObject({ contour: 2, total: 2 });
    expect(r.percent).toBe(Math.floor((100 * timeAtLine(p, 20)) / p.duration));
    expect(r.remaining).toBeCloseTo(p.duration - timeAtLine(p, 20));
    expect(runProgress({ program: p, full: null, resumedAt: 0, line: 0, feedPct: 100 })).toMatchObject({ contour: 1, percent: 0 });
  });

  it('stays below 100 % and at the last contour until the end is reported', () => {
    const r = runProgress({ program: p, full: null, resumedAt: 0, line: 35, feedPct: 100 });
    expect(r).toMatchObject({ contour: 2, total: 2, percent: 99, remaining: 0 });
  });

  it('counts a rest job in the whole job', () => {
    const r = runProgress({ program: restProgram, full: p, resumedAt: 2, line: 0, feedPct: 100 });
    expect(r).toMatchObject({ contour: 2, total: 2 });
    // The hole before it counts as done.
    expect(r.percent).toBeGreaterThan(0);
  });

  it('reads as one line for the status bar', () => {
    expect(barText({ contour: 7, total: 12, percent: 45, remaining: 80 })).toBe('Job 45 % · Kontur 7/12 · noch 1:20');
    expect(barText({ contour: 0, total: 0, percent: 3, remaining: 5 })).toBe('Job 3 % · noch 0:05');
    expect(contourText({ contour: 7, total: 12, percent: 45, remaining: 80 })).toBe('Kontur 7 von 12');
  });
});

describe('runOutcome', () => {
  const base: OutcomeFacts = { end: 'cancelled', note: { kind: 'cancelled' }, program: p, full: null, resumedAt: 0, line: 20, alarm: false, homed: true };

  it('offers to go on from the contour the stop hit', () => {
    expect(runOutcome(base)).toEqual({
      kind: 'stopped',
      title: 'Gestoppt in Kontur 2 von 2',
      reason: null,
      resume: { index: 1, number: 2 },
      alarmSteps: false,
      linkLost: false,
    });
    // Stopped before the hole's torch-off: the hole is not cut completely.
    expect(runOutcome({ ...base, line: 14 })?.resume).toEqual({ index: 0, number: 1 });
  });

  it('names the alarm and lists what to do after it', () => {
    const alarm = { ...base, end: 'alarm', note: { kind: 'alarm', code: 1 }, line: 12, homed: false } as const;
    expect(runOutcome(alarm)).toMatchObject({ kind: 'aborted', title: 'Abgebrochen in Kontur 1 von 2', reason: 'Endschalter ausgelöst', alarmSteps: true });
    // Homed again: the steps are done.
    expect(runOutcome({ ...alarm, homed: true })?.alarmSteps).toBe(false);
    // A stop that left the controller in alarm needs the same steps.
    expect(runOutcome({ ...base, alarm: true })?.alarmSteps).toBe(true);
    expect(runOutcome(base)?.alarmSteps).toBe(false);
  });

  it('counts a stopped rest job in the whole job', () => {
    const o = runOutcome({ ...base, program: restProgram, full: p, resumedAt: 2, line: restOff - 1 });
    expect(o).toMatchObject({ title: 'Gestoppt in Kontur 2 von 2', resume: { index: 0, number: 2 } });
  });

  it('has nothing to resume when all contours are cut or the job never started', () => {
    expect(runOutcome({ ...base, line: 33 })).toMatchObject({ title: 'Gestoppt nach der letzten Kontur', resume: null });
    expect(runOutcome({ ...base, end: 'refused', note: { kind: 'refused', error: 'SD-Karte nicht beschreibbar' } })).toMatchObject({
      kind: 'aborted',
      title: 'Nicht gestartet',
      reason: 'SD-Karte nicht beschreibbar',
      resume: null,
    });
  });

  it('says done, and nothing while a detached job may still cut', () => {
    expect(runOutcome({ ...base, end: 'done', note: { kind: 'done' }, line: 35 })).toEqual({
      kind: 'done',
      title: 'Fertig',
      reason: '2 Konturen geschnitten',
      resume: null,
      alarmSteps: false,
      linkLost: false,
    });
    expect(runOutcome({ ...base, end: 'detached' })).toBeNull();
    // Done while the link was down: the controller's words, not a count Kerf did not see.
    const seen = 'Job auf der Steuerung beendet. Was während der Unterbrechung geschah, hat Kerf nicht gesehen.';
    expect(runOutcome({ ...base, end: 'done', note: { kind: 'detachedEnd', how: 'done', pct: 100 } })?.reason).toBe(seen);
  });

  it('has one word for the status bar', () => {
    expect(['done', 'stopped', 'aborted'].map((k) => endWord(k as 'done'))).toEqual(['Fertig', 'Gestoppt', 'Abgebrochen']);
  });
});

describe('rejected line', () => {
  const rejectedText = (f: { line: number; code: number; exact: boolean; step?: number }) => endText({ kind: 'rejected', ...f });

  it('names the line of the opened file for a streamed job', () => {
    expect(rejectedText({ line: 27, code: 20, exact: true })).toBe('Abgebrochen: Zeile 27 abgelehnt (error:20 – G-Code wird nicht unterstützt)');
  });

  it('says so when the line was one Kerf put before the job', () => {
    expect(rejectedText({ line: 0, code: 22, exact: true })).toBe('Abgebrochen: Vorbereitung vor dem Job abgelehnt (error:22 – Vorschub fehlt (F-Wert angeben))');
  });

  it('does not claim a line for an SD job, which only knows the lines done before', () => {
    expect(rejectedText({ line: 12, code: 22, exact: false })).toBe('Abgebrochen: Zeile 12 oder eine spätere abgelehnt (error:22 – Vorschub fehlt (F-Wert angeben))');
    expect(rejectedText({ line: 0, code: 9, exact: false })).toBe('Abgebrochen: Job gleich am Anfang abgelehnt (error:9 – Gesperrt – erst entsperren oder Referenzfahrt)');
  });

  it('counts the commands of an outline run or probe test', () => {
    expect(rejectedText({ line: 0, code: 15, exact: true, step: 3 })).toBe('Abgebrochen: Befehl 3 abgelehnt (error:15 – Ziel liegt außerhalb des Verfahrwegs)');
  });
});

describe('lineEnds', () => {
  it('counts UTF-8 bytes like the controller reading the file, plus the line break', () => {
    expect(lineEnds(['G0 X1', 'M5'])).toEqual([6, 9]);
    // "ü" is two bytes on the SD card.
    expect(lineEnds(['G0 X1 (ü)', 'M5'])).toEqual([11, 14]);
    expect(lineEnds([])).toEqual([]);
  });
});

/**
 * The same table as kerf-fluidnc `job.rs` (tests `HOLE`, `sd_lines_done`): both sides turn the SD
 * percentage into lines and must agree, or a resume after a dropped link starts elsewhere.
 */
describe('sdLinesDone like kerf-fluidnc', () => {
  const HOLE = [
    'G90 G21 G17 G94 G54',
    'G0 X25 Y20',
    'M3 S1000',
    'G4 P0.5',
    'G1 Z1.5 F500',
    'G2 X25 Y20 I0 J5 F2500',
    'M5',
    'G0 Z15',
    'G0 X-2 Y0',
    'M3 S1000',
    'G1 X50 Y0 F2500',
    'M5',
  ];
  const M5 = 6;
  const ends = lineEnds(HOLE);
  const size = ends.at(-1)!;
  const reported = (bytes: number) => Math.ceil((bytes / size) * 10_000) / 100;

  it('the M5 counts only once the next line was read', () => {
    expect(sdLinesDone(ends, reported(ends[M5]!))).toBeLessThanOrEqual(M5);
    expect(sdLinesDone(ends, reported(ends[M5]! + 2))).toBeLessThanOrEqual(M5);
    expect(sdLinesDone(ends, reported(ends[M5 + 1]!) + SD_PERCENT_STEP)).toBe(M5 + 1);
  });

  it('never counts more than was read; at 100 % and beyond the last two lines may still run', () => {
    for (let bytes = 0; bytes <= size; bytes++) {
      const read = ends.filter((e) => e <= bytes).length;
      expect(sdLinesDone(ends, reported(bytes))).toBeLessThan(Math.max(read, 1));
    }
    expect(sdLinesDone(ends, 0)).toBe(0);
    expect(sdLinesDone(ends, 100)).toBe(HOLE.length - 2);
    expect(sdLinesDone(ends, 150)).toBe(HOLE.length - 2);
    expect(sdLinesDone(ends, -5)).toBe(0);
  });

  it('gives these counts (the same in job.rs)', () => {
    // Percent → lines surely done, for the 132-byte file above; pairs sit on both sides of a line end.
    const table: [number, number][] = [
      [0, 0],
      [10, 0],
      [23.49, 0],
      [23.5, 1],
      [30.31, 1],
      [30.32, 2],
      [50, 4],
      [63.64, 4],
      [63.65, 5],
      [65.91, 5],
      [65.92, 6],
      [75, 7],
      [97.73, 9],
      [97.74, 10],
      [100, 10],
    ];
    expect(size).toBe(132);
    expect(table.map(([pct]) => [pct, sdLinesDone(ends, pct)])).toEqual(table);
  });
});

describe('sdLinesDone', () => {
  // A small hole whose moves all fit in the planner: its M5 waits until the whole hole is cut.
  const lines = sendableLines(PLATE_WITH_HOLE);
  let at = 0;
  const ends = lines.map((l) => (at += l.length + 1));
  const m5 = lines.indexOf('M5');
  /** Percent FluidNC reports once `bytes` are read, rounded up to its two decimals. */
  const reported = (bytes: number) => Math.ceil((bytes / at) * 10_000) / 100;

  it('counts the M5 only once the line after it was read', () => {
    expect(sdLinesDone(ends, reported(ends[m5]!))).toBeLessThanOrEqual(m5);
    expect(sdLinesDone(ends, reported(ends[m5]! + 2))).toBeLessThanOrEqual(m5);
    expect(sdLinesDone(ends, reported(ends[m5 + 1]!) + SD_PERCENT_STEP)).toBe(m5 + 1);
  });

  it('never counts a line that may still run, so a resume never skips the rest of a contour', () => {
    for (let bytes = 0; bytes <= at; bytes++) {
      const read = ends.filter((e) => e <= bytes).length;
      expect(sdLinesDone(ends, reported(bytes))).toBeLessThan(Math.max(read, 1));
    }
    expect(sdLinesDone(ends, 0)).toBe(0);
    expect(sdLinesDone([], 50)).toBe(0);
  });

  it('keeps the hole open while its M5 waits', () => {
    // Sent lines start with the preamble; here the file lines map 1:1 to the hole's program.
    const p2 = readProgram(lines.join('\n'));
    expect(openContour(p2, sdLinesDone(ends, reported(ends[m5]!)))).toBe(0);
    expect(openContour(p2, sdLinesDone(ends, reported(ends[m5 + 1]!) + SD_PERCENT_STEP))).toBe(1);
  });
});

describe('endReason', () => {
  it('is the end text without its "Abgebrochen:"', () => {
    expect(endText({ kind: 'alarm', code: 5 })).toBe('Abgebrochen: Antasten: kein Blech gefunden');
    expect(endReason({ kind: 'alarm', code: 5 })).toBe('Antasten: kein Blech gefunden');
    expect(endReason({ kind: 'cancelled' })).toBe('Gestoppt');
    expect(endReason({ kind: 'lost', reason: 'Steuerung antwortet nicht' })).toBe('Steuerung antwortet nicht');
    expect(endText({ kind: 'disconnected' })).toBe('Abgebrochen: Verbindung getrennt');
    expect(endText({ kind: 'refused', error: 'Error: SD-Karte nicht beschreibbar' })).toBe('Error: SD-Karte nicht beschreibbar');
  });

  it('has a text for every end Kerf keeps, none of them parsed back', () => {
    const notes: RunNote[] = [
      { kind: 'done' },
      { kind: 'detached', reason: 'WLAN weg' },
      { kind: 'dropped' },
      { kind: 'stoppedOnDisconnect' },
      { kind: 'detachedEnd', how: 'lost', pct: 59.6 },
      { kind: 'adopted' },
      { kind: 'adoptedEnd', how: 'link' },
    ];
    expect(notes.map(endText)).toEqual([
      'Fertig',
      'Verbindung unterbrochen (WLAN weg). Der Job läuft auf der Steuerung weiter.',
      'Verbindung unterbrochen. Der Job läuft auf der Steuerung weiter; Kerf verbindet sich neu.',
      'Beim Trennen angehalten. Die Maschine braucht eine Referenzfahrt.',
      'Job während der Unterbrechung beendet oder abgebrochen (zuletzt 60 % gelesen). Werkstück prüfen.',
      'Ein Job läuft (von vorher)',
      'Der Job von vorher wurde mit der Verbindung beendet. Werkstück prüfen.',
    ]);
  });
});

describe('in English', () => {
  afterEach(() => {
    locale.lang = 'de';
  });

  it('says how a run ended, from the same facts', () => {
    locale.lang = 'en';
    expect(endText({ kind: 'rejected', line: 27, code: 20, exact: true })).toBe('Aborted: Line 27 rejected (error:20 – G-code not supported)');
    expect(endText({ kind: 'cancelled' })).toBe('Stopped');
    const o = runOutcome({ end: 'cancelled', note: { kind: 'cancelled' }, program: p, full: null, resumedAt: 0, line: 20, alarm: false, homed: true });
    expect(o).toMatchObject({ title: 'Stopped at contour 2 of 2', reason: null });
    expect(runOutcome({ end: 'done', note: { kind: 'done' }, program: p, full: null, resumedAt: 0, line: 35, alarm: false, homed: true })?.reason).toBe('2 contours cut');
    expect(contourText({ contour: 7, total: 12, percent: 45, remaining: 80 })).toBe('Contour 7 of 12');
    expect(alarmStepsText('alarm')).toBe('Work zero kept\u00a0· Do not move the sheet');
    expect(sideRun({ kind: 'job', running: true, task: null, via: 'sd', fileLine: 0, note: null, detachedPct: null })?.text).toBe('Running from the SD card · read up to line –');
  });

  it('switches a kept end with the language', () => {
    const note: RunNote = { kind: 'alarm', code: 1 };
    expect(endText(note)).toBe('Abgebrochen: Endschalter ausgelöst');
    locale.lang = 'en';
    expect(endText(note)).toBe('Aborted: Limit switch triggered');
  });
});

describe('run line beside the run display', () => {
  const base = { kind: 'frame' as const, running: true, task: 'Umriss läuft', via: 'stream' as const, fileLine: 4, note: null, detachedPct: null };

  it('names an outline run or a probe while it runs, without a progress bar, and leaves nothing behind', () => {
    expect(sideRun(base)).toEqual({ text: 'Umriss läuft', bar: false });
    expect(sideRun({ ...base, kind: 'sequence', task: 'Z wird angetastet …' })).toEqual({ text: 'Z wird angetastet …', bar: false });
    // Its end is a notice; a job's result from before is not its own.
    expect(sideRun({ ...base, running: false })).toBeNull();
    expect(sideRun({ ...base, kind: 'sequence', running: false, note: { kind: 'cancelled' } })).toBeNull();
  });

  it('shows a job with its progress and its end', () => {
    expect(sideRun({ ...base, kind: 'job', task: null })).toEqual({ text: 'Läuft · gesendet bis Zeile 4', bar: true });
    expect(sideRun({ ...base, kind: 'job', running: false })).toBeNull();
    expect(sideRun({ ...base, kind: 'job', via: 'sd', fileLine: 0 })).toEqual({ text: 'Läuft von der SD-Karte · gelesen bis Zeile –', bar: true });
    expect(sideRun({ ...base, kind: 'job', running: false, note: { kind: 'done' }, detachedPct: 99.6 })).toEqual({ text: 'Fertig · 100 % der Datei gelesen', bar: true });
  });
});

describe('a job taken over after a reload', () => {
  it('says what Kerf knows of it and how to stop it', () => {
    expect(adoptedNote('sd', 41.6)).toBe('Von der SD-Karte, 42 % der Datei gelesen. Anhalten: Stopp in der Statusleiste.');
    expect(adoptedNote('sd', null)).toBe('Von der SD-Karte. Anhalten: Stopp in der Statusleiste.');
    expect(adoptedNote('stream', null)).toBe('Kerf sendet ihn weiter, zeigt aber keinen Fortschritt. Anhalten: Stopp in der Statusleiste.');
  });
});

describe('resume after a stop', () => {
  it('is locked without a link or in an alarm, and says why once', () => {
    expect(resumeBlock({ connected: false, alarm: false })).toBe('offline');
    expect(resumeBlock({ connected: true, alarm: true })).toBe('alarm');
    expect(resumeBlock({ connected: true, alarm: false })).toBeNull();
    expect(blockText('offline')).toBe('Nicht verbunden');
    expect(blockText('alarm')).toBe('Erst Referenzfahrt');
    expect(alarmStepsText('alarm')).toBe('Nullpunkt bleibt\u00a0· Blech nicht verschieben');
    expect(alarmStepsText(null)).toBe('Referenzfahrt nötig\u00a0· Nullpunkt bleibt\u00a0· Blech nicht verschieben');
  });
});

describe('reason at a locked resume button', () => {
  const ended = (note: RunNote) =>
    runOutcome({ end: 'lost', note, program: p, full: null, resumedAt: 0, line: 20, alarm: false, homed: true })!;

  it('is said once: not again below "Verbindung getrennt"', () => {
    expect(blockLine('offline', ended({ kind: 'disconnected' }))).toBeNull();
    // The backend's end reason, in either language (set_language).
    expect(blockLine('offline', ended({ kind: 'lost', reason: 'Verbindung getrennt' }))).toBeNull();
    expect(blockLine('offline', ended({ kind: 'lost', reason: 'Connection lost' }))).toBeNull();
    expect(blockLine('offline', ended({ kind: 'cancelled' }))).toBe('Nicht verbunden');
    expect(blockLine('alarm', ended({ kind: 'alarm', code: 1 }))).toBe('Erst Referenzfahrt');
    expect(blockLine(null, ended({ kind: 'disconnected' }))).toBeNull();
  });
});
