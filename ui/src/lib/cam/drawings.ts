/** Drawings for the tests, written as a CAD program writes them (DXF R12, mm). */

export const line = (x1: number, y1: number, x2: number, y2: number) => `0\nLINE\n8\n0\n10\n${x1}\n20\n${y1}\n11\n${x2}\n21\n${y2}\n`;
export const circle = (x: number, y: number, r: number) => `0\nCIRCLE\n8\n0\n10\n${x}\n20\n${y}\n40\n${r}\n`;
/** Counter-clockwise from `from` to `to` degrees. */
export const arc = (x: number, y: number, r: number, from: number, to: number) => `0\nARC\n8\n0\n10\n${x}\n20\n${y}\n40\n${r}\n50\n${from}\n51\n${to}\n`;

/** `unit`: false leaves it out of the file. */
export const dxf = (entities: string[], unit = true) =>
  `0\nSECTION\n2\nHEADER\n${unit ? '9\n$INSUNITS\n70\n4\n' : ''}0\nENDSEC\n0\nSECTION\n2\nENTITIES\n${entities.join('')}0\nENDSEC\n0\nEOF\n`;

const HALF = 10 * Math.sin(Math.PI / 3);
/** A D-shaped hole around x, y whose straight side ends `gap` mm short. */
export const openD = (x: number, y: number, gap: number, r = 10) => [arc(x, y, r, 60, 300), line(x + r / 2, y - (HALF * r) / 10, x + r / 2, y + (HALF * r) / 10 - gap)];

const outline = (w: number, h: number, top = 0) => [line(0, 0, w, 0), line(w, 0, w, h), line(w - top, h, 0, h), line(0, h, 0, 0)];
const corners = (w: number, h: number) => [circle(9, 9, 3), circle(w - 9, 9, 3), circle(9, h - 9, 3), circle(w - 9, h - 9, 3)];

/** 96 × 68 mm, four holes, and three places to look at: a gap, a line over the corner, a loose line. */
export const PLATE = [
  ...outline(96, 68),
  ...corners(96, 68),
  ...openD(28, 34, 0.8),
  line(56, 39, 83.2, 39),
  line(82, 39, 82, 29),
  line(82, 29, 56, 29),
  line(56, 29, 56, 39),
  line(35, 14, 49, 14),
];
/** The same plate with its outline open. */
export const OPEN_OUTLINE = [...outline(96, 68, 0.9), ...corners(96, 68), circle(48, 34, 12)];
/** A sieve: 40 holes that do not close, one of them by far. */
export const SIEVE = [
  ...outline(96, 68),
  ...Array.from({ length: 40 }, (_, i) => openD(9.5 + (i % 8) * 11, 10 + Math.floor(i / 8) * 12, i === 20 ? 2 : 0.3 + (i % 5) * 0.1, 3.3)).flat(),
];
