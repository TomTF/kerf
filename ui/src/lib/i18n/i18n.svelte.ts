/**
 * The UI language. `m()` returns the texts of the current language; it reads reactive state, so
 * a component or a `$derived` that calls it follows a switch, and plain .ts logic (checks,
 * preflight) can call it without the language passed in. See README.md in this folder.
 */
import type { Messages } from './de';
import { LANGS, LANGUAGES, type Lang, type Language, type OwnText } from './languages';
import { kept } from '../store/kept';

export { LANGS, type Lang };
/** The operator's choice; without one the system language decides. */
export const LANG_KEY = 'kerf.lang';

const isLang = (v: unknown): v is Lang => (LANGS as readonly unknown[]).includes(v);

/** The saved choice, else the language of the system, else English. */
export function detectLang(saved: string | null, system: string | undefined): Lang {
  if (isLang(saved)) return saved;
  const own = system?.toLowerCase().split('-')[0];
  return isLang(own) ? own : 'en';
}

function savedLang(): string | null {
  try {
    return typeof localStorage === 'undefined' ? null : kept.getItem(LANG_KEY);
  } catch {
    return null;
  }
}

/** At start: `?lang=en` (browser preview, screenshots; not saved), else as detectLang says. */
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
  return language().messages;
}

/** The current language with what goes with it: its name, its decimal sign. */
export function language(): Language {
  return LANGUAGES[locale.lang];
}

/** A text kept beside its data, in the current language; English where it has none of its own. */
export function own(text: OwnText): string {
  return text[locale.lang] ?? text.en;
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
    if (typeof localStorage !== 'undefined') kept.setItem(LANG_KEY, lang);
  } catch {
    // No storage (private mode): the choice holds until the app closes.
  }
}
