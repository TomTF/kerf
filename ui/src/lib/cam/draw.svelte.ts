/**
 * What is being drawn in "Zeichnen", kept while the app runs so switching views does not
 * lose the numbers typed in.
 */
import type { Sketch } from '../sketch/model';
import { sketch } from '../sketch/sketch.svelte';
import type { LibraryItem, TextSource } from './library.svelte';
import type { DxfImport, Template, TemplateKind, TextOptions } from './types';
import { notice, undoAction } from '../notice.svelte';
import { plate } from './plate.svelte';
import { num } from '../i18n/format';
import { m, type Lang } from '../i18n/i18n.svelte';
import type { PlacedWhat } from '../i18n/areas/draw.de';

export type DrawMode = 'template' | 'sketch' | 'text' | 'dxf';

export const draw = $state<{ mode: DrawMode }>({ mode: 'template' });

/** Template sizes, per kind. */
export const drafts = $state<Partial<Record<TemplateKind, Template>>>({});
export const current = $state<{ kind: TemplateKind; name: string; count: number }>({ kind: 'rect', name: '', count: 1 });

/**
 * An opened DXF drawing. `source` is the file's text and `lang` the language `result` was read
 * in: its warnings and unit come from the CAM core, so the panel reads it again after a switch.
 */
export const drawing = $state<{ file: string | null; source: string | null; lang: Lang | null; result: DxfImport | null; on: boolean[]; count: number }>({
  file: null,
  source: null,
  lang: null,
  result: null,
  on: [],
  count: 1,
});

/** The text the text panel starts with. */
const TEXT_START: TextOptions & { name: string } = { text: 'KERF', height: 50, spacing: 0, mode: 'letters', margin: 15, radius: 5, bridge: 4, name: '' };

/** Text being cut; `font` is the file name of the chosen font. */
export const lettering = $state<TextOptions & { font: string | null; name: string; count: number }>({ ...TEXT_START, font: null, count: 1 });

/**
 * The font a text from the library was saved with (`font` null: none wanted), until it is found
 * again: by name among the installed fonts, or by file name for a font file that was opened.
 */
export const fontWanted = $state<{ font: string | null; name: string }>({ font: null, name: '' });

/** Sketch: name and count for the sheet. */
export const sketchOut = $state<{ name: string; count: number }>({ name: '', count: 1 });

/** The library entry the sketch or text was opened from, so saving can offer to overwrite it. */
export const origin = $state<{ sketch: Origin | null; text: Origin | null }>({ sketch: null, text: null });
export interface Origin {
  id: number;
  name: string;
}

/**
 * Opens a saved sketch for editing (from the library). Undo goes back to the sketch before,
 * and with it to its name and entry.
 */
export function editSketch(s: Sketch, item: Origin) {
  const before = { origin: origin.sketch, name: sketchOut.name, count: sketchOut.count };
  const after = { origin: { id: item.id, name: item.name }, name: item.name, count: 1 };
  const apply = (x: typeof before) => {
    origin.sketch = x.origin;
    sketchOut.name = x.name;
    sketchOut.count = x.count;
  };
  sketch.load(s, { back: () => apply(before), again: () => apply(after) });
  apply(after);
  sketch.tool = 'select';
  draw.mode = 'sketch';
}

/**
 * The question before opening `i` would replace work in "Zeichnen" (a sketch with something
 * in it, a text other than the start), or null. Opening the entry that is open already, not
 * changed since, replaces nothing.
 */
export function replacesWork(i: LibraryItem): string | null {
  if (i.template.kind !== 'custom') return null;
  if (i.source?.kind === 'sketch' && sketch.s.ents.length > 0) {
    const same = origin.sketch?.id === i.id && sketch.unchanged(i.source.sketch);
    return same ? null : m().draw.replaceSketch;
  }
  if (i.source?.kind === 'text' && (Object.keys(TEXT_START) as (keyof typeof TEXT_START)[]).some((k) => lettering[k] !== TEXT_START[k])) {
    return m().draw.replaceText;
  }
  return null;
}

/** Opens a saved text for editing (from the library); its font is looked up by the text panel. */
export function editText(t: TextSource, item: Origin) {
  const { font, fontName, ...options } = t;
  Object.assign(lettering, options, { font: null, name: item.name, count: 1 });
  fontWanted.font = font;
  fontWanted.name = fontName ?? '';
  origin.text = { id: item.id, name: item.name };
  draw.mode = 'text';
}

/** Opens a library entry in "Zeichnen"; false if it cannot be edited (DXF, saved without its input). */
export function editItem(i: LibraryItem): boolean {
  if (i.template.kind !== 'custom') editTemplate(i.template, i.name);
  else if (i.source?.kind === 'sketch') editSketch(i.source.sketch, i);
  else if (i.source?.kind === 'text') editText(i.source.text, i);
  else return false;
  return true;
}

/** Opens a saved template for editing (from the library). */
export function editTemplate(t: Exclude<Template, { kind: 'custom' }>, name: string) {
  drafts[t.kind] = t;
  current.kind = t.kind;
  current.name = name;
  current.count = 1;
  draw.mode = 'template';
}

/** Note after putting parts on the sheet; `what` names what was placed (parts, sets, signs …). */
export function placedNote(placed: number, wanted: number, what: PlacedWhat = 'part'): string {
  return m().draw.placed(placed, wanted, what);
}

/** Tells what went on the sheet, with "Zum Blech"; amber when not everything fitted. */
export function showPlaced(text: string, all: boolean, onopensheet: () => void, label = m().draw.openSheet) {
  // The parts replaced a hole pattern as the job of Schneiden: said, with the way back.
  const replaced = plate.takeReplaced();
  if (replaced) notice.show(`${text} ${m().cut.holes.replaced}`, undoAction(() => plate.setHoles(replaced)), all ? 'info' : 'warn');
  else notice.show(text, { label, run: onopensheet }, all ? 'info' : 'warn');
}

/** A size in the UI language, one decimal at most: `12,5` / `12.5`. */
export const fmt = (v: number) => num(v, 1);
