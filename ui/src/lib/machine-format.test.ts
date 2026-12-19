import { describe, expect, it } from 'vitest';
import { alarmText, barAlarmed, barState, describeState, formatMm, formatSeconds, messageText, stopLook, type BarFacts } from './machine-format';

describe('machine-format', () => {
  it('labels states with a tone', () => {
    expect(describeState(undefined)).toEqual({ label: 'Nicht verbunden', tone: 'neutral' });
    expect(describeState({ kind: 'idle' }).tone).toBe('ok');
    expect(describeState({ kind: 'hold', code: 0 })).toEqual({ label: 'Pause', tone: 'warn' });
    expect(describeState({ kind: 'run' }).tone).toBe('text'); // a running job is the normal case, not a warning
    expect(describeState({ kind: 'alarm' }).tone).toBe('danger');
  });

  it('formats millimetres with a real minus sign', () => {
    expect(formatMm(-12)).toBe('−12,00');
    expect(formatMm(3.456)).toBe('3,46');
    expect(formatMm(undefined)).toBe('–,––');
  });

  it('explains alarms and falls back to the code', () => {
    expect(messageText({ type: 'alarm', value: 3 })).toContain('Abbruch');
    expect(alarmText(42)).toBe('Alarm 42');
  });
});

describe('formatSeconds', () => {
  it('shows milliseconds as seconds with a comma', () => {
    expect(formatSeconds(500)).toBe('0,5');
    expect(formatSeconds(550)).toBe('0,55');
    expect(formatSeconds(1000)).toBe('1');
    expect(formatSeconds(0)).toBe('0');
    expect(formatSeconds(undefined)).toBe('–');
  });
});

describe('status bar state', () => {
  const f = (over: Partial<BarFacts> = {}): BarFacts => ({ link: 'connected', reconnecting: false, state: { kind: 'idle' }, silentMs: 0, alarm: null, ...over });

  it('waits in amber for the first report, also once it is late', () => {
    expect(barState(f({ state: null }))).toEqual({ label: 'Warte auf Daten …', tone: 'warn' });
    expect(barState(f({ state: null, silentMs: 3000 }))).toEqual({ label: 'Warte auf Daten …', tone: 'warn' });
    expect(barAlarmed(f({ state: null }))).toBe(false);
  });

  it('reports that stop are amber first, red once they count as lost', () => {
    expect(barState(f({ silentMs: 2000 }))).toEqual({ label: 'Keine Daten von der Steuerung', tone: 'warn' });
    expect(barAlarmed(f({ silentMs: 2000 }))).toBe(false);
    expect(barState(f({ silentMs: 5000 }))).toEqual({ label: 'Keine Daten von der Steuerung', tone: 'danger' });
    expect(barAlarmed(f({ silentMs: 5000 }))).toBe(true);
  });

  it('keeps the start lock calm and an alarm red', () => {
    expect(barState(f({ state: { kind: 'alarm' } }))).toEqual({ label: 'Gesperrt', tone: 'warn' });
    expect(barAlarmed(f({ state: { kind: 'alarm' }, alarm: 'Endschalter ausgelöst' }))).toBe(true);
    expect(barState(f({ reconnecting: true, link: 'connecting' })).label).toBe('Verbindung verloren');
    expect(barState(f({ link: 'connecting' })).label).toBe('Verbinde …');
    expect(barState(f()).label).toBe('Bereit');
  });

  it('says "Unterbrochen" or "Alarm" at rest while a job is interrupted, never "Bereit"', () => {
    expect(barState(f({ interrupted: true }))).toEqual({ label: 'Unterbrochen', tone: 'warn' });
    expect(barState(f({ interrupted: true, state: { kind: 'alarm' }, alarm: 'Endschalter ausgelöst' }))).toEqual({ label: 'Alarm', tone: 'danger' });
    // Unlocked after the alarm: the fault no longer stands, amber.
    expect(barState(f({ interrupted: true, state: { kind: 'idle' }, alarm: null }))).toEqual({ label: 'Unterbrochen', tone: 'warn' });
    // Jogging or homing says so; a lost link says that first.
    expect(barState(f({ interrupted: true, state: { kind: 'jog' } })).label).toBe('Fährt (Jog)');
    expect(barState(f({ interrupted: true, state: { kind: 'home' } })).label).toBe('Referenzfahrt');
    expect(barState(f({ interrupted: true, reconnecting: true })).label).toBe('Verbindung verloren');
  });
});

describe('stopLook', () => {
  it('is a rim at rest, full while the controller moves or a cycle runs, grey without link', () => {
    expect(stopLook(false, { kind: 'run' }, true)).toBe('off');
    expect(stopLook(true, null, false)).toBe('rim');
    expect(stopLook(true, { kind: 'idle' }, false)).toBe('rim');
    expect(stopLook(true, { kind: 'alarm' }, false)).toBe('rim');
    for (const kind of ['run', 'jog', 'home'] as const) expect(stopLook(true, { kind }, false)).toBe('full');
    expect(stopLook(true, { kind: 'hold', code: 0 }, false)).toBe('full');
    expect(stopLook(true, { kind: 'door', code: 0 }, false)).toBe('full');
    expect(stopLook(true, { kind: 'idle' }, true)).toBe('full'); // job or probe cycle between two moves
  });
});
