import { describe, expect, it } from 'vitest';
import {
  clockTime,
  confirmText,
  homingReply,
  homingSent,
  homingStep,
  minutesText,
  NO_ZERO,
  NOT_HOMED,
  preflight,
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
  zero: NO_ZERO,
  loadedAt: at(10, 30),
  previewSeen: false,
  framedAt: null,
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
    expect(xyZeroAt({ x: at(10, 40), y: null })).toBeNull();
    expect(xyZeroAt({ x: at(10, 40), y: at(10, 42) })).toBe(at(10, 42));
  });

  it('belongs to the job only when both were set after loading', () => {
    expect(zeroForJob({ x: at(10, 40), y: at(10, 42) }, at(10, 30))).toBe(true);
    expect(zeroForJob({ x: at(10, 20), y: at(10, 42) }, at(10, 30))).toBe(false);
    expect(zeroForJob(NO_ZERO, at(10, 30))).toBe(false);
  });
});

describe('preflight', () => {
  it('lists the four points, all open on a fresh job', () => {
    const items = preflight(facts());
    expect(items.map((i) => i.id)).toEqual(['home', 'zero', 'preview', 'frame']);
    expect(items.every((i) => !i.ok)).toBe(true);
    expect(byId(facts()).zero!.state).toBe('von früher, prüfen');
    expect(byId(facts({ wcoKnown: false })).zero!.state).toBe('unbekannt');
  });

  it('ticks off what was done for this job', () => {
    const items = byId(
      facts({ homed: true, zero: { x: at(10, 42), y: at(10, 42) }, previewSeen: true, framedAt: at(10, 45) }),
    );
    expect(Object.values(items).every((i) => i.ok)).toBe(true);
    expect(items.zero!.state).toBe('gesetzt 10:42');
    expect(items.frame!.state).toBe('um 10:45');
  });

  it('a zero from before the job counts as open', () => {
    expect(byId(facts({ zero: { x: at(9, 0), y: at(9, 0) } })).zero!.ok).toBe(false);
  });

  it('an outline run before the latest zero is open again', () => {
    const f = facts({ zero: { x: at(10, 50), y: at(10, 50) }, framedAt: at(10, 45) });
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
    zero: { x: at(10, 42), y: at(10, 42) },
    loadedAt: at(10, 30),
    resumedAt: 0,
  };

  it('names the real values and the open points', () => {
    const items = preflight(facts({ homed: true, zero: base.zero }));
    const c = confirmText({ ...base, items });
    expect(c.title).toBe('Job starten?');
    expect(c.facts).toEqual(['Kerf Baustahl 3 mm.nc', '7 Zündungen · ca. 2:05 min', 'Nullpunkt X 107,9 · Y 85,8, gesetzt 10:42']);
    expect(c.open).toBe('Offen: Vorschau nicht angesehen, Umriss nicht abgefahren.');
  });

  it('says when the zero is from before and leaves the THC to its own lines', () => {
    const items = preflight(facts({ homed: true, previewSeen: true, framedAt: at(10, 35), thc: { job: 127, set: 120 } }));
    const c = confirmText({ ...base, zero: { x: at(9, 0), y: at(9, 0) }, items });
    expect(c.facts[2]).toBe('Nullpunkt X 107,9 · Y 85,8, von früher');
    expect(c.open).toBe('Offen: Nullpunkt von früher.');
  });

  it('has no open line when all is done, and keeps the simulator wording', () => {
    const items = preflight(facts({ homed: true, zero: base.zero, previewSeen: true, framedAt: at(10, 45) }));
    const c = confirmText({ ...base, simulated: true, pierces: 1, items });
    expect(c.open).toBeNull();
    expect(c.title).toBe('Im Simulator starten?');
    expect(c.facts[1]).toBe('1 Zündung · ca. 2:05 min');
  });

  it('names a rest job and an unknown zero', () => {
    const c = confirmText({ ...base, resumedAt: 3, wco: null, items: [] });
    expect(c.title).toBe('Ab Kontur 3 starten?');
    expect(c.facts[2]).toBe('Nullpunkt unbekannt');
  });
});
