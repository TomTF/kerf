import { describe, expect, it } from 'vitest';
import type { ThcStatus } from './backend/types';
import { formatOffset, formatVolts, jobThcTarget, signalText, thcFaults, thcPhase, thcSummary } from './thc-format';

const base: ThcStatus = { state: 'AUS', code: 0, hold: '', volts: 0, target: 120, offset: 0, enable: false, arcOk: false, adcOk: true, muxFault: false, lost: 0, rssi: -58 };

describe('thc format', () => {
  it('writes volts with a comma', () => {
    expect(formatVolts(118.44)).toBe('118,4');
    expect(formatVolts(undefined)).toBe('–');
    expect(formatOffset(0.424)).toBe('0,42 mm höher');
    expect(formatOffset(-1.5)).toBe('1,50 mm tiefer');
    expect(formatOffset(0.001)).toBe('keine');
  });

  it('names phases and hold reasons', () => {
    expect(thcPhase(base)).toBe('Bereit, kein Schnitt');
    expect(thcPhase({ ...base, code: 4, hold: 'ECKE' })).toBe('Hält Höhe (Ecke)');
  });

  it('lists faults', () => {
    expect(thcFaults(base)).toEqual([]);
    expect(thcFaults({ ...base, adcOk: false, lost: 1.25 })).toHaveLength(2);
    // The THC had lowered the torch: the nozzle is lower than Kerf believes.
    expect(thcFaults({ ...base, lost: -0.4 })[0]).toContain('0,40 mm');
    expect(signalText(-80)).toBe('schwach');
  });
});

describe('jobThcTarget', () => {
  it('reads the set point from a Kerf job head', () => {
    expect(jobThcTarget('%\n(Kerf: x)\n(THC-Soll: 127 V)\nG90')).toBe(127);
    expect(jobThcTarget('(THC-Soll: 126,5 V)')).toBe(126.5);
    expect(jobThcTarget('G0 X0\n(THC Soll 120)')).toBeNull();
  });
});

describe('thcSummary', () => {
  it('puts the THC in one line', () => {
    expect(thcSummary({ link: 'connected', status: base, stale: false })).toBe('THC: Bereit, kein Schnitt · Soll 120,0 V');
    expect(thcSummary({ link: 'connected', status: { ...base, adcOk: false }, stale: false })).toContain('Spannungsmessung gestört');
    expect(thcSummary({ link: 'connected', status: base, stale: true })).toBe('THC sendet nichts mehr');
    expect(thcSummary({ link: 'off', status: null, stale: false })).toBe('THC nicht verbunden');
    expect(thcSummary({ link: 'connecting', status: null, stale: false })).toContain('wird aufgebaut');
  });
});
