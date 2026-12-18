import { afterEach, describe, expect, it } from 'vitest';
import { locale, m as messages } from '../i18n/i18n.svelte';
import {
  clockTime,
  confirmText,
  doneText,
  frameBlock,
  isStartupBanner,
  thcStartLabels,
  zeroNow,
  homingReply,
  homingSent,
  homingStep,
  minutesText,
  NO_ZERO,
  openText,
  NOT_HOMED,
  preflight,
  restTimes,
  restZeroMoved,
  xyZeroAt,
  zeroAxes,
  zeroForJob,
  type PreflightFacts,
} from './preflight';

/** Local wall-clock times on one day. */
const at = (h: number, m: number) => new Date(2026, 11, 17, h, m).getTime();

const facts = (over: Partial<PreflightFacts> = {}): PreflightFacts => ({
  homed: false,
  wcoKnown: true,
  zTop: false,
  zero: NO_ZERO,
  loadedAt: at(10, 30),
  previewSeen: false,
  framedAt: null,
  doneAt: null,
  thc: null,
  ...over,
});

const byId = (f: PreflightFacts) => Object.fromEntries(preflight(f).map((i) => [i.id, i]));

describe('homingStep', () => {
  it('counts Home followed by Idle, and an alarm clears it', () => {
    let h = homingStep(NOT_HOMED, 'idle');
    expect(h.homed).toBe(false);
    h = homingStep(h, 'home');
    expect(h).toEqual({ homed: false, running: true, sent: false });
    h = homingStep(h, 'idle');
    expect(h).toEqual({ homed: true, running: false, sent: false });
    expect(homingStep(h, 'run')).toBe(h);
    expect(homingStep(h, 'alarm')).toEqual(NOT_HOMED);
  });

  it('a homing that ends in an alarm does not count', () => {
    const h = homingStep(homingStep(NOT_HOMED, 'home'), 'alarm');
    expect(homingStep(h, 'idle').homed).toBe(false);
  });

  it('counts `$H` answered with ok and then Idle, even when no poll saw Home', () => {
    let h = homingSent(NOT_HOMED, '$H');
    expect(h).toEqual({ homed: false, running: false, sent: true });
    h = homingStep(h, 'idle'); // a report from before the homing started
    expect(h.homed).toBe(false);
    h = homingReply(h, 'ok');
    expect(h.homed).toBe(false);
    h = homingStep(h, 'idle');
    expect(h).toEqual({ homed: true, running: false, sent: false });
  });

  it('does not count a failed or partial homing, or an ok without `$H`', () => {
    expect(homingStep(homingReply(homingSent(NOT_HOMED, '$H'), 'error'), 'idle').homed).toBe(false);
    expect(homingReply(homingSent(NOT_HOMED, '$H'), 'alarm')).toEqual(NOT_HOMED);
    expect(homingSent(NOT_HOMED, '$HX')).toBe(NOT_HOMED);
    expect(homingStep(homingReply(NOT_HOMED, 'ok'), 'idle').homed).toBe(false);
  });

  it('keeps a homing the poll already saw when the ok comes late', () => {
    let h = homingStep(homingStep(homingSent(NOT_HOMED, ' $h '), 'home'), 'idle');
    expect(h.homed).toBe(true);
    h = homingReply(h, 'ok');
    expect(h).toEqual({ homed: true, running: false, sent: false });
  });
});

describe('zeroAxes', () => {
  it('reads the axes of a zero-here line', () => {
    expect(zeroAxes('G10 L20 P1 X0 Y0')).toEqual(['x', 'y']);
    expect(zeroAxes('G10 L20 P1 Z0')).toEqual(['z']);
    expect(zeroAxes('g10 l20 p1 y-1.5')).toEqual(['y']);
    expect(zeroAxes('G10 L20 P2 X0')).toEqual([]);
    expect(zeroAxes('G0 X0 Y0')).toEqual([]);
  });
});

describe('zero times', () => {
  it('needs both X and Y; the later one is the time shown', () => {
    expect(xyZeroAt({ x: at(10, 40), y: null, z: null })).toBeNull();
    expect(xyZeroAt({ x: at(10, 40), y: at(10, 42), z: at(10, 42) })).toBe(at(10, 42));
  });

  it('belongs to the job only when both were set after loading', () => {
    expect(zeroForJob({ x: at(10, 40), y: at(10, 42), z: at(10, 42) }, at(10, 30))).toBe(true);
    expect(zeroForJob({ x: at(10, 20), y: at(10, 42), z: at(10, 42) }, at(10, 30))).toBe(false);
    expect(zeroForJob(NO_ZERO, at(10, 30))).toBe(false);
  });
});

