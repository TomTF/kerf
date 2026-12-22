// Every theme has every role, and what has to be read can be read (WCAG contrast).
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { de } from '../i18n/de';
import { en } from '../i18n/en';
import { setTheme, theme } from './theme.svelte';
import { DEFAULT_THEME, THEME_KEY, THEMES, themeFor } from './themes';

type Fs = { readFileSync(p: string, e: string): string; readdirSync(p: string, o: { recursive: true }): string[] };
let fs: Fs;
let roles: Record<string, Record<string, string>>;
beforeAll(async () => {
  const name = 'node:fs';
  fs = (await import(/* @vite-ignore */ name)) as Fs;
  roles = {};
  const css = fs.readFileSync('ui/src/lib/theme/themes.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const [, id, block] of css.matchAll(/\[data-theme='([\w-]+)'\]\s*\{([^}]*)\}/g)) {
    roles[id!] = Object.fromEntries([...block!.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, k, v]) => [k, v!.trim()]));
    roles[id!]!['color-scheme'] = /color-scheme:\s*(\w+)/.exec(block!)![1]!;
  }
});

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

describe('the themes', () => {
  it('each have a block with the same roles, a name in both languages and their scheme', () => {
    expect(Object.keys(roles).sort()).toEqual(THEMES.map((t) => t.id).sort());
    for (const t of THEMES) {
      expect(Object.keys(roles[t.id]!).sort(), t.id).toEqual(Object.keys(roles.dark!).sort());
      expect(roles[t.id]!['color-scheme']).toBe(t.scheme);
      expect(de.settings.theme.names[t.id]).toBeTruthy();
      expect(en.settings.theme.names[t.id]).toBeTruthy();
    }
  });

  for (const { id } of THEMES) {
    it(`${id}: words are readable on every ground, lines of a picture stand out`, () => {
      const c = roles[id]!;
      const low: string[] = [];
      const need = (least: number, fg: string, ...on: string[]) => {
        for (const bg of on) {
          const v = contrast(c[fg]!, c[bg]!);
          if (v < least) low.push(`${fg} on ${bg}: ${v.toFixed(2)}, not ${least}`);
        }
      };
      const grounds = ['--bg', '--bg-rail', '--surface', '--surface-2', '--surface-3', '--canvas'];
      for (const fg of ['--text', '--text-2', '--text-muted', '--accent', '--accent-strong', '--ok', '--warn', '--danger', '--sim']) need(4.5, fg, ...grounds);
      need(4.5, '--text', '--band-on', '--chip', '--accent-bg', '--accent-bg-strong', '--danger-bg');
      need(4.5, '--text-muted', '--band', '--accent-bg');
      need(4.5, '--accent-strong', '--accent-bg');
      need(4.5, '--danger', '--danger-bg');
      need(4.5, '--sim', '--sim-bg');
      need(4.5, '--on-accent', '--accent');
      need(4.5, '--arc', '--surface');
      need(4.5, '--on-ok', '--ok-fill');
      need(4.5, '--text', '--button', '--button-quiet', '--field');
      need(4.5, '--text-muted', '--field', '--hover');
      need(4.5, '--accent', '--accent-bg');
      need(4.5, '--arc-text', '--canvas', '--sheet');
      // Weiter and Stopp stand side by side: apart in lightness, also for the colour-blind.
      need(1.6, '--ok-fill', '--danger');
      // Buttons without a rim: seen by their surface alone.
      need(1.15, '--button', '--bg', '--bg-rail');
      need(4.5, '--on-warn', '--warn-fill');
      need(4.5, '--on-danger', '--danger');
      need(3, '--done', '--sheet', '--canvas');
      need(4.5, '--text', '--chosen', '--paper');
      need(4.5, '--text-muted', '--chosen');
      need(3, '--knob', '--track-off');
      for (const fg of ['--done', '--arc', '--laser', '--accent', '--warn', '--danger']) need(3, fg, '--surface');
      for (const fg of ['--arc', '--laser', '--accent']) need(3, fg, '--canvas');
      expect(low).toEqual([]);
    });

    it(`${id}: a contour still to cut stands apart from a cut one`, () => {
      expect(contrast(roles[id]!['--text-2']!, roles[id]!['--done']!)).toBeGreaterThan(1.5);
    });
  }

  it('are the only place with colours, so a new theme reaches everything', () => {
    // The material swatches show steel, stainless and aluminium: real colours, the same in every theme.
    const own = ['lib/components/MaterialSwatch.svelte'];
    const found = fs
      .readdirSync('ui/src', { recursive: true })
      .map((f) => f.replaceAll('\\', '/'))
      .filter((f) => /\.(svelte|css)$/.test(f) && f !== 'lib/theme/themes.css' && !f.includes('node_modules') && !own.includes(f))
      .flatMap((f) => {
        const style = f.endsWith('.css') ? fs.readFileSync(`ui/src/${f}`, 'utf8') : (/<style[\s\S]*<\/style>/.exec(fs.readFileSync(`ui/src/${f}`, 'utf8'))?.[0] ?? '');
        const colour = /#[0-9a-f]{3,8}\b(?! calc\()|\b(rgb|rgba|hsl|hsla|oklch)\(|:\s*(white|black)\b/gi;
        return style
          .replace(/\/\*[\s\S]*?\*\//g, '')
          .split('\n')
          .filter((l) => !l.includes('mask-image') && colour.test(l))
          .map((l) => `${f}: ${l.trim()}`);
      });
    expect(found).toEqual([]);
  });

  it('use only roles there are', () => {
    const known = new Set(Object.keys(roles.dark!));
    const base = fs.readFileSync('ui/src/lib/theme/tokens.css', 'utf8');
    for (const [, k] of base.matchAll(/(--[\w-]+):/g)) known.add(k!);
    const missing = new Set<string>();
    const files = fs.readdirSync('ui/src', { recursive: true }).filter((n) => /\.(svelte|css)$/.test(n) && !n.includes('node_modules'));
    const texts = files.map((f) => [f, fs.readFileSync(`ui/src/${f}`, 'utf8')] as const);
    // Set by a component for the ones inside it.
    for (const [, text] of texts) for (const [, k] of text.matchAll(/(?:^|[\s;{])(?:style:)?(--[\w-]+)[:=]/gm)) known.add(k!);
    for (const [f, text] of texts) {
      for (const [, k, rest] of text.matchAll(/var\((--[\w-]+)(,?)/g)) {
        if (!known.has(k!) && !rest) missing.add(`${f}: ${k}`);
      }
    }
    expect([...missing]).toEqual([]);
  });

  it('light ones have their start screen, painted before the themes load', () => {
    const page = fs.readFileSync('ui/index.html', 'utf8');
    for (const t of THEMES.filter((x) => x.scheme === 'light')) {
      expect(page).toContain(`[data-theme='${t.id}']`);
      expect(page).toContain(roles[t.id]!['--bg']!);
    }
    const splash = fs.readFileSync('ui/public/splash.js', 'utf8');
    expect(splash).toContain(`'${THEME_KEY}'`);
  });
});

describe('the choice', () => {
  afterEach(() => {
    setTheme(DEFAULT_THEME);
    vi.unstubAllGlobals();
  });

  it('is dark without one, follows the system only when asked to', () => {
    expect(themeFor(null, true)).toBe('dark');
    expect(themeFor('gone', true)).toBe('dark');
    expect(themeFor('light', false)).toBe('light');
    expect(themeFor('system', true)).toBe('light');
    expect(themeFor('system', false)).toBe('dark');
  });

  it('holds at once and is kept', () => {
    const saved = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => void saved.set(k, v) });
    setTheme('light');
    expect(theme.current).toBe('light');
    expect(saved.get(THEME_KEY)).toBe('light');
    setTheme('system');
    theme.systemLight = true;
    expect(theme.current).toBe('light');
    theme.systemLight = false;
    expect(theme.current).toBe('dark');
    expect(saved.get(THEME_KEY)).toBe('system');
  });
});
