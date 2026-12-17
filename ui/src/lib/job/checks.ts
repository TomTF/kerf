/**
 * Checks before a job runs. Errors block the start; hints only inform.
 * Texts are German because they go straight to the operator.
 */
import { TRAVEL } from '../machine-limits';
import type { Box, Program, Vec3 } from './program';

export interface Finding {
  level: 'error' | 'hint';
  text: string;
  line?: number;
  contour?: number;
}

export interface CheckResult {
  findings: Finding[];
  /** One entry per check, for the checklist in the simulation view. */
  summary: { label: string; ok: boolean; level: 'error' | 'hint' }[];
}

export function checkProgram(p: Program, wco: Vec3 | null): CheckResult {
  const findings: Finding[] = [];

  for (const pr of p.problems) findings.push({ level: 'error', text: pr.text, line: pr.line });
  if (!p.moves.length) findings.push({ level: 'error', text: 'Der Job enthält keine Bewegungen.' });

  // 1. Inside the machine travel.
  const travel = checkTravel(p, wco);
  findings.push(...travel);

  // 2. Every pierce probed first, THC off before torch off, torch off at the end.
  for (const c of p.contours) {
    if (!c.probed) findings.push({ level: 'error', text: `Kontur ${c.index + 1}: Zündung ohne vorheriges Antasten.`, line: c.firstLine, contour: c.index });
  }
  for (const c of p.thcOnAtTorchOff) findings.push({ level: 'error', text: `Kontur ${c + 1}: THC ist beim Abschalten des Brenners noch an.`, contour: c });
  if (p.torchOnAtEnd) findings.push({ level: 'error', text: 'Am Ende des Jobs ist der Brenner noch an (M5 fehlt).' });

  // 3. Inner contours before the outer contour around them.
  const order = checkOrder(p);
  findings.push(...order);

  // 4. Rapids across parts that are already cut (they can tip up and catch the torch).
  const rapids = checkRapidsOverParts(p);
  findings.push(...rapids);

  const procFindings = findings.filter((f) => !travel.includes(f) && !order.includes(f) && !rapids.includes(f));
  return {
    findings,
    summary: [
      { label: wco ? 'Alle Bahnen im Verfahrweg' : 'Job passt auf den Tisch (Nullpunkt noch nicht gesetzt)', ok: travel.length === 0, level: 'error' },
      { label: 'Jede Zündung mit Antasten, THC aus vor M5', ok: procFindings.every((f) => f.level !== 'error'), level: 'error' },
      { label: 'Innenkonturen vor Außenkonturen', ok: order.length === 0, level: 'hint' },
      { label: 'Kein Eilgang über geschnittene Teile', ok: rapids.length === 0, level: 'hint' },
    ],
  };
}

function checkTravel(p: Program, wco: Vec3 | null): Finding[] {
  if (!p.bounds) return [];
  const b = p.bounds;
  if (!wco) {
    const w = b.maxX - b.minX;
    const h = b.maxY - b.minY;
    const fits = w <= TRAVEL.x[1] - TRAVEL.x[0] && h <= TRAVEL.y[1] - TRAVEL.y[0];
    return fits ? [] : [{ level: 'error', text: `Der Job ist ${fmt(w)} × ${fmt(h)} mm groß und passt nicht auf den Tisch.` }];
  }
  const out: Finding[] = [];
  const axis = (name: string, lo: number, hi: number, [min, max]: readonly [number, number]) => {
    if (lo < min - 1e-6 || hi > max + 1e-6) {
      out.push({ level: 'error', text: `${name} verlässt den Verfahrweg (${fmt(lo)} … ${fmt(hi)} mm, erlaubt ${min} … ${max}). Nullpunkt prüfen.` });
    }
  };
  axis('X', b.minX + wco[0], b.maxX + wco[0], TRAVEL.x);
  axis('Y', b.minY + wco[1], b.maxY + wco[1], TRAVEL.y);
  if (p.zRange) axis('Z', p.zRange[0] + wco[2], p.zRange[1] + wco[2], TRAVEL.z);
  return out;
}

function contains(outer: Box, inner: Box): boolean {
  return outer.minX < inner.minX && outer.minY < inner.minY && outer.maxX > inner.maxX && outer.maxY > inner.maxY;
}

function checkOrder(p: Program): Finding[] {
  const out: Finding[] = [];
  for (const outer of p.contours) {
    const late = p.contours.find((inner) => inner.index > outer.index && contains(outer.bbox, inner.bbox));
    if (late) {
      out.push({
        level: 'hint',
        text: `Kontur ${late.index + 1} liegt innerhalb von Kontur ${outer.index + 1}, wird aber danach geschnitten. Das Teil kann sich vorher lösen.`,
        contour: late.index,
      });
    }
  }
  return out;
}

function checkRapidsOverParts(p: Program): Finding[] {
  // Only outer contours are parts; holes inside them are not.
  const parts = p.contours.filter((c) => !p.contours.some((o) => o !== c && contains(o.bbox, c.bbox)));
  const out: Finding[] = [];
  for (const part of parts) {
    const crossing = p.moves.find(
      (mv) => mv.kind === 'rapid' && mv.t0 >= part.t1 && segmentCrossesBox(mv.from, mv.to, shrink(part.bbox, 1)),
    );
    if (crossing) {
      out.push({
        level: 'hint',
        text: `Ein Eilgang nach Kontur ${part.index + 1} führt über das schon geschnittene Teil. Kippt es hoch, kann der Brenner hängen bleiben.`,
        line: crossing.line,
        contour: part.index,
      });
    }
  }
  return out;
}

function shrink(b: Box, d: number): Box {
  return { minX: b.minX + d, minY: b.minY + d, maxX: b.maxX - d, maxY: b.maxY - d };
}

/** Liang–Barsky clip of the XY segment against the box. */
function segmentCrossesBox(a: Vec3, b: Vec3, box: Box): boolean {
  if (box.minX >= box.maxX || box.minY >= box.maxY) return false;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  let t0 = 0;
  let t1 = 1;
  const edges: [number, number][] = [
    [-dx, a[0] - box.minX],
    [dx, box.maxX - a[0]],
    [-dy, a[1] - box.minY],
    [dy, box.maxY - a[1]],
  ];
  for (const [pp, q] of edges) {
    if (Math.abs(pp) < 1e-12) {
      if (q < 0) return false;
    } else {
      const r = q / pp;
      if (pp < 0) t0 = Math.max(t0, r);
      else t1 = Math.min(t1, r);
      if (t0 > t1) return false;
    }
  }
  return true;
}

function fmt(v: number): string {
  return (Math.round(v * 10) / 10).toString().replace('-', '−');
}
