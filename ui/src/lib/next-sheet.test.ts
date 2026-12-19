import { afterEach, describe, expect, it } from 'vitest';
import { locale } from './i18n/i18n.svelte';
import { zeroState, zeroZSet, type ZeroFacts } from './job/preflight';
import { choiceNow, moreJob, nextSheetDialog, sheetZero, type DialogFacts, type SheetChoice } from './next-sheet';

afterEach(() => {
  locale.lang = 'de';
});

const at = (h: number, min: number) => new Date(2026, 11, 18, h, min).getTime();

/** Corner and surface set at 12:17, the job cut until 12:48. */
const CUT: ZeroFacts = {
  zTop: false,
  zero: { x: at(12, 17), y: at(12, 17), z: at(12, 18) },
  unhomed: false,
  cutAt: at(12, 48),
  doneAt: at(12, 48),
  restAfter: null,
};
const choice = (way: SheetChoice['way'], when = at(12, 50)): SheetChoice => ({ way, after: CUT.cutAt, at: when });

describe('the way picked after a cut', () => {
  it('holds until another cut ends', () => {
    const c = choice('next');
    expect(choiceNow(c, CUT.cutAt, 'G0')).toBe(c);
    expect(choiceNow(c, at(13, 5), 'G0')).toBeNull();
    expect(choiceNow(null, CUT.cutAt, 'G0')).toBeNull();
  });

  it('one only looked at (the start dialog open) holds for the job it was picked with', () => {
    const c: SheetChoice = { ...choice('next'), pending: { text: 'G0' } };
    expect(choiceNow(c, CUT.cutAt, 'G0')).toBe(c);
    expect(choiceNow(c, CUT.cutAt, 'G1')).toBeNull();
  });
});

describe('the sheet under the way picked', () => {
  it('without a way: the cut used the corner', () => {
    expect(zeroState(sheetZero(CUT, null, true))).toMatchObject({ xyOk: false, used: true });
  });

  it('next sheet at the same stop: the corner counts again, the height where every pierce probes', () => {
    const f = sheetZero(CUT, choice('next'), true);
    expect(zeroState(f)).toMatchObject({ xyOk: true, zOk: true, used: false });
  });

  it('next sheet with a job that does not probe every pierce: the surface is probed anew first', () => {
    const f = sheetZero(CUT, choice('next'), false);
    expect(zeroState(f)).toMatchObject({ xyOk: true, zOk: false });
    // Probed after the cut: it counts.
    const probed = sheetZero({ ...CUT, zero: { ...CUT.zero, z: at(12, 52) } }, choice('next'), false);
    expect(zeroZSet(probed)).toBe(true);
  });

  it('new sheet: corner and surface anew, both set after the choice', () => {
    const f = sheetZero(CUT, choice('new'), true);
    expect(zeroState(f)).toMatchObject({ xyOk: false, zOk: false });
    const set = sheetZero({ ...CUT, zero: { x: at(12, 55), y: at(12, 55), z: at(12, 56) } }, choice('new'), true);
    expect(zeroState(set)).toMatchObject({ xyOk: true, zOk: true });
  });

  it('more parts from this sheet: corner and surface stay for a new job from Schneiden', () => {
    const more: SheetChoice = { ...choice('more'), cut: 'G1 X10' };
    const beside = moreJob(more, { kind: 'sheet', key: 'k2' }, 'G1 X300');
    expect(beside).toBe('beside');
    expect(zeroState(sheetZero(CUT, more, false, beside))).toMatchObject({ xyOk: true, zOk: true, used: false });
  });

  it('more parts from this sheet: the job cut stays loaded, the corner holds (its job step stops it)', () => {
    const more: SheetChoice = { ...choice('more'), cut: 'G1 X10' };
    expect(moreJob(more, { kind: 'sheet', key: 'k' }, 'G1 X10')).toBe('cut');
    expect(zeroState(sheetZero(CUT, more, true, 'cut'))).toMatchObject({ xyOk: true, used: false });
  });

  it('more parts from this sheet once the corner or the angle is new: the areas no longer match', () => {
    const sheet = { x: at(12, 17), y: at(12, 17), rotation: 1.5 };
    const more: SheetChoice = { ...choice('more'), cut: 'G1 X10', sheet };
    expect(moreJob(more, { kind: 'sheet', key: 'k2' }, 'G1 X300', sheet)).toBe('beside');
    expect(moreJob(more, { kind: 'sheet', key: 'k2' }, 'G1 X300', { ...sheet, x: at(13, 5), y: at(13, 5) })).toBe('moved');
    expect(moreJob(more, { kind: 'sheet', key: 'k' }, 'G1 X10', { ...sheet, rotation: 0 })).toBe('moved');
    expect(moreJob(more, { kind: 'sheet', key: 'k' }, 'G1 X10', { ...sheet, x: null, y: null })).toBe('moved');
    // As after any cut: a new corner counts by itself, the old one is "schon geschnitten".
    expect(sheetZero(CUT, more, true, 'moved')).toBe(CUT);
  });

  it('more parts from this sheet with a file from elsewhere: as after any cut', () => {
    const more: SheetChoice = { ...choice('more'), cut: 'G1 X10' };
    const file = moreJob(more, { kind: 'file' }, 'G1 X300');
    expect(file).toBe('file');
    expect(sheetZero(CUT, more, true, file)).toBe(CUT);
    expect(moreJob(choice('next'), { kind: 'sheet', key: 'k' }, 'G1')).toBeNull();
    expect(moreJob(null, null, '')).toBeNull();
  });
});

