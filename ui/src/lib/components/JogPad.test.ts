// The jog pad rendered as HTML (svelte/server) in both languages; decimals as the language writes them.
import { afterEach, describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import JogPad from './JogPad.svelte';
import { locale } from '../i18n/i18n.svelte';

afterEach(() => {
  locale.lang = 'de';
});

describe('jog pad', () => {
  it('speaks English', () => {
    locale.lang = 'en';
    const { body } = render(JogPad, { props: { enabled: true } });
    expect(body).toContain('aria-label="Step size"');
    expect(body).toContain('aria-label="Jog X+"');
    expect(body).toContain('Tap: one step · Hold: keep moving');
    expect(body).toContain('0.1');
    expect(body).not.toMatch(/Schrittweite|fahren|Tippen/);
  });

  it('speaks German', () => {
    const { body } = render(JogPad, { props: { enabled: true } });
    expect(body).toContain('aria-label="Schrittweite"');
    expect(body).toContain('0,1');
    expect(body).toContain('Tippen: ein Schritt · Halten: Dauerfahrt');
  });
});
