/** Looks for the marks and the part beside the window, which goes on answering (reader.ts). */
import init, { PhotoReader } from '../wasm/pkg/kerf_wasm.js';
import wasmUrl from '../wasm/pkg/kerf_wasm_bg.wasm?url';
import type { Job } from './reader';

const ready = init({ module_or_path: wasmUrl });
let photo: PhotoReader | null = null;

function run(j: Job): unknown {
  if (j.kind === 'open') {
    photo?.free();
    photo = new PhotoReader(new Uint8Array(j.rgba), j.width, j.height, j.scale, j.lens);
    return JSON.parse(photo.found());
  }
  if (!photo) throw new Error('no photo');
  if (j.kind === 'trace') return JSON.parse(photo.trace(JSON.stringify(j.ask)));
  return photo.flat(j.x, j.y, j.step, j.width, j.height);
}

onmessage = async ({ data }: MessageEvent<{ id: number; job: Job }>) => {
  try {
    await ready;
    postMessage({ id: data.id, is: run(data.job) });
  } catch {
    postMessage({ id: data.id, failed: true });
  }
};
