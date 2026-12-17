/**
 * Fonts for text parts. In the app, the fonts installed in Windows (listed by the Rust side);
 * in the browser preview only a font file the user opens.
 */
import { invoke } from '@tauri-apps/api/core';
import { isTauri } from '../backend';

export interface FontEntry {
  /** File name, the key to read it. */
  file: string;
  /** Name stored in the font, e.g. "Arial Bold". */
  name: string;
}

let list: Promise<FontEntry[]> | null = null;

/** Installed fonts, read once (empty in the browser preview). */
export function systemFonts(): Promise<FontEntry[]> {
  list ??= isTauri
    ? invoke<FontEntry[]>('font_list').catch(() => {
        // Try again next time.
        list = null;
        return [];
      })
    : Promise.resolve([]);
  return list;
}

/** The bytes of an installed font. */
export async function readSystemFont(file: string): Promise<Uint8Array> {
  return new Uint8Array(await invoke<ArrayBuffer>('font_read', { file }));
}
