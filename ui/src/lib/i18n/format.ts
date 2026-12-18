/**
 * Numbers as the current language writes them: `446,15` in German, `446.15` in English. No
 * thousands separator: `1500` stays `1500`, so a German reader never takes `1,500` for 1,5.
 */
import { locale } from './i18n.svelte';

/** The decimal sign of the current language. */
export function decimalSign(): ',' | '.' {
  return locale.lang === 'de' ? ',' : '.';
}

/** Rounded to at most `max` decimals, without trailing zeros: 2.5 → `2,5` / `2.5`. */
export function num(v: number, max = 2): string {
  const f = 10 ** max;
  return String(Math.round(v * f) / f).replace('.', decimalSign());
}

/** Exactly `digits` decimals, so columns of numbers line up: 446.1 → `446,10` / `446.10`. */
export function fixed(v: number, digits: number): string {
  return v.toFixed(digits).replace('.', decimalSign());
}

/** A real minus sign (−) in place of the hyphen, as in the coordinate columns. */
export function minus(text: string): string {
  return text.replace('-', '−');
}
