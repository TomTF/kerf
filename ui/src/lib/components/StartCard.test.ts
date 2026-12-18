// The start card rendered as HTML (svelte/server), in both languages: the first screen is the
// one where a reader must understand the words, and find the language switch.
import { afterEach, describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import StartCard from './StartCard.svelte';
import { locale } from '../i18n/i18n.svelte';

const props = { ondraw: () => {}, onaddress: () => {} };

afterEach(() => {
  locale.lang = 'de';
});

describe('start card', () => {
  it('speaks English', () => {
    locale.lang = 'en';
    const { body } = render(StartCard, { props });
    expect(body).toContain('What do you want to work with?');
    expect(body).toContain('Connect to machine');
    expect(body).toContain('Try without a machine');
    expect(body).toContain('Draw first');
    expect(body).not.toMatch(/Womit|Ohne Maschine|Erst zeichnen/);
  });

  it('speaks German, and offers both languages in their own words', () => {
    const { body } = render(StartCard, { props });
    expect(body).toContain('Womit möchtest du arbeiten?');
    expect(body).toContain('Ohne Maschine ausprobieren');
    expect(body).toMatch(/lang="de"[^>]*>\s*Deutsch/);
    expect(body).toMatch(/lang="en"[^>]*>\s*English/);
    expect(body).toMatch(/aria-checked="true"[^>]*>\s*Deutsch|lang="de"[^>]*aria-checked="true"/);
  });
});
