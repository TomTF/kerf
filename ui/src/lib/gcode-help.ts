/**
 * Help for the console: a catalogue of common commands and a plain-German explanation of a line.
 * Only commands that make sense on the plasma table are listed. Torch-on (M3) is deliberately
 * missing: firing the torch belongs to a guarded function, not to a quick pick.
 */

/** What a command does beyond reporting: moves the machine, sets a work offset, or switches a mode. */
export type Risk = 'none' | 'moves' | 'offset' | 'mode';

export interface Command {
  code: string;
  label: string;
  hint: string;
  group: Group;
  risk: Risk;
  /** The numbers in `code` are examples the operator should check before sending. */
  editable?: boolean;
}

export type Group = 'Maschine' | 'Nullpunkt' | 'Fahren' | 'Abfragen';

export const GROUPS: Group[] = ['Maschine', 'Nullpunkt', 'Fahren', 'Abfragen'];

export const COMMANDS: Command[] = [
  { group: 'Maschine', code: '$X', label: 'Entsperren', hint: 'Hebt die Sperre nach dem Einschalten oder einem Alarm auf, ohne zu fahren.', risk: 'none' },
  { group: 'Maschine', code: '$H', label: 'Referenzfahrt (alle Achsen)', hint: 'Fährt alle Achsen an ihre Endschalter, danach kennt die Steuerung die echte Position.', risk: 'moves' },
  { group: 'Maschine', code: '$HZ', label: 'Referenzfahrt nur Z', hint: 'Fährt nur Z nach oben an den Endschalter.', risk: 'moves' },
  { group: 'Maschine', code: 'M5', label: 'Brenner aus', hint: 'Schaltet den Brenner ab, falls er noch an ist.', risk: 'none' },

  { group: 'Nullpunkt', code: 'G10 L20 P1 X0 Y0', label: 'Werkstück-Nullpunkt X/Y hier', hint: 'Die aktuelle Brennerposition wird zur Ecke X 0 / Y 0 des Werkstücks (G54).', risk: 'offset' },
  { group: 'Nullpunkt', code: 'G10 L20 P1 Z0', label: 'Z-Nullpunkt hier', hint: 'Die aktuelle Höhe wird zu Z 0 (Blechoberfläche).', risk: 'offset' },
  { group: 'Nullpunkt', code: 'G38.2 Z-10 F300', label: 'Blech antasten', hint: 'Senkt Z langsam, bis der Schwimmer das Blech meldet, höchstens bis 10 mm unter den Z-Nullpunkt.', risk: 'moves', editable: true },

  { group: 'Fahren', code: 'G53 G0 Z0', label: 'Z ganz nach oben', hint: 'Fährt Z im Eilgang auf die oberste Maschinenposition. Sicher vor jeder X/Y-Fahrt.', risk: 'moves' },
  { group: 'Fahren', code: 'G90 G0 X0 Y0', label: 'Zum Werkstück-Nullpunkt', hint: 'Fährt im Eilgang zu X 0 / Y 0 des Werkstücks. Vorher Z hochfahren.', risk: 'moves' },
  { group: 'Fahren', code: 'G91 G0 X10', label: 'Relativ fahren', hint: 'Fährt um den angegebenen Weg von der aktuellen Position aus. Werte vor dem Senden anpassen.', risk: 'moves', editable: true },
  { group: 'Fahren', code: 'G90', label: 'Absolute Werte', hint: 'Folgende Koordinaten gelten ab dem Nullpunkt (Normalzustand).', risk: 'mode' },

  { group: 'Abfragen', code: '$G', label: 'Aktive Einstellungen', hint: 'Zeigt die aktiven Modi, z. B. absolut/relativ, Einheit, Werkstück-Koordinatensystem.', risk: 'none' },
  { group: 'Abfragen', code: '$#', label: 'Gespeicherte Nullpunkte', hint: 'Listet die Werkstück-Nullpunkte G54 bis G59 und den letzten Antastpunkt.', risk: 'none' },
  { group: 'Abfragen', code: '$I', label: 'Firmware-Version', hint: 'Zeigt Version und Bauart der Steuerung.', risk: 'none' },
  { group: 'Abfragen', code: '$CD', label: 'Konfiguration anzeigen', hint: 'Gibt die aktive config.yaml der Steuerung in der Konsole aus.', risk: 'none' },
];