describe('the start dialog of the next sheet', () => {
  const ready: DialogFacts = {
    name: 'Kerf Baustahl 3 mm',
    contours: 27,
    duration: 195,
    cornerAt: at(12, 17),
    rotation: 0,
    probesAll: true,
    probedAt: null,
    probing: false,
    probeLock: null,
    thc: { job: 127, set: 127, lock: null, without: false, offerSet: false, offerWithout: false },
    thcState: null,
    feedPct: 100,
    machine: null,
    open: [],
    confirmed: false,
  };

  it('says everything in plain words, no machine coordinates', () => {
    const d = nextSheetDialog(ready);
    expect(d.rows.map((r) => r.text)).toEqual([
      'Kerf Baustahl 3 mm · 27 Konturen · ca. 3:15 min',
      'Ecke wie beim letzten Blech (gesetzt 12:17), liegt gerade',
      'wird vor jeder Zündung neu angetastet',
      '127 V, wie im Job',
    ]);
    expect(d.rows.some((r) => r.warn || r.action)).toBe(false);
    locale.lang = 'en';
    expect(nextSheetDialog({ ...ready, rotation: 2.5 }).rows[1]?.text).toBe('Corner as for the last sheet (set at 12:17), turned 2.5°');
  });

  it('starts only once the same stop is ticked', () => {
    expect(nextSheetDialog(ready).start).toEqual({ state: 'locked', why: 'erst bestätigen' });
    expect(nextSheetDialog({ ...ready, confirmed: true }).start).toEqual({ state: 'ready', why: null });
  });

  it('a machine that cannot take the job, or the homing, comes before everything else', () => {
    expect(nextSheetDialog({ ...ready, confirmed: true, machine: 'Nicht verbunden' }).start.why).toBe('Nicht verbunden');
    expect(nextSheetDialog({ ...ready, open: ['home', 'sheet'], probesAll: false }).start.why).toBe('erst Referenzfahrt');
  });

  it('asks for the surface first when the job does not probe every pierce, and offers it in the row', () => {
    const d = nextSheetDialog({ ...ready, probesAll: false, open: ['sheet'], confirmed: true });
    expect(d.start).toEqual({ state: 'locked', why: 'erst Oberfläche antasten' });
    const row = d.rows.find((r) => r.id === 'height');
    expect(row).toMatchObject({ warn: true, action: { kind: 'probe', text: 'Oberfläche antasten', lock: null } });
    // Probed after the cut: the row says when, the start waits only for the tick.
    const probed = nextSheetDialog({ ...ready, probesAll: false, probedAt: at(12, 52) });
    expect(probed.rows.find((r) => r.id === 'height')).toMatchObject({ text: 'gesetzt 12:52', action: null });
    expect(probed.start.why).toBe('erst bestätigen');
  });

  it('offers the cut voltage of the job when the THC has another one', () => {
    const d = nextSheetDialog({
      ...ready,
      confirmed: true,
      open: ['thc'],
      thc: { job: 127, set: 120, lock: null, without: false, offerSet: true, offerWithout: false },
    });
    expect(d.rows.find((r) => r.id === 'thc')).toMatchObject({ text: 'THC steht auf 120 V, der Job braucht 127 V', warn: true, action: { kind: 'thc', text: 'Auf 127 V' } });
    expect(d.start.why).toBe('erst Schneidspannung');
  });

  it('says where to set a corner Kerf did not set', () => {
    const d = nextSheetDialog({ ...ready, cornerAt: null, open: ['sheet'] });
    expect(d.rows.find((r) => r.id === 'sheet')).toMatchObject({ warn: true, text: 'Ecke nicht von Kerf gesetzt: im Schritt Blech setzen' });
    expect(d.start.why).toBe('erst Blech');
  });

  it('says a feed override off 100 % and what the THC reports in amber, without holding the start back', () => {
    const d = nextSheetDialog({ ...ready, confirmed: true, feedPct: 90, thcState: 'THC meldet: Freigabe an, THC aus' });
    expect(d.rows.slice(-2)).toEqual([
      { id: 'thcState', text: 'THC meldet: Freigabe an, THC aus', warn: true, action: null },
      { id: 'feed', text: 'steht auf 90 %', warn: true, action: { kind: 'feed', text: 'Auf 100 %', lock: null, busy: false } },
    ]);
    expect(d.start.state).toBe('ready');
    // Not connected: "Auf 100 %" says why it cannot.
    const off = nextSheetDialog({ ...ready, feedPct: 90, machine: 'Nicht verbunden' });
    expect(off.rows.at(-1)?.action?.lock).toBe('Nicht verbunden');
  });

  it('has no cut voltage row without a THC step', () => {
    expect(nextSheetDialog({ ...ready, thc: null }).rows.map((r) => r.id)).toEqual(['job', 'sheet', 'height']);
  });
});
