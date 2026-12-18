import { describe, expect, it } from 'vitest';
import type { ThcStatus } from './backend/types';
import { arcAlarm, type ArcFacts } from './arc-alarm';
import { m } from './i18n/i18n.svelte';

const ARC_GAP = m().arc.gap;
const ARC_UNKNOWN = m().arc.unknown;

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
  return { machineLink: 'disconnected', machineSilentMs: 0, ...over, thc: { link: 'connected', stale: false, status: s, last: s ?? status(), ...thc } };
};
const red = (text: string) => ({ text, tone: 'danger' });
const ARC = red('THC meldet Lichtbogen – Not-Aus an der Maschine drücken');

describe('arc alarm', () => {
  it('shows red when the machine link is down and the THC reports an arc', () => {
    expect(arcAlarm(facts())).toEqual(ARC);
    expect(arcAlarm(facts({ machineLink: 'connecting' }))).toEqual(ARC);
  });

  it('a short gap in the reports during a cut is no alarm, a longer one amber, from 5 s red', () => {
    const connected = (ms: number, thc: Partial<ArcFacts['thc']> = {}) => arcAlarm(facts({ machineLink: 'connected', machineSilentMs: ms }, thc));
    expect(connected(1500)).toBeNull(); // stale, a WLAN gap
    expect(connected(2900)).toBeNull();
    expect(connected(3000)).toEqual({ text: 'Steuerung antwortet nicht – Lichtbogen an', tone: 'warn' });
    expect(ARC_GAP).toBe('Steuerung antwortet nicht – Lichtbogen an');
    expect(connected(4500, { stale: true })).toEqual({ text: ARC_GAP, tone: 'warn' });
    expect(connected(5000)).toEqual(ARC);
    expect(connected(6000, { stale: true })).toEqual(red(ARC_UNKNOWN));
    expect(connected(4000, { status: OFF, last: OFF })).toBeNull();
  });

  it('shows for the torch enable without an arc too', () => {
    expect(arcAlarm(facts({}, { status: status({ arcOk: false }) }))).toEqual(red('THC meldet Brenner-Freigabe – Not-Aus an der Maschine drücken'));
  });

  it('goes once the machine reports again or the arc is gone', () => {
    expect(arcAlarm(facts({ machineLink: 'connected' }))).toBeNull();
    expect(arcAlarm(facts({}, { status: OFF }))).toBeNull();
    // A fresh report "off" wins over an older "on".
    expect(arcAlarm(facts({}, { status: OFF, last: OFF }))).toBeNull();
  });

  it('says the arc state is unknown when the THC is silent too and last reported it on', () => {
    expect(ARC_UNKNOWN).toBe('Lichtbogen-Stand unbekannt, zuletzt an – Maschine prüfen, im Zweifel Not-Aus');
    // THC report old
    expect(arcAlarm(facts({}, { stale: true }))).toEqual(red(ARC_UNKNOWN));
    // THC lost or closed ("Nicht mehr versuchen" closes it): the last report still counts
    expect(arcAlarm(facts({}, { link: 'off', status: null }))).toEqual(red(ARC_UNKNOWN));
    expect(arcAlarm(facts({}, { link: 'connecting', status: null, last: status({ arcOk: false }) }))).toEqual(red(ARC_UNKNOWN));
  });

  it('says nothing when the last report had the torch off, or there was none', () => {
    expect(arcAlarm(facts({}, { stale: true, status: OFF, last: OFF }))).toBeNull();
    expect(arcAlarm(facts({}, { link: 'off', status: null, last: OFF }))).toBeNull();
    expect(arcAlarm(facts({}, { link: 'off', status: null, last: null }))).toBeNull();
  });
});
