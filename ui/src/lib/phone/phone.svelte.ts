/**
 * "Vom Handy": what a phone sent, until "Teil beschreiben" takes it. It never changes the view and
 * never takes the place of something by itself; the operator may be cutting.
 */
import { describe, joinWords } from '../assist/describe.svelte';
import { readPhoto, type Photo } from '../assist/photo';
import { m } from '../i18n/i18n.svelte';
import { notice, undoAction } from '../notice.svelte';
import { phoneBackend, type Link, type PhoneEvent } from './backend';

/** No phone came after this (ms): what may be in the way. */
export const LOST_MS = 20_000;

export interface Arrival {
  photo: Photo | null;
  text: string;
}

/** A picture that came as base64. */
function blobOf(b64: string): Blob {
  const raw = atob(b64);
  return new Blob([Uint8Array.from(raw, (c) => c.charCodeAt(0))], { type: 'image/jpeg' });
}

class PhoneLink {
  readonly available = phoneBackend !== null;
  /** A phone opened the page before and may do so again. */
  paired = $state(false);
  /** The code lies over the canvas. */
  open = $state(false);
  /** The way for the phone, while the code shows. */
  link = $state.raw<Link | null>(null);
  /** Why there is no code: no network, or the page could not be served. */
  trouble = $state<'network' | 'failed' | null>(null);
  /** A phone opened the page since the code shows. */
  here = $state(false);
  /** The code shows for a while and nobody came. */
  lost = $state(false);
  /** Came and not used yet; a newer photo takes the place of the one before, words are added. */
  waiting = $state.raw<Arrival | null>(null);

  #usable = false;
  #shown = 0;
  #reading: Promise<void> = Promise.resolve();
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    // One after the other: words sent after a photo never overtake it.
    phoneBackend?.listen((e) => (this.#reading = this.#reading.then(() => this.#on(e))));
  }

  /** Follows "KI-Unterstützung": the only use for it so far. Off, nothing is served. */
  async follow(usable: boolean) {
    this.#usable = usable;
    if (!phoneBackend) return;
    try {
      if (usable) this.paired = await phoneBackend.resume();
      else {
        this.waiting = null;
        await phoneBackend.stop();
      }
    } catch {
      // The code says so when it is asked for.
    }
  }

  /** Shows the code. */
  async show() {
    if (!phoneBackend) return;
    const mine = ++this.#shown;
    this.link = this.trouble = null;
    this.here = this.lost = false;
    clearTimeout(this.#timer);
    try {
      const link = await phoneBackend.link();
      if (mine !== this.#shown) return;
      this.link = link;
      if (!link) this.trouble = 'network';
      else this.#timer = setTimeout(() => (this.lost = !this.here), LOST_MS);
    } catch {
      if (mine === this.#shown) this.trouble = 'failed';
    }
  }

  hide() {
    this.#shown++;
    clearTimeout(this.#timer);
    this.link = null;
    void phoneBackend?.hide().catch(() => {});
  }

  /** "Entkoppeln". False: the key could not be removed. */
  async forget(): Promise<boolean> {
    try {
      await phoneBackend?.forget();
      this.paired = false;
      return true;
    } catch {
      return false;
    }
  }

  async #on(e: PhoneEvent) {
    if (!this.#usable) return;
    this.paired = this.here = true;
    this.lost = false;
    if (e.kind === 'seen') return;
    let photo: Photo | null = null;
    let unreadable = false;
    try {
      if (e.photo) photo = await readPhoto(blobOf(e.photo));
    } catch {
      unreadable = true;
    }
    if (!this.#usable) return;
    const t = m().assist.phone;
    if (photo || e.text) this.waiting = { photo: photo ?? this.waiting?.photo ?? null, text: joinWords(this.waiting?.text ?? '', e.text) };
    if (unreadable) return notice.show(t.unreadable, null, 'warn');
    // The panel takes it by itself, or offers it.
    if (describe.watched && describe.phase === 'write' && !describe.proposal) return;
    if (describe.proposal || describe.phase !== 'write') notice.show(t.later);
    else notice.show(photo ? t.photoCame : t.textCame, { label: m().assist.look, run: () => describe.look() });
  }

  /** Puts what came into "Teil beschreiben". A photo that had to go for it can come back. */
  take() {
    const a = this.waiting;
    this.waiting = null;
    this.open = false;
    if (!a) return;
    const old = { photo: describe.photo, text: describe.text };
    describe.accept(a.photo, a.text);
    if (!a.photo || !old.photo) return;
    const text = describe.text;
    notice.show(
      m().assist.phone.replaced,
      undoAction(() => {
        if (describe.photo !== a.photo) return;
        describe.photo = old.photo;
        if (describe.text === text) describe.text = old.text;
        this.waiting ??= a;
      }),
    );
  }

  /** Leaves out what came; the photo there stays. */
  drop() {
    const a = this.waiting;
    this.waiting = null;
    if (a) notice.show(m().assist.phone.dropped, undoAction(() => (this.waiting ??= a)));
  }
}

export const phone = new PhoneLink();
