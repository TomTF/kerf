/** Where an open model came from: an Onshape Part Studio, or a file any CAD program wrote. */
import type { PartSource } from '../cam/library.svelte';
import type { Cut } from '../cam/types';
import { called, samePlace, type Origin } from '../onshape/link';
import type { Fetched } from '../places/take';

export type From = { kind: 'onshape'; origin: Origin } | { kind: 'file'; /** Without its ending. */ name: string; file: string; /** Its place; not known of one chosen in the window of Windows. */ from?: Fetched | null };

/** What the operator calls it. */
export const nameOf = (f: From): string => (f.kind === 'file' ? f.name : called(f.origin));

/** Fetched again, so what was ticked stays. Never for a file: written anew, its numbers can mean other parts. */
export const sameModel = (a: From, b: From): boolean => a.kind === 'onshape' && b.kind === 'onshape' && samePlace(a.origin, b.origin);

/** For the library: what a part cut of it came from. `part`: the id of the Item. */
export const sourceOf = (f: From, part: string, cut: Cut): PartSource =>
  f.kind === 'file'
    ? { kind: 'dxf', file: f.file, ...(f.from ? { at: f.from.at } : {}), ...(cut.key.startsWith('view:') ? {} : { thickness: cut.thickness }) }
    : { kind: 'onshape', from: f.origin, part, cut: cut.key, thickness: cut.thickness };
