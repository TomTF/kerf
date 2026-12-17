import { describe, expect, it } from 'vitest';
import { alarmText, describeState, formatMm, messageText } from './machine-format';

describe('machine-format', () => {
  it('labels states with a tone', () => {
    expect(describeState(undefined)).toEqual({ label: 'Nicht verbunden', tone: 'neutral' });
    expect(describeState({ kind: 'idle' }).tone).toBe('ok');
    expect(describeState({ kind: 'hold', code: 0 }).label).toBe('Pausiert');
    expect(describeState({ kind: 'alarm' }).tone).toBe('danger');
  });

  it('formats millimetres with a real minus sign', () => {
    expect(formatMm(-12)).toBe('−12.00');
    expect(formatMm(3.456)).toBe('3.46');
    expect(formatMm(undefined)).toBe('–.––');
  });

  it('explains alarms and falls back to the code', () => {
    expect(messageText({ type: 'alarm', value: 3 })).toContain('Abbruch');
    expect(alarmText(42)).toBe('Alarm 42');
  });
});
