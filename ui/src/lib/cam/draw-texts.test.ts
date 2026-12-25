// "Zeichnen" in both languages: template names and fields, sizes, notes after placing, the
// sketch's refusal (kept as a code, so it follows a switch), and the panels rendered as HTML.
import { afterEach, describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import { TEMPLATES, templateInfo, templateSize } from './catalog';
import { draw, placedNote } from './draw.svelte';
import { locale, m } from '../i18n/i18n.svelte';
import { addCon, addEnt, addPoint, emptySketch } from '../sketch/model';
import { buildDemo, type DemoName } from '../sketch/samples';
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
    expect(placedNote(3, 3, 'set')).toBe('3 Sätze auf dem Blech.');
    expect(placedNote(1, 4, 'sign')).toBe('1 von 4 Schildern auf dem Blech, für 3 ist kein Platz.');
    expect(placedNote(1, 1)).toBe('1 Teil auf dem Blech.');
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
    for (const text of ['Template', 'Sketch', 'File', 'Templates', 'Rectangle', 'Gusset', 'Dimensions', 'Width', 'Quantity', 'Add to sheet', 'To library'])
      expect(body).toContain(text);
    expect(body).not.toMatch(/Vorlage|Abmessungen|Breite|Anzahl|Aufs Blech|Bibliothek/);
  });

  it('speaks English in the sketch, the text and the file panel', () => {
    locale.lang = 'en';
    const html = (mode: typeof draw.mode) => {
      draw.mode = mode;
      return render(DrawView, { props: { onopensheet: () => {} } }).body;
    };
    const sk = html('sketch');
    for (const text of ['Select', 'Line', 'Arc', 'Fit', 'Select several', 'Add to sheet']) expect(sk).toContain(text);
    expect(sk).not.toMatch(/Auswählen|Linie|Einpassen|Mehrere|Raster|antippen|Blech/);
    const tx = html('text');
    for (const text of ['Text and font', 'Letters', 'Sign', 'Height and spacing', 'Cap height', 'Letter spacing']) expect(tx).toContain(text);
    expect(tx).not.toMatch(/Schrift|Buchstaben|Höhe/);
    const dx = html('file');
    expect(dx).toContain('Open file');
    expect(dx).toContain('3D models as STEP from any CAD program');
    expect(dx).not.toMatch(/Zeichnung|öffnen/);
  });

  it('speaks German', () => {
    const { body } = render(DrawView, { props: { onopensheet: () => {} } });
    for (const text of ['Vorlage', 'Skizze', 'Vorlagen', 'Ronde', 'Abmessungen', 'Aufs Blech', 'In Bibliothek']) expect(body).toContain(text);
  });

  it('shows the pattern panels in both languages (Z3, Z3b, Z3c, Z3d)', () => {
    const html = (name: DemoName) => {
      const s = emptySketch();
      const v = buildDemo(name, s);
      sketch.load(s);
      if (v.copy) sketch.pickCopy(v.copy.pat, v.copy.index);
      else if (v.panel !== undefined) sketch.openPattern(v.panel);
      draw.mode = 'sketch';
      return render(DrawView, { props: { onopensheet: () => {} } }).body;
    };
    expect(html('row')).toContain('Muster aus Loch ⌀ 10');
    expect(html('row')).toContain('Rand zu Rand');
    expect(html('flange')).toContain('7 von 8 Löchern');
    expect(html('flange')).toContain('Zurückholen');
    expect(html('grid')).toContain('3 Löcher ragen über den Rand.');
    expect(html('grid')).toContain('4 × 3 Löcher, mittig');
    expect(html('copy')).toContain('Loch 4 von 7');
    expect(html('copy')).toContain('Dieses Loch auslassen');
    locale.lang = 'en';
    const en = ['row', 'flange', 'grid', 'copy'].map((n) => html(n as DemoName)).join('');
    for (const text of ['Pattern of hole ⌀ 10', 'Edge to edge', '7 of 8 holes', '3 holes go over the edge.', '4 × 3 holes, centered', 'Leave this hole out', 'Dissolve pattern'])
      expect(en).toContain(text);
    expect(en).not.toMatch(/Muster|Loch|Rand|Abstand|Kopie|auslassen|Vorlage/);
    sketch.clear();
  });
});

