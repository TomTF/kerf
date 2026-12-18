import { describe, expect, it } from 'vitest';
import { entryValue, keyOf, press, type Entry, type Key } from './keypad';

const PLAIN = { int: false, signed: false };
const SIGNED = { int: false, signed: true };

/** Types `keys` into a fresh entry showing `shown`. */
function type(keys: Key[], rules = SIGNED, shown = '2'): string {
  let e: Entry = { text: shown, fresh: true };
  for (const k of keys) e = press(e, k, rules);
  return e.text;
}

describe('keypad', () => {
  it('types numbers as before: the first key replaces, at most two decimals', () => {
    expect(type(['1', '2', ',', '5'], PLAIN)).toBe('12,5');
    expect(type([','], PLAIN)).toBe('0,');
    expect(type(['0', '7'], PLAIN)).toBe('7');
    expect(type(['1', ',', '2', '3', '4'], PLAIN)).toBe('1,23');
    expect(type(['1', '2', '3', '4', '5', '6', '7', '8'], PLAIN)).toBe('1234567');
    expect(type([',', '5'], { int: true, signed: false })).toBe('5');
    expect(type(['del'], PLAIN)).toBe('');
  });

  it('takes a minus only where negative values are allowed', () => {
    expect(type(['-', '5'], PLAIN)).toBe('5');
    expect(type(['±'], PLAIN)).toBe('2');
    expect(entryValue(type(['-', '5'], PLAIN))).toBe(5);
  });

  it('types a negative value with "-" first, as on a keyboard', () => {
    expect(type(['-', '1', '2', ',', '5'])).toBe('-12,5');
    expect(entryValue('-12,5')).toBe(-12.5);
    expect(type(['-', ','])).toBe('-0,');
    expect(type(['-', '0', '3'])).toBe('-3');
  });

  it('flips the sign with ±, also of the value shown', () => {
    expect(type(['±'])).toBe('-2');
    expect(type(['±', '±'])).toBe('2');
    expect(type(['4', ',', '5', '±'])).toBe('-4,5');
    // "-" after digits flips too.
    expect(type(['4', '-'])).toBe('-4');
  });

  it('a half-typed value is not a number yet', () => {
    expect(entryValue('')).toBeNaN();
    expect(entryValue('-')).toBeNaN();
    expect(entryValue(',')).toBeNaN();
    expect(entryValue('-,')).toBeNaN();
    expect(entryValue('3,')).toBe(3);
    expect(entryValue('-0,5')).toBe(-0.5);
  });

  it('deletes the minus last', () => {
    expect(type(['-', '5', 'del'])).toBe('-');
    expect(type(['-', '5', 'del', 'del'])).toBe('');
  });

  it('reads the keyboard', () => {
    expect(keyOf('7')).toBe('7');
    expect(keyOf('.')).toBe(',');
    expect(keyOf('-')).toBe('-');
    expect(keyOf('Backspace')).toBe('del');
    expect(keyOf('Enter')).toBeNull();
    expect(keyOf('a')).toBeNull();
  });
});
