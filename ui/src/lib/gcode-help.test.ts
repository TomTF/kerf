import { describe, expect, it } from 'vitest';
import { COMMANDS, explain, suggest } from './gcode-help';

describe('gcode-help', () => {
  it('explains catalogue commands with their hint', () => {
    expect(explain('$x')).toEqual({ text: COMMANDS[0]!.hint, risk: 'none' });
  });

  it('reads moves in plain German and flags them', () => {
    expect(explain('G0 X100 Y-50')).toEqual({ text: 'Eilgang nach X 100, Y −50.', risk: 'moves' });
    expect(explain('g91 g1 x5 f600')?.text).toBe('Relative Werte (ab aktueller Position), Vorschub nach X 5, 600 mm/min.');
    expect(explain('G38.2 Z-50 F200')?.risk).toBe('moves');
  });

  it('marks torch on as risky and work offsets as settings', () => {
    expect(explain('M3 S1000')).toEqual({ text: 'Brenner EIN.', risk: 'moves' });
    expect(explain('G10 L20 P1 X0')?.risk).toBe('offset');
    expect(explain('G91')?.risk).toBe('mode');
  });

  it('handles empty and malformed input', () => {
    expect(explain('  ')).toBeNull();
    expect(explain('hallo')?.text).toContain('Unbekanntes Format');
  });

  it('suggests by code prefix and by German word', () => {
    expect(suggest('$h').map((c) => c.code)).toEqual(['$HZ']); // the exact match is already typed
    expect(suggest('null').map((c) => c.code)).toContain('G90 G0 X0 Y0');
    expect(suggest('')).toEqual([]);
  });
});
