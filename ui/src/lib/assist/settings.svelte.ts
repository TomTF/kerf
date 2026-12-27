/**
 * "KI-Unterstützung" as set in Einstellungen. Off from the start; off means nothing of it shows
 * outside Einstellungen and nothing is sent. `usable` is what the rest of the app asks.
 */
import { assistBackend, failureOf, PROVIDERS, type Failure, type Model, type Provider } from './backend';
import { kept } from '../store/kept';

const KEY = 'kerf.ai';
export const LIMIT = 100;

/** How a model did with the sample parts (samples.ts). */
export interface Score {
  right: number;
  of: number;
  at: number;
}

interface Saved {
  on: boolean;
  /** Chosen last; null until the first choice. */
  provider: Provider | null;
  models: Partial<Record<Provider, Model>>;
  addresses: Partial<Record<Provider, string>>;
  /** When the key (or address) was last accepted. */
  accepted: Partial<Record<Provider, number>>;
  limit: number;
  /** Requests in `month` (2026-12), counted on this device over all providers. */
  used: { month: string; n: number };
  scores: Record<string, Score>;
}

const fresh = (): Saved => ({ on: false, provider: null, models: {}, addresses: {}, accepted: {}, limit: LIMIT, used: { month: '', n: 0 }, scores: {} });

const obj = (x: unknown): Record<string, unknown> => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {});

/** What was saved, each part only if it is what it should be. */
export function readSaved(text: string | null): Saved {
  const out = fresh();
  let o: Record<string, unknown>;
  try {
    o = obj(JSON.parse(text ?? 'null'));
  } catch {
    return out;
  }
  out.on = o.on === true;
  if (PROVIDERS.includes(o.provider as Provider)) out.provider = o.provider as Provider;
  for (const p of PROVIDERS) {
    const model = obj(obj(o.models)[p]);
    if (typeof model.id === 'string' && model.id) out.models[p] = { id: model.id, name: typeof model.name === 'string' ? model.name : model.id };
    const address = obj(o.addresses)[p];
    if (typeof address === 'string') out.addresses[p] = address;
    const at = obj(o.accepted)[p];
    if (typeof at === 'number' && Number.isFinite(at)) out.accepted[p] = at;
  }
  if (Number.isInteger(o.limit) && (o.limit as number) >= 1) out.limit = o.limit as number;
  const used = obj(o.used);
  if (typeof used.month === 'string' && Number.isInteger(used.n) && (used.n as number) >= 0) out.used = { month: used.month, n: used.n as number };
  for (const [k, v] of Object.entries(obj(o.scores))) {
    const s = obj(v);
    if ([s.right, s.of, s.at].every((x) => typeof x === 'number' && Number.isFinite(x))) out.scores[k] = { right: s.right as number, of: s.of as number, at: s.at as number };
  }
  return out;
}

export const monthOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

/** Which model to start with: the strongest family of each provider, its newest. Without version numbers, so it does not age. */
export function pickModel(provider: Provider, list: Model[]): Model | null {
  const like: Partial<Record<Provider, RegExp>> = { anthropic: /opus/i, openai: /^gpt-[\d.]+$/i, google: /pro/i, xai: /^grok/i };
  const small = /mini|nano|lite|fast|preview|exp|code|search|chat/i;
  const want = like[provider];
  return (want && (list.find((x) => want.test(x.id) && !small.test(x.id)) ?? list.find((x) => want.test(x.id)))) ?? list[0] ?? null;
}

