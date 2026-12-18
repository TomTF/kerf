/**
 * In the app, a reload of the window would forget the running job (the controller would go on,
 * Kerf would not watch it). F5, Ctrl+R and the context menu's "Neu laden" are blocked there; the
 * browser preview keeps them for development. Text fields keep their context menu for copy and
 * paste.
 */

export interface KeyLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
}

/** F5, Ctrl+R, Ctrl+Shift+R (and Cmd+R): the webview's reload keys. */
export function isReloadKey(e: KeyLike): boolean {
  if (e.key === 'F5') return true;
  return (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'r';
}

/** Text fields: input types a person types into, text areas, editable elements. */
const TEXT_FIELD =
  'textarea, [contenteditable]:not([contenteditable="false"]), ' +
  'input:not([type="button"], [type="checkbox"], [type="radio"], [type="range"], [type="file"], [type="submit"], [type="reset"], [type="color"])';

/** Where the default context menu stays: in a text field, for copy and paste. */
export function keepsContextMenu(target: EventTarget | null): boolean {
  const t = target as { closest?: (selectors: string) => unknown } | null;
  return typeof t?.closest === 'function' && t.closest(TEXT_FIELD) !== null;
}

/** Installs the guard on `win`; returns the way to take it off again. */
export function guardReload(win: Window): () => void {
  const onkey = (e: KeyboardEvent) => {
    if (isReloadKey(e)) e.preventDefault();
  };
  const onmenu = (e: MouseEvent) => {
    if (!keepsContextMenu(e.target)) e.preventDefault();
  };
  win.addEventListener('keydown', onkey, { capture: true });
  win.addEventListener('contextmenu', onmenu, { capture: true });
  return () => {
    win.removeEventListener('keydown', onkey, { capture: true });
    win.removeEventListener('contextmenu', onmenu, { capture: true });
  };
}
