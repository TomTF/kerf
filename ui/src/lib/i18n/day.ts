/** Days as the operator says them: today, yesterday, else the date; the year only when it is another one. */
import { locale, m } from './i18n.svelte';

const midnight = (ms: number) => new Date(ms).setHours(0, 0, 0, 0);

/** `long`: `Samstag, 19. Dezember`; `short`: `Sa., 19. Dez.`; `date`: `19. Dezember`; `brief`: `19. Dez.` */
export type DayStyle = 'long' | 'short' | 'date' | 'brief';

export function dateText(ms: number, style: DayStyle = 'long', now = Date.now()): string {
  const d = new Date(ms);
  return new Intl.DateTimeFormat(locale.lang, {
    ...(style === 'long' || style === 'short' ? { weekday: style } : {}),
    day: 'numeric',
    month: style === 'brief' || style === 'short' ? 'short' : 'long',
    ...(d.getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' }),
  }).format(d);
}

/** With `inText` it stands within a sentence: `heute`. */
export function dayText(ms: number, style: DayStyle = 'long', now = Date.now(), inText = false): string {
  const t = m().days;
  // Rounded: a day with a clock change has 23 or 25 hours.
  const back = Math.round((midnight(now) - midnight(ms)) / 86_400_000);
  const word = back === 0 ? t.today : back === 1 ? t.yesterday : null;
  if (word) return inText ? word.toLowerCase() : word;
  return dateText(ms, style, now);
}
