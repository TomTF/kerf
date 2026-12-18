import { m } from './i18n/i18n.svelte';

/**
 * The one notice line above the status bar: what just happened, with at most one action
 * ("Rückgängig", "Zur Tafel"). Whatever can be undone gets no confirmation question, only this.
 * A new notice replaces the old one; each goes away on its own after a few seconds.
 */

export interface NoticeAction {
  label: string;
  run: () => void;
}

/** The usual action: "Rückgängig" that runs `run`. */
export function undoAction(run: () => void): NoticeAction {
  return { label: m().common.undo, run };
}

export interface Notice {
  /** Counts up with every notice, so a late timer never clears a newer one. */
  id: number;
  text: string;
  action: NoticeAction | null;
  /** `warn`: something did not work out as asked (no room left), in amber. */
  tone: 'info' | 'warn';
}

/** How long a notice stays (ms): long enough to read it and reach "Rückgängig" with gloves. */
export const NOTICE_MS = 8000;

class Notices {
  current = $state<Notice | null>(null);
  #id = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;

  /** Shows `text`, replacing any notice on screen. */
  show(text: string, action: NoticeAction | null = null, tone: Notice['tone'] = 'info') {
    clearTimeout(this.#timer);
    const id = ++this.#id;
    this.current = { id, text, action, tone };
    this.#timer = setTimeout(() => this.dismiss(id), NOTICE_MS);
  }

  /** Runs the action of the notice on screen once, then hides it. */
  act() {
    const n = this.current;
    this.dismiss();
    n?.action?.run();
  }

  /** Hides the notice; with `id` only if that one is still on screen. */
  dismiss(id?: number) {
    if (!this.current || (id !== undefined && this.current.id !== id)) return;
    clearTimeout(this.#timer);
    this.current = null;
  }
}

export const notice = new Notices();
