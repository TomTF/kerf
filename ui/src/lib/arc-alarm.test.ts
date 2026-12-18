import { describe, expect, it } from 'vitest';
import type { ThcStatus } from './backend/types';
import { arcAlarm, type ArcFacts } from './arc-alarm';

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

const facts = (over: Partial<ArcFacts> = {}, thc: Partial<ArcFacts['thc']> = {}): ArcFacts => ({
  machineLink: 'disconnected',
  ...over,
  thc: { link: 'connected', stale: false, status: status(), ...thc },
});

describe('arc alarm', () => {
  it('shows when the machine link is down and the THC reports an arc', () => {
    expect(arcAlarm(facts())).toBe('THC meldet Lichtbogen – Not-Aus an der Maschine drücken');
    expect(arcAlarm(facts({ machineLink: 'connecting' }))).toBe('THC meldet Lichtbogen – Not-Aus an der Maschine drücken');
  });

  it('shows for the torch enable without an arc too', () => {
    expect(arcAlarm(facts({}, { status: status({ arcOk: false }) }))).toBe('THC meldet Brenner-Freigabe – Not-Aus an der Maschine drücken');
  });

  it('goes once the link is back or the arc is gone', () => {
    expect(arcAlarm(facts({ machineLink: 'connected' }))).toBeNull();
    expect(arcAlarm(facts({}, { status: status({ arcOk: false, enable: false, code: 0 }) }))).toBeNull();
  });

  it('says nothing on an old or missing THC report', () => {
    expect(arcAlarm(facts({}, { stale: true }))).toBeNull();
    expect(arcAlarm(facts({}, { link: 'off' }))).toBeNull();
    expect(arcAlarm(facts({}, { status: null }))).toBeNull();
  });
});
