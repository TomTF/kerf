/**
 * What is being drawn in "Zeichnen", kept while the app runs so switching views does not
 * lose the numbers typed in.
 */
import type { Sketch } from '../sketch/model';
import { onshape } from '../onshape/onshape.svelte';
import { places } from '../places/places.svelte';
import { sketch } from '../sketch/sketch.svelte';
import type { LibraryItem, TextSource } from './library.svelte';
import type { Import, Template, TemplateKind, TextOptions } from './types';
import { notice, undoAction } from '../notice.svelte';
import { plate } from './plate.svelte';
import { onTable } from '../history/on-table.svelte';
import type { PastCut } from '../history/entry';
import { nav } from '../nav.svelte';
import { num } from '../i18n/format';
import { m, type Lang } from '../i18n/i18n.svelte';
import type { PlacedWhat } from '../i18n/de/draw';

export type DrawMode = 'template' | 'sketch' | 'photo' | 'text' | 'file';

export const draw = $state<{ mode: DrawMode }>({ mode: 'template' });

/** Template sizes, per kind. */
export const drafts = $state<Partial<Record<TemplateKind, Template>>>({});
export const current = $state<{ kind: TemplateKind; name: string; count: number }>({ kind: 'rect', name: '', count: 1 });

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

/** A part of a job from the history, open for changes: its sheet comes along, and its way back. */
export interface FromPast {
  mode: DrawMode;
  /** The template it is, for as long as that is the one shown. */
  kind: TemplateKind | null;
  want: PastCut | null;
  /** It went onto the sheet. */
  onadd: () => void;
}
class Past {
  #from = $state.raw<FromPast | null>(null);
  /** Only while what was opened is still what is shown. */
  now = $derived.by(() => {
    const p = this.#from;
    if (!p || draw.mode !== p.mode || (p.kind && current.kind !== p.kind) || (p.mode === 'sketch' && !sketch.s.ents.length)) return null;
    return p;
  });
  want = $derived(this.now?.want ?? null);
  open(p: FromPast | null) {
    this.#from = p;
  }
}
export const past = new Past();

/** "Anpassen" in the history: as `editItem`, but no entry of the library is open, and the count comes along. */
export function editPast(i: Pick<LibraryItem, 'name' | 'template' | 'source'>, count: number, want: PastCut | null, onadd: () => void): boolean {
  if (!editItem({ id: -1, uid: '', saved: '', ...i })) return false;
  if (draw.mode === 'sketch') {
    origin.sketch = null;
    sketchOut.count = Math.max(1, count);
  } else if (draw.mode === 'text') {
    origin.text = null;
    lettering.count = Math.max(1, count);
  } else current.count = Math.max(1, count);
  past.open({ mode: draw.mode, kind: draw.mode === 'template' ? current.kind : null, want, onadd });
  return true;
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
    // One from the history (`id` -1) has no entry: the same sketch untouched is not work either.
    const same = (i.id < 0 || origin.sketch?.id === i.id) && sketch.unchanged(i.source.sketch);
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

/** Opens a library entry in "Zeichnen"; false if it cannot be edited (from a file, saved without its input). */
export function editItem(i: LibraryItem): boolean {
  past.open(null);
  if (i.template.kind !== 'custom') editTemplate(i.template, i.name);
  else if (i.source?.kind === 'sketch') editSketch(i.source.sketch, i);
  else if (i.source?.kind === 'text') editText(i.source.text, i);
  else if (i.source?.kind === 'onshape') {
    draw.mode = 'file';
    void onshape.getAgain(i.source.from, { id: i.source.part, cut: i.source.cut, name: i.name });
  } else if (i.source?.kind === 'dxf' && i.source.at) {
    draw.mode = 'file';
    places.start();
    void places.openAgain(i.source.at);
  } else return false;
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

/** Tells what went on the sheet, with "Zum Blech"; amber when not everything fitted. `inDraw`: a part opened from the history offers the way back there. */
export function showPlaced(text: string, all: boolean, onopensheet: () => void, label = m().draw.openSheet, inDraw = true) {
  // The parts replaced a hole pattern as the job of Schneiden: said, with the way back.
  const replaced = plate.takeReplaced();
  const said = [onTable.takeSaid(), text].filter(Boolean).join(' ');
  const back = inDraw ? past.now : null;
  back?.onadd();
  if (replaced) notice.show(`${said} ${m().cut.holes.replaced}`, undoAction(() => plate.setHoles(replaced)), all ? 'info' : 'warn');
  else notice.show(said, back ? { label: m().history.back, run: () => (nav.past = true) } : { label, run: onopensheet }, all ? 'info' : 'warn');
}

/** A size in the UI language, one decimal at most: `12,5` / `12.5`. */
export const fmt = (v: number) => num(v, 1);
