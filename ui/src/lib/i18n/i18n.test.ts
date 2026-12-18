import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatMm, formatSeconds } from '../machine-format';
import { entryValue, keyOf, press, type Entry, type Key } from '../keypad';
import { formatOffset, formatVolts, jobThcTarget } from '../thc-format';
import { de } from './de';
import { en } from './en';
import { decimalSign, fixed, minus, num } from './format';
import { detectLang, LANG_KEY, locale, m, setLang } from './i18n.svelte';

afterEach(() => {
  locale.lang = 'de'; // as test-setup.ts leaves it for the other tests
  vi.unstubAllGlobals();
});

describe('language at start', () => {
  it('takes the saved choice first, else the system language', () => {
    expect(detectLang('en', 'de-AT')).toBe('en');
    expect(detectLang('de', 'en-US')).toBe('de');
    expect(detectLang(null, 'de-AT')).toBe('de');
    expect(detectLang(null, 'DE')).toBe('de');
    expect(detectLang(null, 'en-GB')).toBe('en');
    expect(detectLang(null, 'fr-FR')).toBe('en');
    expect(detectLang(null, undefined)).toBe('en');
    // Anything else saved (an old or broken value) counts as no choice.
    expect(detectLang('fr', 'de-DE')).toBe('de');
  });
});

describe('switching', () => {
  it('changes the texts at once and keeps the choice', () => {
    const saved = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => void saved.set(k, v) });
    expect(m().nav.machine).toBe('Maschine');
    setLang('en');
    expect(m().nav.machine).toBe('Machine');
    expect(saved.get(LANG_KEY)).toBe('en');
    expect(detectLang(saved.get(LANG_KEY) ?? null, 'de-AT')).toBe('en');
    setLang('de');
    expect(saved.get(LANG_KEY)).toBe('de');
  });

  it('works without storage', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => {
        throw new Error('private mode');
      },
    });
    setLang('en');
    expect(locale.lang).toBe('en');
  });

  it('has a text with values in both languages', () => {
    expect(de.run.contour(7, 12)).toBe('Kontur 7/12');
    expect(en.run.contour(7, 12)).toBe('Contour 7/12');
    expect(en.connection.scanQuestion('', '192.168.0.191')).toBe('Controller found at 192.168.0.191. Connect?');
  });
});

describe('numbers', () => {
  it('German: decimal comma', () => {
    expect(decimalSign()).toBe(',');
    expect(num(446.149)).toBe('446,15');
    expect(num(2.5, 1)).toBe('2,5');
    expect(num(1500)).toBe('1500');
    expect(fixed(446.1, 2)).toBe('446,10');
    expect(minus(fixed(-12, 2))).toBe('−12,00');
    expect(formatMm(446.15)).toBe('446,15');
    expect(formatMm(undefined)).toBe('–,––');
    expect(formatVolts(127.5)).toBe('127,5');
    expect(formatSeconds(550)).toBe('0,55');
    expect(formatOffset(0.42)).toBe('0,42 mm höher');
  });

  it('English: decimal point, no thousands separator', () => {
    locale.lang = 'en';
    expect(decimalSign()).toBe('.');
    expect(num(446.149)).toBe('446.15');
    expect(num(1500)).toBe('1500');
    expect(formatMm(446.15)).toBe('446.15');
    expect(formatMm(-3.5)).toBe('−3.50');
    expect(formatMm(undefined)).toBe('–.––');
    expect(formatVolts(127.5)).toBe('127.5');
    expect(formatSeconds(550)).toBe('0.55');
    expect(formatOffset(-0.18)).toBe('0.18 mm lower');
    expect(formatOffset(0)).toBe('none');
  });

  it('reads the THC set point of a job in either language', () => {
    expect(jobThcTarget('(Kerf)\n(THC-Soll: 127 V)\nG21')).toBe(127);
    expect(jobThcTarget('(Kerf)\n(THC target: 127.5 V)\nG21')).toBe(127.5);
  });
});

describe('keypad in English', () => {
  const EN = { int: false, signed: true, sep: '.' as const };
  function type(keys: Key[]): string {
    let e: Entry = { text: '2', fresh: true };
    for (const k of keys) e = press(e, k, EN);
    return e.text;
  }

  it('types a decimal point and reads it', () => {
    expect(type(['1', '2', ',', '5'])).toBe('12.5');
    expect(type([','])).toBe('0.');
    expect(type(['1', ',', '2', '3', '4'])).toBe('1.23');
    expect(type(['-', '3', ',', '5'])).toBe('-3.5');
    expect(entryValue('12.5')).toBe(12.5);
    expect(entryValue('-3.5')).toBe(-3.5);
    expect(entryValue('.')).toBeNaN();
  });

  it('takes "." as the decimal key in both languages, "," only in German', () => {
    expect(keyOf('.', '.')).toBe(',');
    expect(keyOf(',', '.')).toBeNull();
    expect(keyOf('.', ',')).toBe(',');
    expect(keyOf(',', ',')).toBe(',');
  });
});
