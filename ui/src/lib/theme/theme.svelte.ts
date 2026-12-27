/**
 * The theme on screen. It is set as `data-theme` on <html>, and themes.css does the rest; only a
 * picture drawn on a canvas has to read `theme.current`, so it draws again after a switch.
 */
import { DEFAULT_THEME, isThemeChoice, THEME_KEY, THEMES, themeFor, type ThemeChoice, type ThemeId } from './themes';
import { kept } from '../store/kept';

function saved(): string | null {
  try {
    return typeof localStorage === 'undefined' ? null : kept.getItem(THEME_KEY);
  } catch {
    return null;
  }
}

/** At start: `?theme=light` (browser preview, screenshots; not saved), else the saved choice. */
function startChoice(): ThemeChoice {
  const param = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('theme');
  for (const v of [param, saved()]) if (isThemeChoice(v)) return v;
  return DEFAULT_THEME;
}

const system = typeof matchMedia === 'undefined' ? null : matchMedia('(prefers-color-scheme: light)');

class Theme {
  choice = $state<ThemeChoice>(startChoice());
  /** The system is set to light. */
  systemLight = $state(system?.matches ?? false);
  current = $derived<ThemeId>(themeFor(this.choice, this.systemLight));
}

export const theme = new Theme();

/** The page, and in the app the window's title bar. */
function show() {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.theme = theme.current;
  const tauri = (window as { __TAURI_INTERNALS__?: { invoke(cmd: string, args: unknown): Promise<unknown> } }).__TAURI_INTERNALS__;
  // None: the window follows the system again, and with it what `prefers-color-scheme` says.
  const value = theme.choice === 'system' ? null : THEMES.find((t) => t.id === theme.current)!.scheme;
  tauri?.invoke('plugin:window|set_theme', { label: 'main', value }).catch(() => {});
}

system?.addEventListener('change', (e) => {
  theme.systemLight = e.matches;
  if (theme.choice === 'system') show();
});
show();

/** Switches the theme and keeps the choice for the next start. */
export function setTheme(choice: ThemeChoice) {
  theme.choice = choice;
  show();
  try {
    if (typeof localStorage !== 'undefined') kept.setItem(THEME_KEY, choice);
  } catch {
    // No storage (private mode): the choice holds until the app closes.
  }
}
