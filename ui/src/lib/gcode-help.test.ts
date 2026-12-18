import { afterEach, describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import CommandPicker from './components/CommandPicker.svelte';
import { commands, explain, suggest } from './gcode-help';
import { locale } from './i18n/i18n.svelte';

afterEach(() => {
  locale.lang = 'de';
});

describe('gcode-help', () => {
  it('explains catalogue commands with their hint', () => {
    expect(explain('$x')).toEqual({ text: commands()[0]!.hint, risk: 'none' });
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

  it('writes decimals as the language does; the G-code stays', () => {
    expect(explain('G1 X2.5 F300')?.text).toBe('Vorschub nach X 2,5, 300 mm/min.');
    locale.lang = 'en';
    expect(explain('G1 X2.5 F300')?.text).toBe('Feed to X 2.5, 300 mm/min.');
    expect(commands().map((c) => c.code)).toContain('G10 L20 P1 X0 Y0');
  });

  it('speaks English: catalogue, explanations and suggestions by English word', () => {
    locale.lang = 'en';
    expect(explain('$X')?.text).toBe('Clears the lock after power-on or an alarm, without moving.');
    expect(explain('G0 X100 Y-50')?.text).toBe('Rapid to X 100, Y −50.');
    expect(explain('$J=G91 X10 F2000')?.text).toBe('Jog: Relative values (from the current position), move to X 10 in the last active mode, 2000 mm/min.');
    expect(explain('hello')?.text).toContain('Unknown format');
    expect(suggest('zero').map((c) => c.code)).toContain('G90 G0 X0 Y0');
  });

  it('renders the picker in English', () => {
    locale.lang = 'en';
    const { body } = render(CommandPicker, { props: { onpick: () => {} } });
    expect(body).toContain('Command groups');
    expect(body).toContain('Homing (all axes)');
    expect(body).toContain('Machine moves');
    expect(body).not.toMatch(/Referenzfahrt|Maschine bewegt|Befehlsgruppen/);
  });
});
