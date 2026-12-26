/**
 * The pictures Onshape makes of documents and Part Studios. Each is fetched only when its tile is
 * seen, a few at a time, and once: the app core keeps it as a file until Onshape has a new one.
 */
import { SvelteMap } from 'svelte/reactivity';
import { failureOf, type Answer } from './backend';

const AT_ONCE = 3;

export class Pictures {
  /** By address; null: there is none. */
  #urls = new SvelteMap<string, string | null>();
  #waiting: string[] = [];
  #running = 0;
  /** Onshape does not answer, or no more: the tiles do without until the next list came. */
  #stopped = false;

  constructor(
    private load: (address: string) => Promise<Answer<string | null>>,
    private count: (calls: number) => void,
  ) {}

  url(address: string | null | undefined): string | null {
    return (address && this.#urls.get(address)) || null;
  }

  want(address: string | null | undefined) {
    if (!address || this.#stopped || this.#urls.has(address) || this.#waiting.includes(address)) return;
    this.#waiting.push(address);
    void this.#next();
  }

  /** Onshape answered something else, so it can be asked for pictures again. */
  resume() {
    this.#stopped = false;
  }

  /** Forgets them, with the key they came by. */
  clear() {
    this.#waiting = [];
    this.#urls.clear();
  }

  #loading = new Set<string>();
  async #next(): Promise<void> {
    if (this.#running >= AT_ONCE) return;
    const address = this.#waiting.shift();
    if (address === undefined || this.#loading.has(address)) return;
    this.#running++;
    this.#loading.add(address);
    try {
      const a = await this.load(address);
      this.count(a.calls);
      this.#urls.set(address, a.value);
    } catch (e) {
      // Only this one is missing, or all of them would be.
      if (['gone', 'server'].includes(failureOf(e).kind)) this.#urls.set(address, null);
      else {
        this.#stopped = true;
        this.#waiting = [];
      }
    } finally {
      this.#running--;
      this.#loading.delete(address);
    }
    if (this.#waiting.length) void this.#next();
  }
}
