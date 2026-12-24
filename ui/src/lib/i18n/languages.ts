/**
 * The languages of Kerf: one folder and one entry here each. German and English are complete; any
 * other may leave texts out, they then show in English. `npm run language -- new fr Français` makes
 * the folder, the entry and the files on the Rust side. See README.md in this folder.
 */
import { de, type Messages } from './de';
import { en } from './en';

export interface Language {
  /** Named in itself, so a reader finds theirs whatever is shown. */
  name: string;
  decimal: ',' | '.';
  /** How the AI support is told to write to the operator. */
  ai: string;
  messages: Messages;
}

/** Texts with gaps: a language still being translated. */
export type Gaps<T> = T extends string ? string : T extends (...args: never[]) => unknown ? T : T extends readonly unknown[] ? T : T extends object ? { [K in keyof T]?: Gaps<T[K]> } : T;
export type Translation = Gaps<Messages>;

const isGroup = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** `texts` with every gap filled from `base`. */
export function filled<T extends object>(base: T, texts: Gaps<NoInfer<T>>): T {
  const out = { ...base } as Record<string, unknown>;
  for (const [key, own] of Object.entries(texts)) {
    const from = out[key];
    if (own !== undefined) out[key] = isGroup(own) && isGroup(from) ? (filled(from, own) as unknown) : own;
  }
  return out as T;
}

export const LANGUAGES = {
  de: { name: 'Deutsch', decimal: ',', ai: 'German (informal "du")', messages: de },
  en: { name: 'English', decimal: '.', ai: 'English', messages: en },
  // New languages go above this line (tools/language.mjs).
} satisfies Record<string, Language>;

export type Lang = keyof typeof LANGUAGES;
export const LANGS = Object.keys(LANGUAGES) as readonly Lang[];

/** A text kept beside its data (a profile, a sample) instead of in the messages. */
export type OwnText = Readonly<{ de: string; en: string } & { [code: string]: string | undefined }>;