describe('preflight', () => {
  it('lists the four points, all open on a fresh job', () => {
    const items = preflight(facts());
    expect(items.map((i) => i.id)).toEqual(['home', 'zero', 'preview', 'frame']);
    expect(items.every((i) => !i.ok)).toBe(true);
    expect(byId(facts()).zero!.state).toBe('X/Y von früher, Z fehlt');
    expect(byId(facts({ wcoKnown: false })).zero!.state).toBe('unbekannt');
  });

  it('ticks off what was done for this job', () => {
    const items = byId(
      facts({ homed: true, zero: { x: at(10, 42), y: at(10, 42), z: at(10, 42) }, previewSeen: true, framedAt: at(10, 45) }),
    );
    expect(Object.values(items).every((i) => i.ok)).toBe(true);
    expect(items.zero!.state).toBe('gesetzt 10:42');
    expect(items.frame!.state).toBe('um 10:45');
  });

  it('a zero from before the job counts as open', () => {
    expect(byId(facts({ zero: { x: at(9, 0), y: at(9, 0), z: at(9, 0) } })).zero!.ok).toBe(false);
  });

  it('an outline run before the latest zero is open again', () => {
    const f = facts({ zero: { x: at(10, 50), y: at(10, 50), z: at(10, 50) }, framedAt: at(10, 45) });
    expect(byId(f).frame).toMatchObject({ ok: false, state: 'vor dem neuen Nullpunkt' });
  });

  it('shows the THC line only when asked, comparing the set points', () => {
    expect(byId(facts({ thc: { job: 127, set: 127 } })).thc).toMatchObject({ ok: true, state: '127 V' });
    expect(byId(facts({ thc: { job: 127, set: 118.5 } })).thc).toMatchObject({ ok: false, state: 'Job 127 V, THC 118,5 V' });
  });
});

describe('clock and minutes', () => {
  it('formats wall-clock time and durations', () => {
    expect(clockTime(at(9, 5))).toBe('09:05');
    expect(minutesText(125)).toBe('2:05');
    expect(minutesText(59.6)).toBe('1:00');
    expect(minutesText(0)).toBe('0:00');
  });
});

describe('confirmText', () => {
  const base = {
    simulated: false,
    name: 'Kerf Baustahl 3 mm.nc',
    pierces: 7,
    duration: 125,
    wco: [107.853, 85.802, -15.8] as const,
    zero: { x: at(10, 42), y: at(10, 42), z: at(10, 42) },
    loadedAt: at(10, 30),
    resumedAt: 0,
    doneAt: null,
    now: at(11, 0),
  };

  it('names the real values and the open points', () => {
    const items = preflight(facts({ homed: true, zero: base.zero }));
    const c = confirmText({ ...base, items });
    expect(c.title).toBe('Job starten?');
    expect(c.facts).toEqual(['Kerf Baustahl 3 mm.nc', '7 Zündungen · ca. 2:05 min', 'Nullpunkt X 107,9 · Y 85,8, gesetzt 10:42']);
    expect(c.open).toBe('Offen: Vorschau nicht angesehen, Umriss nicht abgefahren.');
    expect(c.start).toBe('Starten');
  });

  it('says when the zero is from before and leaves the THC to its own lines', () => {
    const items = preflight(facts({ homed: true, previewSeen: true, framedAt: at(10, 35), thc: { job: 127, set: 120 } }));
    const c = confirmText({ ...base, zero: { x: at(9, 0), y: at(9, 0), z: at(9, 0) }, items });
    expect(c.facts[2]).toBe('Nullpunkt X 107,9 · Y 85,8, von früher');
    expect(c.open).toBe('Offen: Nullpunkt von früher, Z-Nullpunkt fehlt.');
  });

  it('has no open line when all is done, and keeps the simulator wording', () => {
    const items = preflight(facts({ homed: true, zero: base.zero, previewSeen: true, framedAt: at(10, 45) }));
    const c = confirmText({ ...base, simulated: true, pierces: 1, items });
    expect(c.open).toBeNull();
    expect(c.title).toBe('Im Simulator starten?');
    expect(c.facts[1]).toBe('1 Zündung · ca. 2:05 min');
    expect(c.start).toBe('Im Simulator starten');
  });

  it('warns in amber when the job already ran with this zero, not after a new zero', () => {
    const items = preflight(facts({ homed: true, zero: base.zero, doneAt: at(10, 50) }));
    expect(confirmText({ ...base, doneAt: at(10, 50), items }).again).toBe('Dieser Job wurde mit diesem Nullpunkt schon geschnitten (vor 10 min).');
    expect(confirmText({ ...base, doneAt: at(10, 50), now: at(10, 50) + 30_000, items }).again).toContain('(gerade eben)');
    const zeroAfter = { x: at(10, 55), y: at(10, 55), z: at(10, 55) };
    expect(confirmText({ ...base, zero: zeroAfter, doneAt: at(10, 50), items }).again).toBeNull();
    expect(confirmText({ ...base, items }).again).toBeNull();
  });

  it('names a rest job and an unknown zero', () => {
    const c = confirmText({ ...base, resumedAt: 3, wco: null, items: [] });
    expect(c.title).toBe('Ab Kontur 3 starten?');
    expect(c.facts[2]).toBe('Nullpunkt unbekannt');
  });
});

