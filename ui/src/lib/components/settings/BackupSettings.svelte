<script lang="ts">
  /**
   * Einstellungen › Sicherung (B1–B5): when the last one was made and where to, another folder, and
   * the way back: which state, what of it, which parts. One page at a time, "‹ Zurück" on each.
   * The web demo has no folder: it saves a file and loads one.
   */
  import Button from '../Button.svelte';
  import PartThumb from '../PartThumb.svelte';
  import type { Copy, Place } from '../../backup/backend';
  import { backup } from '../../backup/backup.svelte';
  import { momentText } from '../../i18n/moment';
  import { BackupError } from '../../backup/file';
  import { nothing, dated, type MachineOffer, type Offer, type PartOffer } from '../../backup/plan';
  import { templateSize } from '../../cam/catalog';
  import { history } from '../../history/history.svelte';
  import { m } from '../../i18n/i18n.svelte';
  import { job } from '../../job/job.svelte';
  import { notice, undoAction } from '../../notice.svelte';
  import { pickFile } from '../../profile/file';
  import { profiles } from '../../profile/profile.svelte';
  import { profileName } from '../../profile/words';

  const t = $derived(m().backup);
  type Page = 'main' | 'where' | 'list' | 'what' | 'parts';
  let page = $state<Page>('main');
  let error = $state<string | null>(null);
  let working = $state(false);

  void backup.look();
  $effect(() => {
    backup.shown = true;
    return () => (backup.shown = false);
  });
  void history.load();
  const f = $derived(backup.folder);
  const c = $derived(backup.counts);

  function go(to: Page) {
    error = null;
    page = to;
  }

  async function now() {
    if (await backup.make(true)) notice.show(t.done);
  }

  let places = $state.raw<Place[]>([]);
  let path = $state('');
  async function where() {
    go('where');
    path = '';
    working = true;
    places = await backup.places().catch(() => []);
    working = false;
  }
  const placeName = (p: Place) => p.cloud ?? (/^[D-Z]:/i.test(p.path) ? (p.stick ? t.stick : t.drive)(p.path.slice(0, 2).toUpperCase(), p.name) : t.documents);
  async function move(dir: string) {
    working = true;
    const ok = await backup.move(dir.trim());
    working = false;
    if (!ok) return void (error = t.noPlace);
    go('main');
    notice.show(t.moved);
  }

  /** As many states as fit before "ältere zeigen". */
  const FIRST = 10;
  let copies = $state.raw<Copy[]>([]);
  let all = $state(false);
  async function list() {
    go('list');
    all = false;
    working = true;
    copies = await backup.list().catch(() => []);
    working = false;
  }

  let offer = $state.raw<Offer | null>(null);
  let tick = $state({ parts: true, jobs: true, gone: false });
  let chosen = $state.raw<ReadonlySet<PartOffer>>(new Set());
  let machines = $state.raw<ReadonlySet<MachineOffer>>(new Set());
  const from = $derived(offer?.head);
  /** Which PC the state is from, when it is another one than this. */
  const other = $derived(from && f?.last && from.pc !== f.last.pc ? from.pc : null);

  async function open(read: Promise<Offer>) {
    error = null;
    working = true;
    try {
      const o = await read;
      offer = o;
      // Only what is missing: the rest is offered.
      chosen = new Set(o.parts.filter((p) => p.why === 'missing'));
      machines = new Set(o.machines.filter((x) => !x.known));
      tick = { parts: chosen.size > 0, jobs: o.jobs.length > 0, gone: false };
      go('what');
    } catch (e) {
      error = e instanceof BackupError ? t[e.kind] : t.unreadable;
    }
    working = false;
  }
  async function openFile() {
    const file = await pickFile('.kerf');
    if (file) await open(backup.openFile(file));
  }
  async function save() {
    working = true;
    try {
      notice.show(t.webSaved(await backup.save()));
    } catch {
      error = t.failed;
    }
    working = false;
  }

  const some = <T,>(set: ReadonlySet<T>, x: T): ReadonlySet<T> => {
    const next = new Set(set);
    if (!next.delete(x)) next.add(x);
    return next;
  };
  function tickParts() {
    // Nothing chosen yet: a tick here is a choice to be made.
    if (!chosen.size) return go('parts');
    tick.parts = !tick.parts;
  }
  const pickedParts = $derived(tick.parts ? [...chosen] : []);
  const pickedJobs = $derived([...(tick.jobs ? (offer?.jobs ?? []) : []), ...(tick.gone ? (offer?.goneJobs ?? []) : [])]);
  const none = $derived(!pickedParts.length && !pickedJobs.length && !machines.size);
  const count = (why: PartOffer['why']) => offer?.parts.filter((p) => p.why === why).length ?? 0;
  /** What there is, and how many of them once the operator chose. */
  const partsText = $derived.by(() => {
    if (!offer) return '';
    const missing = offer.parts.filter((p) => p.why === 'missing');
    const text = t.libraryText(missing.length, count('other'), count('gone'));
    return chosen.size === missing.length && missing.every((p) => chosen.has(p)) ? text : `${text} · ${t.chosen(chosen.size, offer.parts.length)}`;
  });
  /** All of a group, or none when all are chosen. */
  const allOf = (why: PartOffer['why']) => offer!.parts.filter((p) => p.why === why);
  const full = (why: PartOffer['why']) => allOf(why).every((p) => chosen.has(p));
  function tickGroup(why: PartOffer['why']) {
    const group = new Set(allOf(why));
    chosen = full(why) ? new Set([...chosen].filter((p) => !group.has(p))) : new Set([...chosen, ...group]);
    tick.parts = chosen.size > 0;
  }
  const GROUPS = $derived([
    { why: 'missing' as const, title: t.missing },
    { why: 'other' as const, title: t.differ },
    { why: 'gone' as const, title: t.deleted },
  ]);

  function bring() {
    if (!offer) return;
    const r = backup.bring(offer, { parts: pickedParts, jobs: pickedJobs, machines: [...machines] });
    if (!r) return void (error = t.full);
    notice.show(r.text, undoAction(r.undo));
    offer = null;
    go('main');
  }

  function sizeOf(p: PartOffer): string {
    const size = templateSize(p.item.template);
    if (!p.here) return size;
    const here = templateSize(p.here.template);
    return here === size ? t.sizeSame(size, p.how ?? '') : t.sizeHere(size, here);
  }
  function machineText(x: MachineOffer): string {
    const name = profileName(x.profile);
    return profiles.list.some((p) => profileName(p) === name) ? t.machineOther(dated(name, offer!.head.at, 80), x.cuts) : t.machineMissing(name);
  }
