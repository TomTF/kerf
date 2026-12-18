import { describe, expect, it } from 'vitest';
import type { ThcStatus } from './backend/types';
import { ARC_UNKNOWN, arcAlarm, type ArcFacts } from './arc-alarm';

const status = (over: Partial<ThcStatus> = {}): ThcStatus => ({
  state: 'AKTIV',
  code: 3,
  hold: '',
  volts: 119.4,
  target: 120,
  offset: 0.42,
  enable: true,
  arcOk: true,
  adcOk: true,
  muxFault: false,
  lost: 0,
  rssi: -60,
  ...over,
});
const OFF = status({ arcOk: false, enable: false, code: 0, state: 'AUS' });

const facts = (over: Partial<Omit<ArcFacts, 'thc'>> = {}, thc: Partial<ArcFacts['thc']> = {}): ArcFacts => {
  // The last report is the current one, or the torch on when there is none now.
  const s = thc.status === undefined ? status() : thc.status;
  return { machineLink: 'disconnected', machineStale: false, ...over, thc: { link: 'connected', stale: false, status: s, last: s ?? status(), ...thc } };
};

describe('arc alarm', () => {
  it('shows when the machine link is down and the THC reports an arc', () => {
    expect(arcAlarm(facts())).toBe('THC meldet Lichtbogen – Not-Aus an der Maschine drücken');
    expect(arcAlarm(facts({ machineLink: 'connecting' }))).toBe('THC meldet Lichtbogen – Not-Aus an der Maschine drücken');
  });

  it('treats a machine without reports like a lost link', () => {
    expect(arcAlarm(facts({ machineLink: 'connected', machineStale: true }))).toBe('THC meldet Lichtbogen – Not-Aus an der Maschine drücken');
    expect(arcAlarm(facts({ machineLink: 'connected', machineStale: true }, { stale: true }))).toBe(ARC_UNKNOWN);
  });

  it('shows for the torch enable without an arc too', () => {
    expect(arcAlarm(facts({}, { status: status({ arcOk: false }) }))).toBe('THC meldet Brenner-Freigabe – Not-Aus an der Maschine drücken');
  });

  it('goes once the machine reports again or the arc is gone', () => {
    expect(arcAlarm(facts({ machineLink: 'connected' }))).toBeNull();
    expect(arcAlarm(facts({}, { status: OFF }))).toBeNull();
    // A fresh report "off" wins over an older "on".
    expect(arcAlarm(facts({}, { status: OFF, last: OFF }))).toBeNull();
  });

  it('says the arc state is unknown when the THC is silent too and last reported it on', () => {
    const text = ARC_UNKNOWN;
    expect(text).toBe('Lichtbogen-Stand unbekannt, zuletzt an – Maschine prüfen, im Zweifel Not-Aus');
    // THC report old
    expect(arcAlarm(facts({}, { stale: true }))).toBe(text);
    // THC lost or closed ("Nicht mehr versuchen" closes it): the last report still counts
    expect(arcAlarm(facts({}, { link: 'off', status: null }))).toBe(text);
    expect(arcAlarm(facts({}, { link: 'connecting', status: null, last: status({ arcOk: false }) }))).toBe(text);
  });

  it('says nothing when the last report had the torch off, or there was none', () => {
    expect(arcAlarm(facts({}, { stale: true, status: OFF, last: OFF }))).toBeNull();
    expect(arcAlarm(facts({}, { link: 'off', status: null, last: OFF }))).toBeNull();
    expect(arcAlarm(facts({}, { link: 'off', status: null, last: null }))).toBeNull();
  });
});
