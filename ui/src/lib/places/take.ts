/** A file goes to where it belongs in Zeichnen: a drawing or a 3D model, wherever it was chosen. */
import { openDrawing } from '../cam/file.svelte';
import { isStep, modelFile, refuse } from '../models/file.svelte';
import { model } from '../models/parts.svelte';
import { onshape } from '../onshape/onshape.svelte';
import type { Source } from './source';

/** Where it is from, when it was fetched, and why it is an old copy if it is one. */
export interface Fetched {
  at: Source;
  when: number;
  old: string | null;
}

/** Opens it; false if that was called off or it cannot be read. The reason shows beside what was open, which stays. */
export async function take(file: File, from: Fetched | null = null): Promise<'model' | 'drawing' | false> {
  onshape.stop();
  modelFile.stop();
  modelFile.trouble = null;
  try {
    refuse(file.name);
    if (await isStep(file)) {
      if (!(await modelFile.open(file, from))) return false;
      onshape.open = false;
      return 'model';
    }
    openDrawing(file.name, await file.text(), from);
    if (model.from?.kind === 'file') model.leave();
    onshape.open = model.open = false;
    return 'drawing';
  } catch (e) {
    modelFile.trouble = e instanceof Error ? e.message : String(e);
    return false;
  }
}
