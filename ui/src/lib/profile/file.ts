/** Profiles and FluidNC configurations as files. */
import { m } from '../i18n/i18n.svelte';
import { ProfileError, freeId, readProfile, type MachineProfile } from './profile';

/** Largest file read (bytes): a profile with a full cut table has some 100 KB. */
const MAX_FILE = 2_000_000;

/** Opens the file dialog; null when nothing was picked. */
export function pickFile(accept: string): Promise<File | null> {
  return new Promise((done) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => done(input.files?.[0] ?? null);
    input.oncancel = () => done(null);
    input.click();
  });
}

export async function readText(file: File): Promise<string> {
  if (file.size > MAX_FILE) throw new ProfileError('');
  return file.text();
}

/** The profile in a file; its text says which field is wrong otherwise (see `errorText`). */
export function parseProfile(text: string): MachineProfile {
  let raw: unknown;
  try {
    raw = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new ProfileError('');
  }
  return readProfile(raw);
}

/** Why a profile was not taken, in words. */
export function errorText(e: unknown): string {
  const t = m().settings.profile.error;
  if (!(e instanceof ProfileError)) return e instanceof Error ? e.message : String(e);
  return e.field ? t.field(e.field) : t.format;
}

/** `kerf-meine-maschine.json` */
export const fileName = (p: MachineProfile) => `kerf-${freeId(p.name, [])}.json`;

/** Saves `content` as a file, where the browser or WebView keeps its downloads. */
export function saveFile(name: string, content: string | Blob) {
  const url = URL.createObjectURL(typeof content === 'string' ? new Blob([content], { type: 'application/json' }) : content);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
