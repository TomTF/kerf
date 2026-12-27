// Schneiden and Bibliothek rendered as HTML (svelte/server) in both languages: the sheet dialog,
// the question before overwriting a library entry, and the empty library.
import { afterEach, describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import SheetDialog from './SheetDialog.svelte';
import SaveChoice from './SaveChoice.svelte';
import LibraryView from '../../views/LibraryView.svelte';
import { locale } from '../i18n/i18n.svelte';
import type { Question } from '../cam/keep';

const question: Question = { kind: 'from', item: { id: 1, uid: 'a', name: 'Halter', template: { kind: 'rect', w: 10, h: 10, r: 0 }, saved: '' } };
const choice = { question, many: true, onreplace: () => {}, onnew: () => {}, oncancel: () => {} };

afterEach(() => {
  locale.lang = 'de';
});

describe('cut and library texts', () => {
  it('speak English', () => {
    locale.lang = 'en';
    const sheet = render(SheetDialog, { props: { onclose: () => {} } }).body;
    expect(sheet).toContain('Width (X)');
    expect(sheet).toContain('Kerf measures everything from the front left corner (work zero).');
    expect(sheet).not.toMatch(/Breite|Nullpunkt|Fertig/);

    const save = render(SaveChoice, { props: choice }).body;
    expect(save).toContain('Overwrite "Halter" in the library?');
    expect(save).toContain('Save as new parts');
    expect(save).toContain('Cancel');
    expect(save).not.toMatch(/Bibliothek|Abbrechen/);

    const lib = render(LibraryView, { props: { onopensheet: () => {}, onmachine: () => {}, ondraw: () => {} } }).body;
    expect(lib).toContain('No parts saved yet.');
    expect(lib).toContain('Draw a part');
    expect(lib).not.toMatch(/Teil|gespeichert/);
  });

  it('speak German', () => {
    const save = render(SaveChoice, { props: { ...choice, many: false } }).body;
    expect(save).toContain('„Halter“ in der Bibliothek überschreiben?');
    expect(save).toContain('Als neues Teil speichern');
    expect(render(SheetDialog, { props: { onclose: () => {} } }).body).toContain('Kerf misst alles ab der Ecke links vorne (Nullpunkt).');
  });
});
