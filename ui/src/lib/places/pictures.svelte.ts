/**
 * The small pictures of files: Kerf draws them itself from DXF and SVG, once a tile is seen and one
 * at a time. A model gets its picture when it is opened, as working it out takes long. What lies
 * only in the cloud is not fetched for a picture.
 */
import { SvelteMap } from 'svelte/reactivity';
import { boxOf, linePath, shapePath } from '../cam/layout';
import { cam, loadCam } from '../cam/wasm';
import type { At, Item, PlacesBackend } from './backend';

/** Larger ones would hold the window up. */
const LARGEST = 2 << 20;
/** An outline longer than this (characters) is a drawing full of text and small lines. */
const LONGEST = 400_000;

export interface Outline {
  box: string;
  shapes: string;
  lines: string;
}
export type Picture = Outline | string | null;

const isModel = (name: string) => /\.(step|stp|p21)$/i.test(name);
export const stateOf = (i: Pick<Item, 'modified' | 'size'>) => `${i.modified ?? 0}-${i.size}`;

export function outline(name: string, text: string): Outline | null {
  const r = /\.svg$/i.test(name) ? cam.svg(text, 1) : cam.dxf(text);
  const b = boxOf(
    r.parts.map((p) => ({ verts: p.shape.outer.verts.map((v) => ({ ...v, x: v.x + p.x, y: v.y + p.y })) })),
    r.lines,
  );
  const [w, h] = [b.maxX - b.minX, b.maxY - b.minY];
  if (!(w > 0 || h > 0) || !Number.isFinite(w + h)) return null;
  const pad = Math.max(w, h) * 0.06;
  const moved = r.parts.map((p) => ({
    ...p.shape,
    outer: { ...p.shape.outer, verts: p.shape.outer.verts.map((v) => ({ ...v, x: v.x + p.x, y: v.y + p.y })) },
    holes: p.shape.holes.map((q) => ({ ...q, verts: q.verts.map((v) => ({ ...v, x: v.x + p.x, y: v.y + p.y })) })),
  }));
  const shapes = moved.map(shapePath).join(' ');
  const lines = r.lines.map(linePath).join(' ');
  if (shapes.length + lines.length > LONGEST) return null;
  return { box: `${b.minX - pad} ${-b.maxY - pad} ${w + 2 * pad} ${h + 2 * pad}`, shapes, lines };
}

interface Wish {
  key: string;
  at: At;
  item: Pick<Item, 'name' | 'size' | 'modified' | 'cloud'>;
  /** From the copy, not from its place. */
  kept: boolean;
}

export class FilePictures {
  #done = new SvelteMap<string, Picture>();
  #waiting: Wish[] = [];
  #running = false;
  /** The place does not answer: no more until the next list came. */
  #stopped = false;

  constructor(private core: PlacesBackend | null) {}

  #key = (at: At, item: Pick<Item, 'modified' | 'size'>) => `${at.ftp ?? ''}|${at.path}|${stateOf(item)}`;

  of(at: At, item: Pick<Item, 'modified' | 'size'>): Picture {
    return this.#done.get(this.#key(at, item)) ?? null;
  }

  want(at: At, item: Wish['item'], kept = false) {
    const key = this.#key(at, item);
    const none = !kept && (this.#stopped || (!isModel(item.name) && (item.cloud || item.size > LARGEST)));
    if (!this.core || none || this.#done.has(key) || this.#waiting.some((w) => w.key === key)) return;
    this.#waiting.push({ key, at, item, kept });
    void this.#go();
  }

  /** Those of a folder that was left need not come any more. */
  leave() {
    this.#waiting = this.#waiting.filter((w) => w.kept);
    this.#stopped = false;
  }

  /** The picture of a model that was just opened. */
  put(at: At, item: Pick<Item, 'modified' | 'size'>, url: string) {
    this.#done.set(this.#key(at, item), url);
    void this.core?.picture(at, stateOf(item), url).catch(() => {});
  }

  async #go() {
    if (this.#running) return;
    this.#running = true;
    for (let w; (w = this.#waiting.shift()); ) {
      try {
        this.#done.set(w.key, await this.#make(w));
      } catch {
        this.#done.set(w.key, null);
        if (!w.kept) this.#waiting = this.#waiting.filter((x) => x.kept);
        this.#stopped ||= !w.kept;
      }
      // The window comes first.
      await new Promise((next) => setTimeout(next, 0));
    }
    this.#running = false;
  }

  async #make({ at, item, kept }: Wish): Promise<Picture> {
    if (isModel(item.name)) return this.core!.picture(at, stateOf(item));
    const bytes = await (kept ? this.core!.kept(at) : this.core!.read(at, 'picture', false, () => {}));
    if (bytes.byteLength > LARGEST) return null;
    await loadCam();
    try {
      return outline(item.name, new TextDecoder().decode(bytes));
    } catch {
      // No drawing Kerf can read: opening it says why.
      return null;
    }
  }
}