</script>

{#snippet back(to: Page)}
  <div class="back"><Button variant="text" onclick={() => go(to)}>‹ {t.back}</Button></div>
{/snippet}
{#snippet check(on: boolean)}<span class="check" class:on aria-hidden="true">{on ? '✓' : ''}</span>{/snippet}
{#snippet tickRow(on: boolean, title: string, text: string, ontick: () => void)}
  <button type="button" class="line" role="checkbox" aria-checked={on} onclick={ontick}>
    {@render check(on)}<span class="text"><b>{title}</b><small>{text}</small></span>
  </button>
{/snippet}

{#if page === 'main' && !backup.byItself}
  <section>
    <p class="big">{t.counts(c.parts, c.jobs, c.machines)}</p>
    <p>{t.webText}</p>
    <div class="two">
      <Button disabled={working} onclick={() => void openFile()}>{t.webLoad}</Button>
      <Button disabled={working} onclick={() => void save()}>{t.webSave}</Button>
    </div>
    {#if error}<p class="warn" role="alert">{error}</p>{/if}
  </section>
  <section class="rule"><p class="muted">{t.keys}</p></section>
{:else if page === 'main'}
  <section>
    <p class="big">{f?.last ? (f.instead ? t.lastHere : t.last)(momentText(f.last.at, true)) : t.none}</p>
    {#if backup.failed}<p class="warn" role="status">{t.failed}</p>{/if}
    {#if f?.instead}
      <p class="warn" role="status">{t.away(f.dir)}</p>
      <p>{t.meanwhile(f.instead)}</p>
    {:else}
      <p>{t.byItself}</p>
    {/if}
    {#if backup.shrunk}<p class="warn">{t.shrunk(...backup.shrunk)}</p>{/if}
    <p class="muted">{t.counts(c.parts, c.jobs, c.machines)}</p>
  </section>
  <section class="rule">
    <h3>{t.folder}</h3>
    {#if f}
      <div>
        <p class="path">{f.dir}</p>
        {#if f.instead}
          {#if f.there}<p class="muted">{t.thereLast(momentText(f.there.at, true))}</p>{/if}
        {:else if f.cloud}<p class="muted">{t.inCloud(f.cloud)}</p>
        {:else if f.same_disk}<p class="warn">{t.onlyHere}</p>
        {:else}<p class="muted">{t.otherDisk}</p>{/if}
      </div>
    {/if}
    <div class="two">
      <Button onclick={() => void where()}>{t.other}</Button>
      <Button disabled={backup.busy || job.busy} onclick={() => void now()}>{backup.busy ? t.saving : f?.instead ? t.retry : t.now}</Button>
    </div>
    {#if job.busy}<p class="muted">{t.jobRuns}</p>{/if}
  </section>
  <section class="rule">
    <h3>{t.restore}</h3>
    <p>{t.restoreText}</p>
    <div class="two"><Button onclick={() => void list()}>{t.see} ›</Button></div>
  </section>
  <section class="rule"><p class="muted">{t.keys}</p></section>
{:else if page === 'where'}
  <section>
    {@render back('main')}
    <p class="big">{t.where}</p>
    {#if error}<p class="warn" role="alert">{error}</p>{/if}
    {#if working && !places.length}<p class="muted">{t.reading}</p>{/if}
    <div class="lines">
      {#each places as p (p.path)}
        {@const on = p.path === f?.dir}
        <button type="button" class="line" disabled={working || on} onclick={() => void move(p.path)}>
          <span class="text"><b>{placeName(p)}</b><small class="mono">{p.path}</small></span>
          {#if on}<span class="now">{t.here}</span>{:else}<span class="go" aria-hidden="true">›</span>{/if}
        </button>
      {/each}
    </div>
  </section>
  <section class="rule">
    <h3>{t.own}</h3>
    <label class="field"><span>{t.ownHint}</span><input bind:value={path} spellcheck="false" autocomplete="off" /></label>
    <div class="take"><Button size="l" stacked state={working || !path.trim() ? 'locked' : 'ready'} why={path.trim() ? null : t.typeFirst} onclick={() => void move(path)}>{t.take}</Button></div>
  </section>
{:else if page === 'list'}
  <section>
    {@render back('main')}
    <div class="head"><p class="big">{t.which}</p><Button variant="quiet" disabled={working} onclick={() => void openFile()}>{t.file}</Button></div>
    {#if error}<p class="warn" role="alert">{error}</p>{/if}
    {#if working && !copies.length}<p class="muted">{t.reading}</p>
    {:else if !copies.length}<p>{t.noCopies}</p>{/if}
    <div class="lines">
      {#each all ? copies : copies.slice(0, FIRST) as x (x.path)}
        <button type="button" class="line" disabled={working} onclick={() => void open(backup.open(x))}>
          <span class="text"><b>{momentText(x.at)}</b><small>{t.copy(x.parts, x.jobs)}{f?.last && x.pc !== f.last.pc ? ` · ${x.pc}` : ''}</small></span>
          <span class="go" aria-hidden="true">›</span>
        </button>
      {/each}
    </div>
    {#if !all && copies.length > FIRST}<div><Button variant="text" onclick={() => (all = true)}>{t.more(copies.length - FIRST)} ▾</Button></div>{/if}
  </section>
{:else if page === 'what' && offer}
  <section>
    {@render back(backup.byItself ? 'list' : 'main')}
    <div>
      <p class="big">{momentText(offer.head.at)}</p>
      {#if !nothing(offer)}<p class="muted">{backup.byItself ? (other ? t.fromPc(other) : t.fromHere) : ''} {t.what}</p>{/if}
    </div>
    {#if nothing(offer)}
      <p><b>{t.nothing}</b> {t.nothingText}</p>
    {:else}
      <div class="lines">
        {#if offer.parts.length}
          <div class="split">
            {@render tickRow(tick.parts && chosen.size > 0, t.library, partsText, tickParts)}
            <Button variant="text" onclick={() => go('parts')}>{t.choose} ›</Button>
          </div>
        {/if}
        {#if offer.jobs.length}{@render tickRow(tick.jobs, t.history, t.historyText(offer.jobs.length), () => (tick.jobs = !tick.jobs))}{/if}
        {#if offer.goneJobs.length}{@render tickRow(tick.gone, t.historyGone, t.historyGoneText(offer.goneJobs.length), () => (tick.gone = !tick.gone))}{/if}
        {#each offer.machines as x (x)}{@render tickRow(machines.has(x), t.machine, machineText(x), () => (machines = some(machines, x)))}{/each}
      </div>
      <p>{t.only}</p>
      {#if error}<p class="warn" role="alert">{error}</p>{/if}
      <Button variant="primary" size="l" stacked state={none ? 'locked' : 'ready'} why={none ? t.pick : null} onclick={bring}>{none ? t.goNone : t.go(pickedParts.length, pickedJobs.length, machines.size)}</Button>
    {/if}
  </section>
{:else if page === 'parts' && offer}
  <section>
    {@render back('what')}
    <p class="big">{t.whichParts}</p>
    {#each GROUPS as g (g.why)}
      {#if count(g.why)}
        <div class="lines">
          <div class="group"><h3>{g.title}</h3><Button variant="text" onclick={() => tickGroup(g.why)}>{full(g.why) ? t.noOne : t.every}</Button></div>
          {#each offer.parts.filter((p) => p.why === g.why) as p (p.item.uid)}
            <button type="button" class="line" role="checkbox" aria-checked={chosen.has(p)} onclick={() => ((chosen = some(chosen, p)), (tick.parts = chosen.size > 0))}>
              {@render check(chosen.has(p))}
              <span class="thumb"><PartThumb template={p.item.template} /></span>
              <span class="text"><b>{p.item.name}</b><small>{sizeOf(p)}</small></span>
            </button>
          {/each}
        </div>
      {/if}
    {/each}
    <div class="use"><Button onclick={() => go('what')}>{t.useParts(chosen.size)}</Button></div>
  </section>
{/if}

<style>
  section.rule {
    padding-top: var(--space-5);
    border-top: 1px solid var(--border);
  }
  p {
    margin: 0;
    font-size: 15px;
    line-height: 1.5;
    color: var(--text-2);
  }
  p b {
    color: var(--text);
  }
  .big {
    font-family: var(--font-display);
    font-size: 22px;
    font-weight: 600;
    line-height: 1.3;
    color: var(--text);
  }
  .muted {
    color: var(--text-muted);
  }
  .warn {
    color: var(--warn);
  }
  .path {
    font-family: var(--font-mono);
    font-size: 14px;
    color: var(--text);
    overflow-wrap: anywhere;
    user-select: text;
  }
  /* The way back stands at the edge of the text, not indented by its button. */
  .back {
    margin: calc(-1 * var(--space-4)) 0 calc(-1 * var(--space-2)) calc(-1 * var(--space-4));
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
  }
  .lines {
    display: flex;
    flex-direction: column;
  }
  .line {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    width: 100%;
    min-width: 0;
    min-height: 60px;
    padding: var(--space-2) 0;
    border: none;
    background: none;
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .line:disabled {
    cursor: default;
  }
  .lines > * + *:not(.group + *) {
    border-top: 1px solid var(--border);
  }
  .split {
    display: flex;
    align-items: center;
  }
  .split > :global(.btn) {
    flex: none;
    padding-right: 0;
  }
  .text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .text b {
    font-size: 16px;
    font-weight: 600;
  }
  .text small {
    font-size: 14px;
    color: var(--text-muted);
  }
  .text .mono {
    font-family: var(--font-mono);
    font-size: 13px;
    overflow-wrap: anywhere;
  }
  .go {
    font-size: 18px;
    font-weight: 600;
  }
  .take {
    display: grid;
  }
  .now {
    font-size: 14px;
    color: var(--text-muted);
  }
  .group {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .group h3 {
    font-size: 14px;
    color: var(--text-muted);
  }
  .group > :global(.btn) {
    padding-right: 0;
  }
  /* In reach however long the list is. */
  .use {
    position: sticky;
    bottom: 0;
    display: grid;
    padding: var(--space-3) 0;
    background: var(--bg);
  }
  .check {
    flex: none;
    display: grid;
    place-items: center;
    width: 26px;
    height: 26px;
    border: 1.5px solid var(--rim);
    border-radius: 7px;
    color: var(--accent);
    font-weight: 700;
  }
  .thumb {
    flex: none;
    width: 44px;
    height: 44px;
  }
</style>
