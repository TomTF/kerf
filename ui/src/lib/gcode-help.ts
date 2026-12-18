/**
 * Help for the console: a catalogue of common commands and a plain-words explanation of a line,
 * in the UI language.
 * Only commands that make sense on the plasma table are listed. Torch-on (M3) is deliberately
 * missing: firing the torch belongs to a guarded function, not to a quick pick.
 */

import type { Messages } from './i18n/de';
import { minus, num } from './i18n/format';
import { m } from './i18n/i18n.svelte';

/** What a command does beyond reporting: moves the machine, sets a work offset, or switches a mode. */
export type Risk = 'none' | 'moves' | 'offset' | 'mode';

/** Key of a command's label and hint in the messages (`console.cmd`). */
export type CommandId = keyof Messages['console']['cmd'];

export interface Command {
  id: CommandId;
  code: string;
  /** Label and hint in the UI language. */
  label: string;
  hint: string;
  group: Group;
  risk: Risk;
  /** The numbers in `code` are examples the operator should check before sending. */
  editable?: boolean;
}

/** The picker's tabs; their names are `console.groups`. */
export type Group = 'machine' | 'zero' | 'jog' | 'query';

export const GROUPS: Group[] = ['machine', 'zero', 'jog', 'query'];

/** The catalogue without its words: the G-code stays the same in every language. */
const CATALOGUE: Omit<Command, 'label' | 'hint'>[] = [
  { group: 'machine', id: 'unlock', code: '$X', risk: 'none' },
  { group: 'machine', id: 'home', code: '$H', risk: 'moves' },
  { group: 'machine', id: 'homeZ', code: '$HZ', risk: 'moves' },
  { group: 'machine', id: 'torchOff', code: 'M5', risk: 'none' },

  { group: 'zero', id: 'zeroXY', code: 'G10 L20 P1 X0 Y0', risk: 'offset' },
  { group: 'zero', id: 'zeroZ', code: 'G10 L20 P1 Z0', risk: 'offset' },
  { group: 'zero', id: 'probe', code: 'G38.2 Z-10 F300', risk: 'moves', editable: true },

  { group: 'jog', id: 'zUp', code: 'G53 G0 Z0', risk: 'moves' },
  { group: 'jog', id: 'toZero', code: 'G90 G0 X0 Y0', risk: 'moves' },
  { group: 'jog', id: 'relative', code: 'G91 G0 X10', risk: 'moves', editable: true },
  { group: 'jog', id: 'absolute', code: 'G90', risk: 'mode' },

  { group: 'query', id: 'modes', code: '$G', risk: 'none' },
  { group: 'query', id: 'offsets', code: '$#', risk: 'none' },
  { group: 'query', id: 'version', code: '$I', risk: 'none' },
  { group: 'query', id: 'config', code: '$CD', risk: 'none' },
];

/** The catalogue in the current language. */
export function commands(): Command[] {
  const words = m().console.cmd;
  return CATALOGUE.map((c) => ({ ...c, ...words[c.id] }));
}

/** Catalogue entries that match what the operator is typing (code prefix or a word of the label). */
export function suggest(input: string, limit = 3): Command[] {
  const q = input.trim().toLowerCase();
  if (!q) return [];
  return commands().filter(
    (c) => c.code.toLowerCase().startsWith(q) || c.label.toLowerCase().split(/[\s/()-]+/).some((w) => w.startsWith(q)),
  )
    .filter((c) => c.code.toLowerCase() !== q)
    .slice(0, limit);
}

export interface Explanation {
  text: string;
  risk: Risk;
}

const AXES = ['X', 'Y', 'Z'] as const;

/** Plain-words reading of one line (UI language), or null if there is nothing to explain. */
export function explain(line: string): Explanation | null {
  const raw = line.trim();
  if (!raw) return null;
  const known = commands().find((c) => c.code.toLowerCase() === raw.toLowerCase());
  if (known) return { text: known.hint, risk: known.risk };
  if (raw.startsWith('$')) return explainDollar(raw);

  const t = m().console.explain;
  const words = parseWords(raw);
  if (!words) return { text: t.badFormat, risk: 'none' };
  const g = words.filter((w) => w.letter === 'G').map((w) => w.value);
  const mc = words.filter((w) => w.letter === 'M').map((w) => w.value);
  const val = (l: string) => words.find((w) => w.letter === l)?.value;
  const target = AXES.filter((a) => val(a) !== undefined)
    .map((a) => `${a} ${fmt(val(a)!)}`)
    .join(', ');
  const parts: string[] = [];
  let risk: Risk = 'none';

  if (g.includes(90)) parts.push(t.absolute);
  if (g.includes(91)) parts.push(t.relative);
  if (g.includes(53)) parts.push(t.machineCoords);
  if (mc.includes(3) || mc.includes(4)) {
    parts.push(t.torchOn);
    risk = 'moves';
  }
  if (mc.includes(5)) parts.push(t.torchOff);

  if (g.includes(10)) {
    parts.push(target ? t.setZero(target) : t.setZeroNoAxis);
    risk = 'offset';
  } else if (g.some((v) => Math.abs(v - 38.2) < 1e-6)) {
    parts.push(t.probe(target || '?'));
    risk = 'moves';
  } else if (g.includes(0) && target) {
    parts.push(t.rapid(target));
    risk = 'moves';
  } else if (g.includes(1) && target) {
    parts.push(t.feed(target));
    risk = 'moves';
  } else if (target) {
    parts.push(t.move(target));
    risk = 'moves';
  }
  if (risk === 'none' && (g.includes(90) || g.includes(91))) risk = 'mode';
  const f = val('F');
  if (f !== undefined) parts.push(`${fmt(f)} mm/min`);
  if (g.includes(4)) parts.push(t.dwell(fmt(val('P') ?? 0)));

  if (!parts.length) return { text: t.unknown, risk: 'none' };
  const text = parts.join(', ');
  return { text: text[0]!.toUpperCase() + text.slice(1) + '.', risk };
}

function explainDollar(raw: string): Explanation {
  const t = m().console.explain;
  const upper = raw.toUpperCase();
  if (upper.startsWith('$J=')) return { text: t.jog(explain(raw.slice(3))?.text ?? ''), risk: 'moves' };
  if (/^\$H[XYZ]?$/.test(upper)) return { text: t.home, risk: 'moves' };
  return { text: t.system, risk: 'none' };
}

interface Word {
  letter: string;
  value: number;
}

function parseWords(line: string): Word[] | null {
  const cleaned = line.replace(/\(.*?\)|;.*$/g, '').toUpperCase().replace(/\s+/g, '');
  const words: Word[] = [];
  const re = /([A-Z])([-+]?\d*\.?\d+)/y;
  let pos = 0;
  while (pos < cleaned.length) {
    re.lastIndex = pos;
    const match = re.exec(cleaned);
    if (!match) return null;
    words.push({ letter: match[1]!, value: Number(match[2]) });
    pos = re.lastIndex;
  }
  return words;
}

/** A value of the line as the UI language writes it: `−50`, `2,5` / `2.5`. */
function fmt(v: number): string {
  return minus(num(v, 3));
}