describe('after a run of the job', () => {
  const zero = { x: at(10, 40), y: at(10, 40), z: at(10, 40) };
  const done = facts({ homed: true, zero, previewSeen: true, framedAt: at(10, 45) });

  it('was all done before the run', () => {
    expect(doneText(preflight(done))).toBe('4 von 4 erledigt');
  });

  it('opens zero and outline again: they belong to the run that ended', () => {
    const items = byId({ ...done, doneAt: at(10, 50) });
    expect(items.zero).toMatchObject({ ok: false, warn: true, state: 'schon geschnitten, prüfen', open: 'Nullpunkt schon geschnitten' });
    expect(items.frame).toMatchObject({ ok: false, state: 'vor dem letzten Schnitt' });
    expect(items.home!.ok).toBe(true);
  });

  it('counts a new zero and outline run after the run', () => {
    const items = byId({ ...done, zero: { x: at(10, 55), y: at(10, 55), z: at(10, 55) }, framedAt: at(10, 56), doneAt: at(10, 50) });
    expect(items.zero!.ok).toBe(true);
    expect(items.frame!.ok).toBe(true);
  });

  it('counts the open points for the line above Start', () => {
    expect(openText(preflight({ ...done, doneAt: at(10, 50) }))).toBe('2 Punkte offen');
    expect(openText(preflight({ ...done, framedAt: null }))).toBe('1 Punkt offen');
    expect(openText(preflight(done))).toBeNull();
  });

  it('a rest job (no doneAt) keeps the zero it continues with', () => {
    expect(doneText(preflight({ ...done, doneAt: null }))).toBe('4 von 4 erledigt');
  });
});

describe('preflight edges', () => {
  it('an outline run in the same moment as the load counts, one before it does not', () => {
    expect(byId(facts({ framedAt: at(10, 30) })).frame!.ok).toBe(true);
    expect(byId(facts({ framedAt: at(10, 29) })).frame).toMatchObject({ ok: false, state: 'noch nicht' });
  });

  it('a THC set point 0.05 V off still counts as the same', () => {
    expect(byId(facts({ thc: { job: 127, set: 127.05 } })).thc!.ok).toBe(true);
    expect(byId(facts({ thc: { job: 127, set: 127.06 } })).thc!.ok).toBe(false);
  });

  it('warns (amber) only for a zero from before and a THC set point that differs', () => {
    const warned = preflight(facts({ thc: { job: 127, set: 120 } }))
      .filter((i) => i.warn)
      .map((i) => i.id);
    expect(warned).toEqual(['zero', 'thc']);
    // An unknown zero is open, but not "from before".
    expect(byId(facts({ wcoKnown: false })).zero!.warn).toBe(false);
  });

  it('folds the points done into one line', () => {
    const items = preflight(facts({ homed: true, previewSeen: true, thc: { job: 127, set: 127 } }));
    expect(doneText(items)).toBe('3 von 5 erledigt');
  });
});

describe('zeroNow', () => {
  const stamp = { x: at(10, 40), y: at(10, 42), z: at(10, 44), wco: { x: 107.853, y: 85.802, z: -78.5 } };

  it('keeps the times while the controller reports the stamped offset', () => {
    expect(zeroNow(stamp, { x: 107.853, y: 85.8025, z: -78.5 })).toEqual({ x: at(10, 40), y: at(10, 42), z: at(10, 44) });
    // No report at hand (between polls, reconnecting): the stamp stands.
    expect(zeroNow(stamp, null)).toEqual({ x: at(10, 40), y: at(10, 42), z: at(10, 44) });
  });

  it('drops them when the offset changed elsewhere (console G10 or G92)', () => {
    expect(zeroNow(stamp, { x: 100, y: 85.802, z: -78.5 })).toEqual({ x: null, y: null, z: at(10, 44) });
    expect(zeroNow(stamp, { x: 107.853, y: 90, z: -78.5 })).toEqual({ x: null, y: null, z: at(10, 44) });
  });

  it('drops Z alone when a probe moved the Z zero (every pierce of a job does)', () => {
    expect(zeroNow(stamp, { x: 107.853, y: 85.802, z: -78.2 })).toEqual({ x: at(10, 40), y: at(10, 42), z: null });
  });

  it('has none without a stamp', () => {
    expect(zeroNow(NO_ZERO, { x: 0, y: 0, z: 0 })).toEqual({ x: null, y: null, z: null });
  });
});