/** Catalogue entries that match what the operator is typing (code prefix or a word of the label). */
export function suggest(input: string, limit = 3): Command[] {
  const q = input.trim().toLowerCase();
  if (!q) return [];
  return COMMANDS.filter(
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

/** Plain-German reading of one line, or null if there is nothing to explain. */
export function explain(line: string): Explanation | null {
  const raw = line.trim();
  if (!raw) return null;
  const known = COMMANDS.find((c) => c.code.toLowerCase() === raw.toLowerCase());
  if (known) return { text: known.hint, risk: known.risk };
  if (raw.startsWith('$')) return explainDollar(raw);

  const words = parseWords(raw);
  if (!words) return { text: 'Unbekanntes Format – die Steuerung wird das wohl ablehnen.', risk: 'none' };
  const g = words.filter((w) => w.letter === 'G').map((w) => w.value);
  const m = words.filter((w) => w.letter === 'M').map((w) => w.value);
  const val = (l: string) => words.find((w) => w.letter === l)?.value;
  const target = AXES.filter((a) => val(a) !== undefined)
    .map((a) => `${a} ${fmt(val(a)!)}`)
    .join(', ');
  const parts: string[] = [];
  let risk: Risk = 'none';

  if (g.includes(90)) parts.push('absolute Werte');
  if (g.includes(91)) parts.push('relative Werte (ab aktueller Position)');
  if (g.includes(53)) parts.push('in Maschinenkoordinaten');
  if (m.includes(3) || m.includes(4)) {
    parts.push('Brenner EIN');
    risk = 'moves';
  }
  if (m.includes(5)) parts.push('Brenner aus');

  if (g.includes(10)) {
    parts.push(target ? `Werkstück-Nullpunkt so setzen, dass hier ${target} gilt` : 'Nullpunkt setzen (ohne Achse wirkungslos)');
    risk = 'offset';
  } else if (g.some((v) => Math.abs(v - 38.2) < 1e-6)) {
    parts.push(`antasten Richtung ${target || '?'} bis der Schwimmer schaltet`);
    risk = 'moves';
  } else if (g.includes(0) && target) {
    parts.push(`Eilgang nach ${target}`);
    risk = 'moves';
  } else if (g.includes(1) && target) {
    parts.push(`Vorschub nach ${target}`);
    risk = 'moves';
  } else if (target) {
    parts.push(`Bewegung nach ${target} im zuletzt aktiven Modus`);
    risk = 'moves';
  }
  if (risk === 'none' && (g.includes(90) || g.includes(91))) risk = 'mode';
  const f = val('F');
  if (f !== undefined) parts.push(`${fmt(f)} mm/min`);
  if (g.includes(4)) parts.push(`warten ${fmt(val('P') ?? 0)} s`);

  if (!parts.length) return { text: 'Kein bekannter Befehl – ohne Gewähr senden.', risk: 'none' };
  const text = parts.join(', ');
  return { text: text[0]!.toUpperCase() + text.slice(1) + '.', risk };
}

function explainDollar(raw: string): Explanation {
  const upper = raw.toUpperCase();
  if (upper.startsWith('$J=')) return { text: 'Jog-Fahrt: ' + (explain(raw.slice(3))?.text ?? ''), risk: 'moves' };
  if (/^\$H[XYZ]?$/.test(upper)) return { text: 'Referenzfahrt.', risk: 'moves' };
  return { text: 'Systembefehl der Steuerung ($-Befehl).', risk: 'none' };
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

function fmt(v: number): string {
  return String(Math.round(v * 1000) / 1000).replace('-', '−');
}
