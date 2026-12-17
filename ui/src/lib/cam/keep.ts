/**
 * Saving drawn parts to the library. Nothing already there is overwritten without a question:
 * `question` says what a save would overwrite, `keepParts` saves after the answer.
 */
import { library, type LibraryItem, type PartSource } from './library.svelte';
import type { Template } from './types';

export interface Piece {
  name: string;
  template: Template;
  source?: PartSource;
}

/** `from`: the entry the part was opened from; `taken`: another entry with one of the names. */
export interface Question {
  kind: 'from' | 'taken';
  item: LibraryItem;
}

/** What saving `pieces` would overwrite; null when nothing (save straight away). */
export function question(pieces: Piece[], from: number | null): Question | null {
  const own = pieces.length === 1 && from !== null ? library.get(from) : undefined;
  for (const p of pieces) {
    const t = library.taken(p.name, own?.id);
    if (t) return { kind: 'taken', item: t };
  }
  return own ? { kind: 'from', item: own } : null;
}

export interface Kept {
  ok: boolean;
  /** For the notice bar. */
  text: string;
  /** The entry a single part went to, to go on editing it. */
  item?: LibraryItem;
}

export const FULL = 'Nicht gespeichert: Speicher voll.';

/**
 * Saves the pieces. `replace` overwrites what the question named (with no question there is
 * nothing to overwrite); `new` keeps everything and numbers taken names ("Halter 2").
 */
export function keepParts(pieces: Piece[], q: Question | null, how: 'replace' | 'new'): Kept {
  const one = pieces.length === 1 ? pieces[0] : undefined;
  if (how === 'new') {
    const items: LibraryItem[] = [];
    for (const p of pieces) {
      const it = library.add(p.name, p.template, p.source);
      if (!it) {
        // All or none: a second try must not save the first ones again as "Halter 2".
        for (const done of items) library.remove(done.id);
        return { ok: false, text: FULL };
      }
      items.push(it);
    }
    const it = items[0];
    return one && it ? { ok: true, text: `„${it.name}“ als neues Teil gespeichert.`, item: it } : { ok: true, text: `${items.length} Teile als neue Teile gespeichert.` };
  }
  if (one && q) {
    const r = library.replace(q.item.id, one.name, one.template, one.source);
    if (r === 'failed' || r === 'taken') return { ok: false, text: r === 'failed' ? FULL : `„${one.name}“ gibt es schon in der Bibliothek.` };
    return { ok: true, text: `„${one.name}“ in der Bibliothek überschrieben.`, item: library.get(q.item.id) ?? library.taken(one.name) };
  }
  let replaced = false;
  let done = 0;
  for (const p of pieces) {
    const r = library.save(p.name, p.template, p.source);
    // Saved by name: a second try overwrites what got in, so saying how much is enough.
    if (r === 'failed') return { ok: false, text: done ? `Speicher voll: nur ${done} von ${pieces.length} Teilen gespeichert.` : FULL };
    replaced ||= r === 'replaced';
    done++;
  }
  if (!one) return { ok: true, text: `${pieces.length} Teile in der Bibliothek gespeichert.` };
  return { ok: true, text: `„${one.name}“ in der Bibliothek ${replaced ? 'überschrieben' : 'gespeichert'}.`, item: library.taken(one.name) };
}
