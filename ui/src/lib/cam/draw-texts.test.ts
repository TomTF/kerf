// "Zeichnen" in both languages: template names and fields, sizes, notes after placing, the
// sketch's refusal (kept as a code, so it follows a switch), and the panels rendered as HTML.
import { afterEach, describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import { TEMPLATES, templateInfo, templateSize } from './catalog';
import { draw, placedNote } from './draw.svelte';
import { locale, m } from '../i18n/i18n.svelte';
import { addCon, addEnt, addPoint } from '../sketch/model';
import { sketch } from '../sketch/sketch.svelte';
import DrawView from '../../views/DrawView.svelte';

afterEach(() => {
  locale.lang = 'de';
  draw.mode = 'template';
});

describe('templates', () => {
  it('names a template and its fields in the language shown now', () => {
    const flange = templateInfo('flange');
    expect(flange.name).toBe('Flansch');
    expect(flange.fields.map((f) => f.label)).toContain('Lochkreis');
    locale.lang = 'en';
    expect(flange.name).toBe('Flange');
    expect(flange.fields.map((f) => f.label)).toEqual(['Outer diameter', 'Bore (0 = none)', 'Bolt circle', 'Hole diameter', 'Number of holes']);
  });

  it('has a name and a label for every template and field in both languages', () => {
    for (const lang of ['de', 'en'] as const) {
      locale.lang = lang;
      for (const t of TEMPLATES) {
        expect(t.name).toMatch(/\S/);
        for (const f of t.fields) expect(f.label).toMatch(/\S/);
      }
    }
  });

  it('writes sizes with the decimal sign of the language', () => {
    const ring = { kind: 'ring' as const, d: 120.5, dIn: 60 };
    expect(templateSize(ring)).toBe('⌀ 120,5 / 60');
    locale.lang = 'en';
    expect(templateSize(ring)).toBe('⌀ 120.5 / 60');
  });
});

describe('note after placing', () => {
  it('counts what was placed, with the plural of each language', () => {
    expect(placedNote(3, 3, 'set')).toBe('3 Sätze auf der Tafel.');
    expect(placedNote(1, 4, 'sign')).toBe('1 von 4 Schildern auf der Tafel, für 3 ist kein Platz.');
    expect(placedNote(1, 1)).toBe('1 Teil auf der Tafel.');
    locale.lang = 'en';
    expect(placedNote(3, 3, 'set')).toBe('3 sets on the sheet.');
    expect(placedNote(1, 4, 'sign')).toBe('1 of 4 signs on the sheet, no room for 3.');
    expect(placedNote(0, 2, 'lettering')).toBe('No free room left on the sheet. Make the sheet larger or remove parts.');
  });
});

describe('sketch refusal', () => {
  it('keeps a code, so the text follows a switch', () => {
    sketch.clear();
    const ok = sketch.change((s) => {
      const l = addEnt(s, { kind: 'line', a: addPoint(s, 0, 0), b: addPoint(s, 10, 0) });
      addCon(s, { kind: 'horizontal', e: l });
      addCon(s, { kind: 'vertical', e: l });
      addCon(s, { kind: 'length', e: l, value: 10 });
    });
    expect(ok).toBe(false);
    expect(sketch.message).toBe('conflict');
    expect(m().draw.sketch.conflict).toMatch(/^Geht nicht/);
    locale.lang = 'en';
    expect(m().draw.sketch.conflict).toMatch(/^Not possible/);
  });
});

describe('draw view', () => {
  it('speaks English', () => {
    locale.lang = 'en';
    const { body } = render(DrawView, { props: { onopensheet: () => {} } });
    for (const text of ['Template', 'Sketch', 'DXF file', 'Templates', 'Rectangle', 'Gusset', 'Dimensions', 'Width', 'Quantity', 'Add to sheet', 'Save to library'])
      expect(body).toContain(text);
    expect(body).not.toMatch(/Vorlage|Abmessungen|Breite|Anzahl|Auf die Tafel|Bibliothek/);
  });

  it('speaks English in the sketch, the text and the DXF panel', () => {
    locale.lang = 'en';
    const html = (mode: typeof draw.mode) => {
      draw.mode = mode;
      return render(DrawView, { props: { onopensheet: () => {} } }).body;
    };
    const sk = html('sketch');
    for (const text of ['Select', 'Line', 'Arc', 'Fit', 'Part from the sketch', 'Tap the start point', 'Grid']) expect(sk).toContain(text);
    expect(sk).not.toMatch(/Auswählen|Linie|Einpassen|Raster|antippen/);
    const tx = html('text');
    for (const text of ['Text and font', 'Letters', 'Sign', 'Height and spacing', 'Capital height', 'Letter spacing']) expect(tx).toContain(text);
    expect(tx).not.toMatch(/Schrift|Buchstaben|Höhe/);
    const dx = html('dxf');
    expect(dx).toContain('Open DXF file');
    expect(dx).toContain('Closed outlines become parts.');
    expect(dx).not.toMatch(/Zeichnung|öffnen/);
  });

  it('speaks German', () => {
    const { body } = render(DrawView, { props: { onopensheet: () => {} } });
    for (const text of ['Vorlage', 'Skizze', 'Vorlagen', 'Ronde', 'Abmessungen', 'Auf die Tafel', 'In Bibliothek speichern']) expect(body).toContain(text);
  });
});
