import { describe, expect, it } from 'vitest';
import { startHoles } from './start-holes';

describe('start holes in the program header', () => {
  it('reads them in German and English, decimal comma or point', () => {
    const de = ['(Kerf Baustahl 20 mm)', '(Vorher bohren: 2 Startbohrungen D8 mm, Mass ab Tafelecke)', '(Startbohrung 1: X253,4 Y194)', '(Startbohrung 2: X383 Y194,5)', 'G17 G21 G90 G94'];
    expect(startHoles(de)).toEqual([
      [253.4, 194],
      [383, 194.5],
    ]);
    expect(startHoles(['%', '(Start hole 1: X10.5 Y-2)', 'G0 Z15'])).toEqual([[10.5, -2]]);
  });

  it('stops at the first machine line: a comment in the body is no start hole', () => {
    expect(startHoles(['G0 Z15', '(Startbohrung 1: X1 Y2)'])).toEqual([]);
    expect(startHoles(['(Kerf Baustahl 3 mm)', 'G17'])).toEqual([]);
  });
});
