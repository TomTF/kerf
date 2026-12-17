/**
 * What is being drawn in "Zeichnen", kept while the app runs so switching views does not
 * lose the numbers typed in.
 */
import type { DxfImport, Template, TemplateKind, TextOptions } from './types';

export type DrawMode = 'template' | 'sketch' | 'text' | 'dxf';

export const draw = $state<{ mode: DrawMode }>({ mode: 'template' });

/** Template sizes, per kind. */
export const drafts = $state<Partial<Record<TemplateKind, Template>>>({});
export const current = $state<{ kind: TemplateKind; name: string; count: number }>({ kind: 'rect', name: '', count: 1 });

/** An opened DXF drawing. */
export const drawing = $state<{ file: string | null; result: DxfImport | null; on: boolean[]; count: number }>({
  file: null,
  result: null,
  on: [],
  count: 1,
});

/** Text being cut; `font` is the file name of the chosen font. */
export const lettering = $state<TextOptions & { font: string | null; name: string; count: number }>({
  text: 'KERF',
  height: 50,
  spacing: 0,
  mode: 'letters',
  margin: 15,
  radius: 5,
  bridge: 4,
  font: null,
  name: '',
  count: 1,
});

/** Sketch: name and count for the sheet. */
export const sketchOut = $state<{ name: string; count: number }>({ name: '', count: 1 });

/** Opens a saved template for editing (from the library). */
export function editTemplate(t: Exclude<Template, { kind: 'custom' }>, name: string) {
  drafts[t.kind] = t;
  current.kind = t.kind;
  current.name = name;
  current.count = 1;
  draw.mode = 'template';
}

/** Note after putting parts on the sheet; `one`/`many`/`of` name what was placed. */
export function placedNote(placed: number, wanted: number, one = 'Teil', many = 'Teile', of = 'Teilen'): string {
  if (placed === wanted) return `${placed === 1 ? `1 ${one}` : `${placed} ${many}`} auf der Tafel.`;
  if (placed === 0) return 'Auf der Tafel ist kein Platz mehr frei. Tafel vergrößern oder Teile entfernen.';
  return `${placed} von ${wanted} ${of} auf der Tafel, für ${wanted - placed} ist kein Platz.`;
}

export const fmt = (v: number) => String(Math.round(v * 10) / 10).replace('.', ',');