describe('the Z zero in "Vor dem Start"', () => {
  const xy = { x: at(10, 42), y: at(10, 42) };

  it('is open while Z was not probed for this sheet, and rings "Z antasten"', () => {
    const z = byId(facts({ homed: true, zero: { ...xy, z: null } })).zero!;
    expect(z).toMatchObject({ ok: false, state: 'Z-Nullpunkt fehlt', open: 'Z-Nullpunkt fehlt', warn: true, ring: 'zeroZ' });
    // Probed before the job was loaded: another sheet.
    expect(byId(facts({ zero: { ...xy, z: at(10, 0) } })).zero).toMatchObject({ ok: false, state: 'Z-Nullpunkt fehlt' });
  });

  it('is open with Z0 at the top of the travel, even when stamped (Null up there)', () => {
    expect(byId(facts({ zero: { ...xy, z: at(10, 43) }, zTop: true })).zero).toMatchObject({ ok: false, state: 'Z-Nullpunkt fehlt' });
  });

  it('counts a probe after the load, and a run of the job since (it probes every pierce)', () => {
    expect(byId(facts({ zero: { ...xy, z: at(10, 43) } })).zero).toMatchObject({ ok: true, state: 'gesetzt 10:42' });
    expect(byId(facts({ zero: { ...xy, z: at(10, 43) } })).zero!.ring).toBeUndefined();
    // After a run, X/Y are asked again; Z lies on the sheet the run probed.
    const after = byId(facts({ zero: { x: at(10, 55), y: at(10, 55), z: null }, doneAt: at(10, 50) })).zero!;
    expect(after).toMatchObject({ ok: true });
    // A rest job goes on with the Z zero of the run it continues.
    expect(byId(facts({ zero: { ...xy, z: null }, restAfter: at(10, 50) })).zero!.ok).toBe(true);
  });

  it('names both when X/Y and Z are open, and rings X/Y first', () => {
    const z = byId(facts({ zero: { x: at(9, 0), y: at(9, 0), z: null } })).zero!;
    expect(z).toMatchObject({ ok: false, state: 'X/Y von früher, Z fehlt', open: 'Nullpunkt von früher, Z-Nullpunkt fehlt' });
    expect(z.ring).toBeUndefined();
    // X/Y open alone keeps its words.
    expect(byId(facts({ zero: { x: at(9, 0), y: at(9, 0), z: at(10, 43) } })).zero!.state).toBe('von früher, prüfen');
  });
});

describe('isStartupBanner', () => {
  it('knows the FluidNC greeting after a restart', () => {
    expect(isStartupBanner("Grbl 3.9 [FluidNC v4.0.3 (wifi) '$' for help]")).toBe(true);
    expect(isStartupBanner('[MSG:INFO: Caution: Unlocked]')).toBe(false);
    expect(isStartupBanner('ok')).toBe(false);
  });
});

describe('frameBlock', () => {
  const ok = { connected: true, idle: true, running: false, travelOk: true, offsetPending: false };
  it('names the first reason the outline run is locked', () => {
    expect(frameBlock(ok)).toBeNull();
    expect(frameBlock({ ...ok, connected: false, idle: false })).toBe('Nicht verbunden');
    expect(frameBlock({ ...ok, running: true, idle: false })).toBe('Ein Job läuft');
    expect(frameBlock({ ...ok, offsetPending: true })).toBe('Neuer Nullpunkt wird übernommen …');
    expect(frameBlock({ ...ok, idle: false })).toBe('Maschine nicht bereit');
    expect(frameBlock({ ...ok, travelOk: false })).toBe('Der Job verlässt den Verfahrweg: erst Nullpunkt X/Y prüfen');
  });
});

describe('thcStartLabels', () => {
  it('says "im Simulator" in the simulator', () => {
    expect(thcStartLabels(true, '127,0', '120,0')).toEqual({
      set: 'Auf 127,0 V setzen und im Simulator starten',
      keep: 'Mit 120,0 V im Simulator starten',
    });
    expect(thcStartLabels(false, '127,0', '120,0')).toEqual({ set: 'Auf 127,0 V setzen und starten', keep: 'Mit 120,0 V starten' });
  });
});

