import { afterEach, describe, expect, it } from 'vitest';
import type { CutParams } from './cam/types';
import {
  FEED_FULL,
  feedButtons,
  feedHint,
  feedSince,
  feedStep,
  finishTitle,
  jobCut,
  overrideSteps,
  pauseTorch,
  scaledFeed,
  tableEntry,
  torchLine,
} from './finish';
import { locale } from './i18n/i18n.svelte';

afterEach(() => {
  locale.lang = 'de';
});

const entry = (material: string, thickness: number, torch = 'Maschinenbrenner'): CutParams => ({
  torch,
  cartridge: 'Standard',
  material,
  thickness,
  current: 45,
  feed: 2540,
  pierceHeight: 3.8,
  pierceDelay: 0.4,
  cutHeight: 1.5,
  kerf: 1.5,
  volts: 127,
  checked: false,
});
const TABLE = [entry('Baustahl', 3), entry('Baustahl', 1.5), entry('Edelstahl', 3), entry('Baustahl', 3, 'Handbrenner')];

/** The head of a job kerf-cam made (gcode.rs), German and English. */
const HEAD_DE = `%
(THC-Soll: 127 V)
(Zuendungen: 27, Schnittlaenge: 3912 mm, Zeit ca. 3:15)
(Kerf: Kerf Baustahl 3 mm)
(Material: Baustahl 1,5 mm, 45 A, Maschinenbrenner, Richtwerte)
(Teile: 8, Fuge 1,5 mm)
(Vorschub 2540 mm/min, Zuendhoehe 3,8 mm, Schnitthoehe 1,5 mm, Einstechzeit 0,4 s)
G90 G21`;
const HEAD_EN = `%
(THC target: 127 V)
(Material: Baustahl 3 mm, 45 A, Maschinenbrenner)
(Feed 2540 mm/min, pierce height 3.8 mm, cut height 1.5 mm, pierce delay 0.4 s)
G90 G21`;

describe('the feed override of a run', () => {
  it('remembers the contour of the last change, and forgets it back at 100 %', () => {
    let r = feedStep(FEED_FULL, 100, 1);
    expect(r).toBe(FEED_FULL);
    r = feedStep(r, 90, 4);
    expect(r).toEqual({ pct: 90, since: 4 });
    // The same value again (every report carries it) keeps the contour.
    expect(feedStep(r, 90, 9)).toBe(r);
    r = feedStep(r, 80, 9);
    expect(r).toEqual({ pct: 80, since: 9 });
    expect(feedStep(r, 100, 12)).toEqual(FEED_FULL);
    // Off 100 % before the first contour counts from the first.
    expect(feedStep(FEED_FULL, 90, 0)).toEqual({ pct: 90, since: 1 });
  });

  it('says since when, in both languages', () => {
    expect(feedSince({ pct: 90, since: 4 })).toBe('ab Kontur 4');
    expect(feedSince(FEED_FULL)).toBe('wie im Job');
    locale.lang = 'en';
    expect(feedSince({ pct: 90, since: 4 })).toBe('from contour 4');
  });

  it('offers −10, 100 % and +10 within 10 … 200 %', () => {
    expect(feedButtons(100)).toEqual({ minus: true, reset: false, plus: true });
    expect(feedButtons(10)).toEqual({ minus: false, reset: true, plus: true });
    expect(feedButtons(200)).toEqual({ minus: true, reset: true, plus: false });
  });
});

describe('the torch in a pause', () => {
  const thc = (arcOk: boolean, enable: boolean, code: number) => ({ connected: true, stale: false, status: { arcOk, enable, code } });

  it('burns while the THC sees the arc (a feed hold alone does not switch the plasma off)', () => {
    expect(pauseTorch(thc(true, true, 3))).toBe('on');
    // Seen as the arc, whatever the THC state says.
    expect(pauseTorch(thc(true, false, 0))).toBe('on');
  });

  it('is off only with no arc, the enable off and the THC off', () => {
    expect(pauseTorch(thc(false, false, 0))).toBe('off');
  });

  it('is switched on without an arc during the pierce, or while the THC is not off', () => {
    // Paused while waiting for the arc or piercing: it may still fire.
    expect(pauseTorch(thc(false, true, 1))).toBe('enabled');
    expect(pauseTorch(thc(false, true, 2))).toBe('enabled');
    // Enable off, the THC still retracting: not yet off.
    expect(pauseTorch(thc(false, false, 5))).toBe('enabled');
    // Enable on with the THC off (a latched fault).
    expect(pauseTorch(thc(false, true, 0))).toBe('enabled');
  });

  it('is unknown without a fresh report', () => {
    expect(pauseTorch({ ...thc(false, false, 0), stale: true })).toBe('unknown');
    expect(pauseTorch({ connected: false, stale: false, status: null })).toBe('unknown');
    expect(pauseTorch({ connected: true, stale: false, status: null })).toBe('unknown');
  });
});

describe('the torch after the run', () => {
  it('stands over the corner, or so far from it, at a height', () => {
    expect(torchLine({ x: 0.2, y: -0.3, z: 15 })).toBe('Brenner steht über der Ecke links vorne, Höhe 15 mm.');
    expect(torchLine({ x: 120.04, y: 40, z: 15.25 })).toBe('Brenner steht bei X 120 · Y 40 mm von der Ecke, Höhe 15,3 mm.');
    expect(torchLine(null)).toBeNull();
    locale.lang = 'en';
    expect(torchLine({ x: 0, y: 0, z: 15 })).toBe('Torch is over the front left corner, height 15 mm.');
  });
});

