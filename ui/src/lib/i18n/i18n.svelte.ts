/**
 * The UI language. `m()` returns the texts of the current language; it reads reactive state, so
 * a component or a `$derived` that calls it follows a switch, and plain .ts logic (checks,
 * preflight) can call it without the language passed in. See README.md in this folder.
 */
import { de, type Messages } from './de';
import { en } from './en';

export type Lang = 'de' | 'en';
export const LANGS: readonly Lang[] = ['de', 'en'];
/** Each language named in itself, so a reader finds theirs whatever is shown. */
export const LANG_NAMES: Record<Lang, string> = { de: 'Deutsch', en: 'English' };
/** The operator's choice; without one the system language decides. */
export const LANG_KEY = 'kerf.lang';

const MESSAGES: Record<Lang, Messages> = { de, en };

const isLang = (v: unknown): v is Lang => v === 'de' || v === 'en';

/** The saved choice, else German for a German system and English for any other. */
export function detectLang(saved: string | null, system: string | undefined): Lang {
  if (isLang(saved)) return saved;
  return system?.toLowerCase().startsWith('de') ? 'de' : 'en';
}

function savedLang(): string | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(LANG_KEY);
  } catch {
    return null;
  }
}

/** At start: `?lang=en|de` (browser preview, screenshots; not saved), else as detectLang says. */
function startLang(): Lang {
  const param = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('lang');
  if (isLang(param)) return param;
  return detectLang(savedLang(), typeof navigator === 'undefined' ? undefined : navigator.language);
}

class Locale {
  lang = $state<Lang>(startLang());
}

export const locale = new Locale();

/** The texts of the current language. */
export function m(): Messages {
  return MESSAGES[locale.lang];
}

/**
 * A name from the cut table (a German data key such as `Baustahl`) as the current language
 * shows it; a name the messages do not know (an own entry) as it is.
 */
export function dataName(key: string): string {
  return (m().data as Record<string, string | undefined>)[key] ?? key;
}

/** Switches the language and keeps the choice for the next start. */
export function setLang(lang: Lang) {
  locale.lang = lang;
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(LANG_KEY, lang);
  } catch {
    // No storage (private mode): the choice holds until the app closes.
  }
}
