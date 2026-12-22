/**
 * The themes there are. A new one: a line here, its block in themes.css, its name in the messages
 * (`settings.theme.names`). A light one also needs its colours for the start screen (index.html).
 */
export const THEMES = [
  { id: 'dark', scheme: 'dark' },
  { id: 'light', scheme: 'light' },
] as const satisfies readonly { id: string; scheme: 'dark' | 'light' }[];

export type ThemeId = (typeof THEMES)[number]['id'];
/** What the operator picks: a theme, or the one of the system. */
export type ThemeChoice = ThemeId | 'system';

/** Without a choice: as Kerf always looked. */
export const DEFAULT_THEME: ThemeId = 'dark';
/** The themes "as the system" switches between. */
export const SYSTEM_THEMES: Record<'dark' | 'light', ThemeId> = { dark: 'dark', light: 'light' };
/** The saved choice. public/splash.js reads it too, before this module loads. */
export const THEME_KEY = 'kerf.theme';

export const isThemeChoice = (v: unknown): v is ThemeChoice => v === 'system' || THEMES.some((t) => t.id === v);

/** The theme to show for a choice; an unknown one (a theme that is gone) counts as none. */
export function themeFor(choice: unknown, systemLight: boolean): ThemeId {
  if (!isThemeChoice(choice)) return DEFAULT_THEME;
  return choice === 'system' ? SYSTEM_THEMES[systemLight ? 'light' : 'dark'] : choice;
}