describe('the end of a run', () => {
  it('says how many contours in how long', () => {
    expect(finishTitle(27, 192_000)).toBe('27 Konturen in 3:12 min');
    expect(finishTitle(1, 59_600)).toBe('1 Kontur in 1:00 min');
    // A hole pattern counts holes.
    expect(finishTitle(4, 19_000, true)).toBe('4 Löcher in 0:19 min');
    expect(finishTitle(1, null, true)).toBe('1 Loch geschnitten');
    // Without the start (Kerf did not see it) only the contours.
    expect(finishTitle(27, null)).toBe('27 Konturen geschnitten');
    locale.lang = 'en';
    expect(finishTitle(27, 192_000)).toBe('27 contours in 3:12 min');
  });
});

describe('the feed a run cut with', () => {
  it('reads the cut data from the head of a Kerf job, in either language', () => {
    expect(jobCut(HEAD_DE)).toEqual({ material: 'Baustahl', thickness: 1.5, torch: 'Maschinenbrenner', cartridge: 'Standard', feed: 2540 });
    expect(jobCut(HEAD_EN)).toEqual({ material: 'Baustahl', thickness: 3, torch: 'Maschinenbrenner', cartridge: 'Standard', feed: 2540 });
    expect(jobCut('G0 X0\nM3 S1000\n')).toBeNull();
  });

  it('reads the cartridge from the head and takes its table entry', () => {
    const head = (s: string) => `%\n(THC target: 90 V)\n(Pierces: 1, cut length: 40 mm, time approx. 0:05)\n(Kerf: x)\n${s}\n(Feed 8900 mm/min, F)\n`;
    expect(jobCut(head('(Material: Baustahl 1 mm, 40 A, Maschinenbrenner, FineCut)'))).toMatchObject({ torch: 'Maschinenbrenner', cartridge: 'FineCut', thickness: 1 });
    expect(jobCut(head('(Material: Edelstahl 0,5 mm, 30 A, Maschinenbrenner, FineCut langsam, Richtwerte)'))).toMatchObject({ cartridge: 'FineCut langsam', thickness: 0.5 });
    expect(jobCut(head('(Material: Baustahl 3 mm, 45 A, Maschinenbrenner, Richtwerte)'))).toMatchObject({ torch: 'Maschinenbrenner', cartridge: 'Standard' });
    const fine = { ...entry('Baustahl', 1), cartridge: 'FineCut' };
    const table = [entry('Baustahl', 1), fine];
    expect(tableEntry(table, { material: 'Baustahl', thickness: 1, torch: 'Maschinenbrenner', cartridge: 'FineCut', feed: 1 })).toBe(fine);
    expect(tableEntry(table, { material: 'Baustahl', thickness: 1, torch: 'Maschinenbrenner', cartridge: 'Standard', feed: 1 })).toBe(table[0]);
  });

  it('finds the table entry by torch, material and thickness', () => {
    expect(tableEntry(TABLE, { material: 'Baustahl', thickness: 1.5, torch: 'Maschinenbrenner', cartridge: 'Standard', feed: 2540 })).toBe(TABLE[1]);
    expect(tableEntry(TABLE, { material: 'Baustahl', thickness: 3, torch: 'Handbrenner', cartridge: 'Standard', feed: 2540 })).toBe(TABLE[3]);
    expect(tableEntry(TABLE, { material: 'Kupfer', thickness: 3, torch: 'Maschinenbrenner', cartridge: 'Standard', feed: 2540 })).toBeNull();
    // The head spells umlauts out: a table name with one still matches.
    expect(tableEntry([entry('Messing hart, gewälzt', 2)], { material: 'Messing hart, gewaelzt', thickness: 2, torch: 'Maschinenbrenner', cartridge: 'Standard', feed: 1 })).not.toBeNull();
  });

  it('scales the feed by the override, whole mm/min within the limits of the cut data', () => {
    expect(scaledFeed(2540, 90)).toBe(2286);
    expect(scaledFeed(2540, 110)).toBe(2794);
    expect(scaledFeed(300, 10)).toBe(50);
  });

  it('offers it for the material only off 100 %, and says from which contour', () => {
    const cut = jobCut(HEAD_EN);
    expect(feedHint({ feed: FEED_FULL, written: false, cut, table: TABLE })).toBeNull();
    expect(feedHint({ feed: { pct: 90, since: 1 }, written: false, cut, table: TABLE })).toEqual({
      pct: 90,
      since: null,
      feed: 2286,
      cut,
      entry: TABLE[0],
      written: false,
    });
    // Changed in contour 7: the run before it was at 100 %.
    expect(feedHint({ feed: { pct: 90, since: 7 }, written: true, cut, table: TABLE })).toMatchObject({ since: 7, written: true });
    // A file from elsewhere, and a Kerf job whose entry is gone: the line stays, without a value to take.
    expect(feedHint({ feed: { pct: 90, since: 1 }, written: false, cut: null, table: TABLE })).toMatchObject({ feed: null, cut: null, entry: null });
    expect(feedHint({ feed: { pct: 90, since: 1 }, written: false, cut, table: [] })).toMatchObject({ feed: null, cut, entry: null });
  });

  it('puts the override back in steps the controller knows', () => {
    expect(overrideSteps(90)).toEqual(['feedReset', 'feedMinus10']);
    expect(overrideSteps(120)).toEqual(['feedReset', 'feedPlus10', 'feedPlus10']);
    expect(overrideSteps(100)).toEqual(['feedReset']);
  });
});
