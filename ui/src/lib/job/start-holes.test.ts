import { describe, expect, it } from 'vitest';
import { bendPoints, isEdgeStart, startHoles } from './start-holes';

describe('start holes in the program header', () => {
  it('reads them in German and English, decimal comma or point', () => {
    const de = ['(Kerf Baustahl 20 mm)', '(Vorher bohren: 2 Startbohrungen D8 mm, Mass ab Tafelecke)', '(Startbohrung 1: X253,4 Y194)', '(Startbohrung 2: X383 Y194,5)', 'G17 G21 G90 G94'];
    expect(startHoles(de)).toEqual([
      [253.4, 194],
      [383, 194.5],
    ]);
    expect(startHoles(['%', '(Start hole 1: X10.5 Y-2)', 'G0 Z15'])).toEqual([[10.5, -2]]);
  });

  it('knows a job that starts at the sheet edge from its header', () => {
    expect(isEdgeStart(['%', '(Vorschub 170 mm/min, Schnitthoehe 1,5 mm, kein Einstechen: Anschnitt an der Blechkante, Wartezeit 1,5 s)', 'G17'])).toBe(true);
    expect(isEdgeStart(['(Feed 170 mm/min, cut height 1.5 mm, no pierce: edge start, wait 1.5 s)'])).toBe(true);
    expect(isEdgeStart(['(Kerf Baustahl 3 mm)', 'G17', '(kein Einstechen: Anschnitt an der Blechkante)'])).toBe(false);
  });

  it('lists the dots on bend lines apart from them', () => {
    const both = ['(Startbohrung 1: X1 Y2)', '(Biegepunkt 1: X50 Y25,5)', '(Bend point 2: X50 Y-3.5)', 'G17', '(Biegepunkt 3: X1 Y1)'];
    expect(startHoles(both)).toEqual([[1, 2]]);
    expect(bendPoints(both)).toEqual([[50, 25.5], [50, -3.5]]);
  });

  it('stops at the first machine line: a comment in the body is no start hole', () => {
    expect(startHoles(['G0 Z15', '(Startbohrung 1: X1 Y2)'])).toEqual([]);
    expect(startHoles(['(Kerf Baustahl 3 mm)', 'G17'])).toEqual([]);
  });
});
