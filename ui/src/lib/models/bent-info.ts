/** The bends of a flat sheet, as a part keeps them. */
import type { BendMark, BentInfo } from '../cam/types';

export const MARKS: BendMark[] = ['none', 'notches', 'dots'];
export const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Bends that are the same in all but their place, with their numbers from 1 on. */
export function groups(info: Pick<BentInfo, 'bends'>): { numbers: number[]; angle: number; up: boolean; radius: number }[] {
  const out: { numbers: number[]; angle: number; up: boolean; radius: number }[] = [];
  info.bends.forEach((b, i) => {
    const same = out.find((g) => g.up === b.up && Math.abs(g.angle - b.angle) < 0.05 && Math.abs(g.radius - b.radius) < 0.05);
    if (same) same.numbers.push(i + 1);
    else out.push({ numbers: [i + 1], angle: b.angle, up: b.up, radius: b.radius });
  });
  return out;
}
/** `1, 2, 5–8`. */
export function ranges(numbers: number[]): string {
  const out: [number, number][] = [];
  for (const n of numbers) {
    const last = out[out.length - 1];
    if (last && n === last[1] + 1) last[1] = n;
    else out.push([n, n]);
  }
  return out.map(([a, z]) => (z > a + 1 ? `${a}–${z}` : z > a ? `${a}, ${z}` : `${a}`)).join(', ');
}

/** A stored part keeps its bends only if they can be drawn. */
export function validBent(v: unknown): v is BentInfo {
  const b = v as BentInfo;
  const pt = (p: unknown) => Array.isArray(p) && p.length === 2 && p.every(num);
  const chain = (c: unknown) => !!c && Array.isArray((c as BentInfo['up']).at) && Array.isArray((c as BentInfo['up']).legs) && [...(c as BentInfo['up']).at, ...(c as BentInfo['up']).legs].every(num);
  return (
    !!b &&
    typeof b === 'object' &&
    Array.isArray(b.bends) &&
    b.bends.every((l) => !!l && num(l.width) && num(l.angle) && num(l.radius) && Array.isArray(l.parts) && l.parts.length > 0 && l.parts.every((p) => Array.isArray(p) && p.length === 2 && p.every(pt))) &&
    Array.isArray(b.dots) &&
    b.dots.every(pt) &&
    chain(b.across) &&
    chain(b.up) &&
    MARKS.includes(b.mark) &&
    Array.isArray(b.k) &&
    b.k.every((k) => !!k && num(k.r) && num(k.k) && ['estimated', 'typed', 'measured'].includes(k.from))
  );
}