describe('rest job', () => {
  // Interrupted run ended 10:50, rest job made 10:52.
  const rest = { at: at(10, 52), after: at(10, 50) };

  it('ignores the interrupted run for "schon geschnitten", but not a run of the rest job', () => {
    expect(restTimes(at(10, 50), rest)).toEqual({ doneAt: null, restAfter: at(10, 50) });
    // The rest job ran to Fertig at 11:10: starting it again cuts the same place again.
    expect(restTimes(at(11, 10), rest)).toEqual({ doneAt: at(11, 10), restAfter: null });
    expect(restTimes(at(10, 50), null)).toEqual({ doneAt: at(10, 50), restAfter: null });
    const zero = { x: at(10, 42), y: at(10, 42), z: at(10, 42) };
    const { doneAt, restAfter } = restTimes(at(11, 10), rest);
    const items = preflight(facts({ homed: true, zero, doneAt, restAfter }));
    expect(items.find((i) => i.id === 'zero')?.state).toBe('schon geschnitten, prüfen');
  });

  it('warns when the zero was set after the interrupted run ended', () => {
    expect(messages().preflight.restZeroMoved).toBe('Nullpunkt wurde seit dem Abbruch geändert – Fortsetzen schneidet versetzt');
    expect(restZeroMoved({ x: at(10, 42), y: at(10, 42), z: at(10, 42) }, at(10, 50))).toBe(false);
    expect(restZeroMoved({ x: at(10, 42), y: at(10, 55), z: at(10, 55) }, at(10, 50))).toBe(true);
    expect(restZeroMoved({ x: at(10, 55), y: null, z: null }, at(10, 50))).toBe(true);
    expect(restZeroMoved({ x: at(10, 55), y: at(10, 55), z: at(10, 55) }, null)).toBe(false);
    const zero = { x: at(10, 55), y: at(10, 55), z: at(10, 55) };
    const items = preflight(facts({ homed: true, zero, restAfter: at(10, 50) }));
    const z = items.find((i) => i.id === 'zero')!;
    expect(z).toMatchObject({ ok: false, warn: true, state: 'seit dem Abbruch geändert', open: 'Nullpunkt seit dem Abbruch geändert' });
    const c = confirmText({
      simulated: false,
      name: 'a.nc',
      pierces: 3,
      duration: 60,
      wco: [100, 100, -15],
      zero,
      loadedAt: at(10, 30),
      resumedAt: 3,
      doneAt: null,
      restAfter: at(10, 50),
      now: at(11, 0),
      items,
    });
    expect(c.again).toBe('Nullpunkt wurde seit dem Abbruch geändert – Fortsetzen schneidet versetzt.');
  });

  it('keeps the zero of the interrupted run fine', () => {
    const zero = { x: at(10, 42), y: at(10, 42), z: at(10, 42) };
    const items = preflight(facts({ homed: true, zero, restAfter: at(10, 50) }));
    expect(items.find((i) => i.id === 'zero')).toMatchObject({ ok: true, state: 'gesetzt 10:42' });
  });
});

describe('in English', () => {
  afterEach(() => {
    locale.lang = 'de';
  });

  it('writes the list and the confirmation with English words and decimal points', () => {
    locale.lang = 'en';
    const zero = { x: at(10, 42), y: at(10, 42), z: at(10, 42) };
    const items = preflight(facts({ homed: true, zero, thc: { job: 127.5, set: 120 } }));
    expect(items.map((i) => i.label)).toEqual(['Homing', 'Zero for this sheet', 'Preview viewed', 'Outline traced', 'THC target as in the job']);
    expect(items.find((i) => i.id === 'thc')?.state).toBe('job 127.5 V, THC 120 V');
    expect(openText(items)).toBe('3 checks open');
    expect(doneText(items)).toBe('2 of 5 done');
    const c = confirmText({
      simulated: false,
      name: 'part.nc',
      pierces: 1,
      duration: 125,
      wco: [107.853, -85.802, -15.8],
      zero,
      loadedAt: at(10, 30),
      resumedAt: 3,
      doneAt: null,
      now: at(11, 0),
      items,
    });
    expect(c.title).toBe('Start from contour 3?');
    expect(c.facts.slice(1)).toEqual(['1 pierce · approx. 2:05 min', 'Zero X 107.9 · Y −85.8, set at 10:42']);
    expect(thcStartLabels(true, '127.0', '120.0')).toEqual({ set: 'Set 127.0 V and start in the simulator', keep: 'Start with 120.0 V in the simulator' });
  });
});
