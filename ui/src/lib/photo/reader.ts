/** The way to photo.worker.ts: one photo at a time, its answers in the order asked. */
import type { Pixels } from './read';
import type { Part } from './shapes';

export interface Found {
  ok: boolean;
  /** Marks seen. */
  marks: number;
  sheets: number;
  /** How far they lie from where a flat sheet would have them (mm). */
  uneven: number;
}
export interface Ask {
  /** Thickness of the part (mm). */
  thick: number;
  /** Steps the edge is taken further out (in: negative). */
  wider: number;
  /** A line drawn round the part instead: how far its middle lies from the part (mm). */
  pen: number | null;
  /** Drawn by hand: the middle of the line is the edge. */
  drawing: boolean;
}
export type Job =
  | { kind: 'open'; rgba: ArrayBufferLike; width: number; height: number; scale: number; lens: number }
  | { kind: 'trace'; ask: Ask }
  | { kind: 'flat'; x: number; y: number; step: number; width: number; height: number };

export interface Reader {
  /** `scale`: measured over nominal width of the printed sheet. */
  open(p: Pixels, scale: number): Promise<Found>;
  /** The part, or null when there is none on the sheet. */
  trace(ask: Ask): Promise<Part | null>;
  /** From straight above, in the directions of the part traced last: `step` mm a pixel from the upper left `x`, `y` on. */
  flat(x: number, y: number, step: number, width: number, height: number): Promise<Uint8Array>;
  /** Lets go of the photo. */
  close(): void;
}

export function beside(): Reader {
  let worker: Worker | null = null;
  let id = 0;
  const open = new Map<number, { done: (x: never) => void; fail: (e: Error) => void }>();
  const close = () => {
    worker?.terminate();
    worker = null;
    for (const o of open.values()) o.fail(new Error('closed'));
    open.clear();
  };
  const ask = <T>(job: Job, give: Transferable[] = []): Promise<T> => {
    if (!worker) {
      worker = new Worker(new URL('./photo.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }: MessageEvent<{ id: number; is?: unknown; failed?: true }>) => {
        const o = open.get(data.id);
        open.delete(data.id);
        if (data.failed) o?.fail(new Error('failed'));
        else o?.done(data.is as never);
      };
      worker.onerror = close;
    }
    const mine = ++id;
    return new Promise<T>((done, fail) => {
      open.set(mine, { done, fail });
      worker!.postMessage({ id: mine, job }, give);
    });
  };
  return {
    open: (p, scale) => {
      const { buffer } = p.rgba;
      return ask({ kind: 'open', rgba: buffer, width: p.width, height: p.height, lens: p.lens, scale }, [buffer as ArrayBuffer]);
    },
    trace: (a) => ask({ kind: 'trace', ask: a }),
    flat: (x, y, step, width, height) => ask({ kind: 'flat', x, y, step, width, height }),
    close,
  };
}
