/** Reads a STEP file beside the window, which goes on answering however long it takes (step.ts). */
import init, { importStep, setLanguage } from '../wasm/pkg/kerf_wasm.js';
import wasmUrl from '../wasm/pkg/kerf_wasm_bg.wasm?url';

onmessage = async ({ data }: MessageEvent<{ file: File; name: string; lang: string }>) => {
  const [text] = await Promise.all([data.file.text(), init({ module_or_path: wasmUrl })]);
  setLanguage(data.lang);
  postMessage(importStep(text, data.name));
};
// Thrown inside a promise it would reach nobody.
addEventListener('unhandledrejection', () => postMessage(null));
