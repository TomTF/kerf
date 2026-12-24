import { describe, expect, it } from 'vitest';
import type { Pins } from '../backend/types';
import { contact, foreignProbe, heightLine, isProbe } from './contact';

const pins = (s: string): Pins => ({
  limitX: false, limitY: false, limitZ: false, probe: s.includes('P'), toolsetter: s.includes('T'), door: false, hold: false, reset: false, cycleStart: false,
});

describe('which contact stopped a probe', () => {
  // The same table as in crates/kerf-fluidnc/src/probe.rs.
  it.each([
    ['T', 'T', 'ohmic'],
    ['T', '', 'ohmic'],
    ['PT', 'T', 'ohmic'],
    ['PT', '', 'ohmic'],
    ['P', 'P', 'float'],
    ['PT', 'PT', 'float'],
    ['PT', 'P', 'float'],
    ['P', '', null],
    ['', '', null],
  ])('pressed "%s", back "%s": %s', (pressed, back, by) => expect(contact(pins(pressed), pins(back))).toBe(by));

  it('only the height of an ohmic contact changes', () => {
    const l = 'G10 L20 P1 Z-1.5';
    expect([heightLine(l, 'float'), heightLine(l, 'ohmic'), heightLine('G0 Z5', 'ohmic')]).toEqual([l, 'G10 L20 P1 Z0', 'G0 Z5']);
  });

  it('knows its own probes', () => {
    expect(isProbe(['G38.2 Z-15 F1000', 'G53 G0 Z#5063'], 0)).toBe(true);
    expect(isProbe(['G38.2 Z-15 F1000', 'G92 Z0'], 0)).toBe(false);
  });

  it('finds the first probe of another program', () => {
    const own = ['G38.2 Z-15 F1000', 'G53 G0 Z#5063', 'G10 L20 P1 Z-1.5'];
    expect(foreignProbe(['G0 X5', ...own, 'G0 X9', ...own])).toBe(-1);
    expect(foreignProbe([...own, 'G38.2 Z-15 F1000', 'G92 Z-1.5'])).toBe(3);
    expect(foreignProbe(['g90 g38.3 z-5'])).toBe(0);
    expect(foreignProbe(['G0 X1 (G38.2)'])).toBe(-1);
  });
});
