/**
 * The keypad of NumberField: what a key does to the entry, and what the entry means. The entry
 * is text as shown (`-12,5`, in English `-12.5`), so a half-typed value such as `-` or `3,`
 * stays as typed.
 */

export interface Entry {
  text: string;
  /** The first key replaces the old value, later keys append. */
  fresh: boolean;
}

/** `,` the decimal key (whatever sign it types), `del` backspace, `±` the sign, `-` the minus typed on a keyboard. */
export type Key = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | ',' | 'del' | '±' | '-';

export interface KeypadRules {
  /** Whole numbers only: no comma. */
  int: boolean;
  /** Negative values are allowed (min < 0). */
  signed: boolean;
  /** The decimal sign the entry shows: `,` (default) or `.` (English). */
  sep?: ',' | '.';
}

/** At most this many digits, and this many after the decimal sign. */
const MAX_DIGITS = 7;
const MAX_DECIMALS = 2;

/** The entry after `key`; the same entry when the key does nothing here. */
export function press(e: Entry, key: Key, rules: KeypadRules): Entry {
  const { text, fresh } = e;
  const sep = rules.sep ?? ',';
  const minus = text.startsWith('-');
  const body = minus ? text.slice(1) : text;
  switch (key) {
    case 'del':
      return { text: fresh ? '' : text.slice(0, -1), fresh: false };
    case '±':
      // Flips the shown value too: 5 becomes -5 without typing it again.
      if (!rules.signed) return e;
      return { text: minus ? body : `-${body}`, fresh: false };
    case '-':
      // On a keyboard the minus comes first: it starts a new negative value.
      if (!rules.signed) return e;
      return fresh ? { text: '-', fresh: false } : press(e, '±', rules);
    case ',':
      if (rules.int) return e;
      if (fresh) return { text: `0${sep}`, fresh: false };
      if (body.includes(sep)) return e;
      return { text: `${minus ? '-' : ''}${body || '0'}${sep}`, fresh: false };
    default: {
      const digits = fresh ? key : body === '0' ? key : body + key;
      const decimals = digits.split(sep)[1];
      if (digits.replace(sep, '').length > MAX_DIGITS || (decimals && decimals.length > MAX_DECIMALS)) return e;
      return { text: `${!fresh && minus ? '-' : ''}${digits}`, fresh: false };
    }
  }
}

/** The value of the entry, with either decimal sign; NaN while it is not a number yet (``, `-`, `,`). */
export function entryValue(text: string): number {
  const body = text.startsWith('-') ? text.slice(1) : text;
  if (body === '' || body === ',' || body === '.') return NaN;
  return Number(text.replace(',', '.'));
}

/**
 * The keyboard key as a keypad key; null for keys the keypad does not take. `.` is the decimal
 * key in both languages (the numeric keypad's key); `,` only where it is the decimal sign: in
 * English it separates thousands, and `1,500` must not become 1.5.
 */
export function keyOf(key: string, sep: ',' | '.' = ','): Key | null {
  if (/^[0-9]$/.test(key)) return key as Key;
  if (key === '.' || (key === ',' && sep === ',')) return ',';
  if (key === '-') return '-';
  if (key === 'Backspace') return 'del';
  return null;
}
