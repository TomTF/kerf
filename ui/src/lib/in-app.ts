/** Tauri injects `__TAURI_INTERNALS__`; without it we run in a plain browser (preview, screenshots). */
export const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