/** How far the words go: to this computer, into the own network, or over the internet. As `is_near` in crates/kerf-ai. */
export function reachOf(address: string): 'here' | 'network' | 'internet' {
  let host: string;
  try {
    host = new URL(address.includes('://') ? address.trim() : `http://${address.trim()}`).hostname.toLowerCase();
  } catch {
    return 'internet';
  }
  if (host === 'localhost' || host.endsWith('.localhost') || host === '[::1]' || /^127\./.test(host)) return 'here';
  if (/^(10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) || /^\[f[cde]/.test(host) || host.endsWith('.local') || (!host.includes('.') && !host.startsWith('['))) return 'network';
  return 'internet';
}

/** The name of a server for the operator: without protocol and path. */
export const hostName = (address: string) => address.trim().replace(/^[a-z]+:\/\//i, '').replace(/\/.*$/, '');

export const LOCAL_START = 'http://localhost:11434';

const own = (p: Provider) => p === 'other' || p === 'local';

class AssistSettings {
  readonly available = assistBackend !== null;
  #s = $state<Saved>(this.available ? readSaved(storage()) : fresh());
  /** Last characters of the stored keys; null until Einstellungen asked for them. */
  hints = $state<Partial<Record<Provider, string>> | null>(null);
  /** The models of a provider, once asked for. */
  lists = $state<Partial<Record<Provider, Model[]>>>({});
  checking = $state(false);
  /** Why the last check failed, and of whom. */
  failure = $state<(Failure & { provider: Provider }) | null>(null);

  on = $derived(this.available && this.#s.on);
  provider = $derived(this.#s.provider);
  limit = $derived(this.#s.limit);

  model(p: Provider): Model | null {
    return this.#s.models[p] ?? null;
  }
  address(p: Provider): string {
    return this.#s.addresses[p] ?? (p === 'local' ? LOCAL_START : '');
  }
  /** What is sent along as the address: only an own server has one. */
  route(p: Provider): string | null {
    return own(p) ? this.address(p) : null;
  }
  accepted(p: Provider): number | null {
    return this.#s.accepted[p] ?? null;
  }
  score(p: Provider): Score | null {
    const m = this.model(p);
    return (m && this.#s.scores[`${p}|${m.id}`]) ?? null;
  }
  /** Switched on, and the provider's key and a model are there. */
  usable = $derived(this.on && this.#s.provider !== null && this.#s.accepted[this.#s.provider] !== undefined && this.#s.models[this.#s.provider] !== undefined);

  used(now = new Date()): number {
    return this.#s.used.month === monthOf(now) ? this.#s.used.n : 0;
  }
  /** Requests to an own computer cost nothing and are not limited. */
  get limited(): boolean {
    const p = this.#s.provider;
    return p !== null && !(p === 'local' || (p === 'other' && reachOf(this.address(p)) !== 'internet'));
  }
  get full(): boolean {
    return this.limited && this.used() >= this.#s.limit;
  }

  /** Counts requests; back by one for those that never got anywhere. */
  count(n: 1 | -1, now = new Date()) {
    this.#s.used = { month: monthOf(now), n: Math.max(0, this.used(now) + n) };
    this.#save();
  }

  setOn(on: boolean) {
    this.#s.on = on;
    this.failure = null;
    if (!on) void assistBackend?.cancel().catch(() => {});
    this.#save();
  }
  choose(p: Provider) {
    this.#s.provider = p;
    this.failure = null;
    this.#save();
  }
  setModel(p: Provider, model: Model) {
    this.#s.models[p] = { id: model.id, name: model.name };
    this.#save();
  }
  setLimit(n: number) {
    this.#s.limit = n;
    this.#save();
  }
  setScore(p: Provider, model: Model, score: Score) {
    this.#s.scores[`${p}|${model.id}`] = score;
    this.#save();
  }

  /** The stored keys, for the page that shows them. Reads the key store, sends nothing. */
  async look() {
    try {
      this.hints = (await assistBackend?.keys({ other: this.address('other'), local: this.address('local') })) ?? {};
    } catch {
      this.hints = {};
    }
  }

  /**
   * Asks the provider for its models: tests a new `key` or `address`, else what is stored. Only a
   * new one that works replaces the old one.
   */
  async check(p: Provider, change: { key?: string; address?: string } = {}): Promise<boolean> {
    if (!assistBackend || this.checking) return false;
    const address = own(p) ? (change.address ?? this.address(p)).trim() : null;
    this.checking = true;
    this.failure = null;
    try {
      const list = await assistBackend.models(p, address, change.key?.trim() || null);
      if (!list.length) throw { kind: 'model', detail: '' } satisfies Failure;
      this.lists[p] = list;
      if (address !== null) this.#s.addresses[p] = address;
      this.#s.accepted[p] = Date.now();
      const now = this.#s.models[p];
      if (!now || !list.some((x) => x.id === now.id)) {
        const first = pickModel(p, list);
        if (first) this.#s.models[p] = { id: first.id, name: first.name };
      }
      this.#save();
      await this.look();
      return true;
    } catch (e) {
      const f = failureOf(e);
      this.failure = { ...f, provider: p };
      // The stored key no longer holds. A new one that was refused leaves the old one as it was.
      if (f.kind === 'key' && change.key === undefined && change.address === undefined) this.refuse(p);
      return false;
    } finally {
      this.checking = false;
    }
  }

  /** The provider does not take the key any more: nothing of the support shows until one is accepted. */
  refuse(p: Provider) {
    delete this.#s.accepted[p];
    this.#save();
  }

  async removeKey(p: Provider) {
    try {
      await assistBackend?.removeKey(p, this.route(p));
    } catch (e) {
      this.failure = { ...failureOf(e), provider: p };
      return;
    }
    delete this.#s.accepted[p];
    delete this.lists[p];
    this.#save();
    await this.look();
  }

  #save() {
    try {
      kept.setItem(KEY, JSON.stringify(this.#s));
    } catch {
      // Not kept: holds until the app closes.
    }
  }
}

function storage(): string | null {
  try {
    return typeof localStorage === 'undefined' ? null : kept.getItem(KEY);
  } catch {
    return null;
  }
}

export const assist = new AssistSettings();
