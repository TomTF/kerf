/**
 * A 3D model from a file. STEP is what nearly every CAD program writes, so it does not matter where
 * the model was drawn or how the file came here.
 */
import { plate } from '../cam/plate.svelte';
import type { StudioPart } from '../cam/types';
import { CamError, readStep } from '../cam/wasm';
import { locale, m } from '../i18n/i18n.svelte';
import type { Fetched } from '../places/take';
import { model, type ModelParts } from './parts.svelte';

const STEP = /\.(step|stp|p21)$/i;
/** Models of other formats: nearly all of these programs also write STEP. */
const OTHER = /\.(sldprt|sldasm|f3d|f3z|ipt|iam|catpart|catproduct|fcstd|prt|asm|x_t|x_b|sat|igs|iges|stpz|dwg)$/i;
/** Only triangles in it, so there is nothing its program could write better. */
const TRIANGLES = /\.(stl|3mf|obj|ply|skp|blend)$/i;

/** Says so of a file Kerf cannot read, but its program can write as STEP; `dwg` as DXF. */
export function refuse(name: string) {
  const t = m().draw.file;
  if (TRIANGLES.test(name)) throw new CamError(t.triangles(name));
  const end = OTHER.exec(name)?.[1]?.toLowerCase();
  if (end) throw new CamError((end === 'dwg' ? t.asDxf : t.asStep)(name));
}

export async function isStep(file: File): Promise<boolean> {
  return STEP.test(file.name) || (await file.slice(0, 64).text()).trimStart().startsWith('ISO-10303-21');
}

/** Reads it; `off` ends that at once. */
export type Read = (file: File, name: string, off: AbortSignal) => Promise<StudioPart[]>;

const beside: Read = (file, name, off) =>
  new Promise((done, fail) => {
    const worker = new Worker(new URL('./step.worker.ts', import.meta.url), { type: 'module' });
    const end = (f: () => void) => {
      worker.terminate();
      f();
    };
    const broken = () => end(() => fail(new CamError(m().models.unreadable)));
    worker.onmessage = ({ data }: MessageEvent<string | null>) => {
      if (data === null) return broken();
      end(() => {
        try {
          done(readStep(data));
        } catch (e) {
          fail(e as Error);
        }
      });
    };
    worker.onerror = broken;
    off.addEventListener('abort', () => end(() => fail(new DOMException('', 'AbortError'))));
    worker.postMessage({ file, name, lang: locale.lang });
  });

export class ModelFile {
  /** The name of the one being read. */
  reading = $state<string | null>(null);
  /** Why the last file, also a drawing, could not be read. Here, so it waits until Zeichnen › Datei shows again. */
  trouble = $state<string | null>(null);
  #off: AbortController | null = null;
  #parts: ModelParts;
  #read: Read;

  constructor(parts: ModelParts, read: Read = beside) {
    this.#parts = parts;
    this.#read = read;
    parts.interrupts.push(() => this.stop());
  }

  stop() {
    this.#off?.abort();
    this.#off = this.reading = null;
  }

  /** Opens it; false if that was called off. Throws with the reason if it cannot be read, and what was open stays. */
  async open(file: File, from: Fetched | null = null): Promise<boolean> {
    this.stop();
    const off = (this.#off = new AbortController());
    const name = file.name.replace(STEP, '');
    this.reading = name;
    try {
      const parts = await this.#read(file, name, off.signal);
      if (off.signal.aborted) return false;
      this.#parts.present({ kind: 'file', name, file: file.name, ...(from ? { from } : {}) }, { parts }, plate.thickness);
      return true;
    } catch (e) {
      if (off.signal.aborted) return false;
      throw e;
    } finally {
      if (this.#off === off) this.#off = this.reading = null;
    }
  }
}

export const modelFile = new ModelFile(model);
