import page from '../../../index.html?raw';
import { afterEach, describe, expect, it } from 'vitest';
import { own, locale } from './i18n.svelte';
import { filled, LANGS, LANGUAGES } from './languages';

afterEach(() => {
  locale.lang = 'de';
});

describe('a language with gaps', () => {
  const base = {
    title: 'Sheet',
    parts: (n: number) => (n === 1 ? '1 part' : `${n} parts`),
    dialog: { ok: 'Apply', cancel: 'Cancel', more: { note: 'Note' } },
    list: ['a', 'b'],
  };

  it('shows its own texts and the English ones in between', () => {
    const t = filled(base, { title: 'Tôle', parts: (n) => `${n} pièces`, dialog: { cancel: 'Annuler', more: {} } });
    expect(t.title).toBe('Tôle');
    expect(t.parts(1)).toBe('1 pièces');
    expect(t.dialog).toEqual({ ok: 'Apply', cancel: 'Annuler', more: { note: 'Note' } });
    expect(t.list).toEqual(['a', 'b']);
    expect(base.dialog.cancel).toBe('Cancel');
  });

  it('a text set to undefined is a gap too', () => {
    expect(filled(base, { title: undefined }).title).toBe('Sheet');
  });
});

describe('every language', () => {
  it('has its words below the logo, or splash.js would not know it', () => {
    const words = /<p id="splash-words"([^>]*)>/.exec(page)![1]!;
    expect([...words.matchAll(/data-(\w+)="[^"]+"/g)].map((x) => x[1]).sort()).toEqual(LANGS.filter((l) => l !== 'de').sort());
  });

  it('is named in itself and has every text', () => {
    for (const l of LANGS) {
      expect(LANGUAGES[l].name).not.toBe('');
      expect(Object.keys(LANGUAGES[l].messages).sort()).toEqual(Object.keys(LANGUAGES.de.messages).sort());
    }
  });
});

it('a text beside its data shows in English where the language has none', () => {
  expect(own({ de: 'dünn', en: 'thin' })).toBe('dünn');
  locale.lang = 'en';
  expect(own({ de: 'dünn', en: 'thin' })).toBe('thin');
  expect(own({ de: 'dünn', en: 'thin', en2: 'x' })).toBe('thin');
});
