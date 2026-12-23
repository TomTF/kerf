<script lang="ts">
  /**
   * "Teil beschreiben" in the side panel of the sketch (concept 13): the words, then what Kerf is
   * waiting for, a question back, or why there is no proposal. The words always stay.
   */
  import { onMount, untrack } from 'svelte';
  import Button from '../../lib/components/Button.svelte';
  import Dictate from '../../lib/components/Dictate.svelte';
  import Icon from '../../lib/components/Icon.svelte';
  import ThinkingLine from '../../lib/components/ThinkingLine.svelte';

  import PhotoBox from './PhotoBox.svelte';
  import { pictureIn } from '../../lib/assist/photo';
  import ScrollArea from '../../lib/components/ScrollArea.svelte';
  import { describe } from '../../lib/assist/describe.svelte';
  import { assist } from '../../lib/assist/settings.svelte';
  import { failureText, reach, whoText } from '../../lib/assist/words';
  import { m } from '../../lib/i18n/i18n.svelte';
  import { nav } from '../../lib/nav.svelte';
  import { phone } from '../../lib/phone/phone.svelte';

  const t = $derived(m().assist);
  /** What leaves this computer, and for where. */
  const goes = $derived.by(() => {
    const to = describe.photo ? t.photo.goes : t.goes;
    const far = reach();
    return far === 'internet' ? to.internet(whoText()) : to[far];
  });
  /** A change to the proposal, which stays on the canvas meanwhile. */
  const changing = $derived(describe.changing);
  const failure = $derived(describe.failure);

  let reply = $state('');
  /** "Andere Antwort": the field instead of the answers to tap. */
  let typing = $state(false);
  $effect(() => {
    void describe.question;
    reply = '';
    typing = false;
  });

  let fileInput: HTMLInputElement | undefined = $state();
  /** A photo is held over the window. */
  let over = $state(false);
  /** A photo can be added now. */
  const open = $derived(describe.phase === 'write' && !describe.proposal);
  $effect(() => {
    if (!open) phone.open = false;
  });
  /** For a screen reader: it is in the field without a word on the screen. */
  let landed = $state('');
  // What came from the phone goes in by itself where nothing is in its way.
  $effect(() => {
    const came = phone.waiting;
    if (!came || !open || (came.photo && describe.photo)) return;
    landed = came.photo ? t.phone.photoCame : t.phone.textCame;
    untrack(() => phone.take());
  });
  const hasFiles = (e: DragEvent) => open && !!e.dataTransfer?.types.includes('Files');
  function take(files: FileList | null | undefined): boolean {
    const f = open ? pictureIn(files) : null;
    if (f) {
      phone.open = false;
      void describe.attach(f);
    }
    return !!f;
  }

  onMount(() => {
    describe.watched = true;
    return () => (describe.watched = phone.open = false);
  });

  /** Enter sends, Shift+Enter makes a new line. */
  function enter(e: KeyboardEvent, send: () => void) {
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
    e.preventDefault();
    send();
  }
  /** The cursor where the operator goes on writing; not while reading back (a failure, a wait). */
  const focus = (node: HTMLElement) => node.focus({ preventScroll: true });

  /** Off to the settings: the failure is dealt with there, here the words wait. */
  function toOptions(checkKey = false) {
    describe.write();
    nav.settings = 'assist';
    if (checkKey && assist.provider) void assist.check(assist.provider);
  }

  function self() {
    describe.write();
    describe.open = false;
  }
</script>

{#snippet back()}
  {#if changing === null}
    <div class="pair">
      <Button onclick={() => describe.write()}>{t.edit}</Button>
      <Button onclick={self}>{t.self}</Button>
    </div>
  {:else}
    <div class="row"><Button variant="text" onclick={() => describe.write()}>{t.backTo} ›</Button></div>
  {/if}
{/snippet}

<!-- Dropped anywhere in the window: the panel is too narrow to aim at. -->
<svelte:window
  onpaste={(e) => take(e.clipboardData?.files) && e.preventDefault()}
  ondragover={(e) => {
    over = hasFiles(e);
    if (!over) return;
    e.preventDefault();
    e.dataTransfer!.dropEffect = 'copy';
  }}
  ondragleave={(e) => !e.relatedTarget && (over = false)}
  ondrop={(e) => {
    if (over && !take(e.dataTransfer?.files)) describe.noPhoto = true;
    over = false;
  }}
/>

<section class="panel" class:over aria-labelledby="describe-title">
  <header>
    <h2 id="describe-title">{changing === null ? t.title : t.changeEntry}</h2>
    {#if changing === null}<Button variant="text" onclick={() => (describe.open = false)}>{t.close}</Button>{/if}
  </header>
  <p class="sr" role="status">{landed}</p>
  <ScrollArea>
    {#if describe.phase === 'write' && describe.proposal}
      <!-- It came while the operator went on drawing: it waits, and never takes the canvas by itself. -->
      {#if describe.text}<p class="quote">{describe.text}</p>{/if}
      <p class="say" role="status">{t.ready}</p>
      <Button onclick={() => (describe.shown = true)}>{t.look}</Button>

    {:else if describe.phase === 'write'}
      {#if describe.photo && phone.waiting}
        <div class="came">
          <span role="status">{t.phone.another}</span>
          <Button onclick={() => phone.take()}>{t.phone.use}</Button>
          <Button label={t.phone.drop} onclick={() => phone.drop()}><Icon name="close" size={18} /></Button>
        </div>
      {/if}
      <Dictate>
        <textarea class:short={describe.photo} class:line={describe.photo && phone.waiting} bind:value={describe.text} rows="4" maxlength="2000" aria-label={t.title} placeholder={describe.photo ? t.photo.example : t.example} onkeydown={(e) => enter(e, () => describe.start())} use:focus></textarea>
      </Dictate>
      {#if describe.photo}
        <PhotoBox photo={describe.photo} onremove={() => describe.detach()} />

      {:else if phone.available}
        <div class="pair">
          <Button onclick={() => fileInput?.click()}><Icon name="photo" size={20} /> {t.photo.add}</Button>
          <Button expanded={phone.open} onclick={() => (phone.open = !phone.open)}><Icon name="phone" size={20} /> {t.phone.add}</Button>
        </div>
      {:else}
        <Button onclick={() => fileInput?.click()}><Icon name="photo" size={20} /> {t.photo.add}</Button>
      {/if}
      <input
        bind:this={fileInput}
        type="file"
        accept="image/*"
        hidden
        aria-label={t.photo.add}
        onchange={(e) => {
          const input = e.currentTarget;
          if (input.files?.length && !take(input.files)) describe.noPhoto = true;
          input.value = '';
        }}
      />
      {#if describe.noPhoto}<p class="say warn" role="status">{t.photo.unreadable}</p>
      {:else if !describe.photo}<p class="hint how">{t.photo.hint}</p>{/if}
    {:else}
      {#if changing ?? describe.text}<p class="quote">{changing ?? describe.text}</p>{/if}
      {#if describe.phase === 'wait'}
        <ThinkingLine />
        <div class="wait">
          <p class="say" role="status">{t.waiting}</p>
          <p class="hint">{describe.slow ? t.slow : t.waitHint}</p>
        </div>
      {:else if describe.phase === 'question' && describe.question}
        <p class="say ask" role="status">{describe.question.question}</p>
        {#if describe.question.answers.length}
          <div class="pair">
            {#each describe.question.answers as a (a)}<Button onclick={() => describe.answer(a)}>{a}</Button>{/each}
            {#if !typing}<Button onclick={() => (typing = true)}>{t.otherAnswer}</Button>{/if}
          </div>
        {/if}
        {#if typing || !describe.question.answers.length}
          <form class="reply" onsubmit={(e) => (e.preventDefault(), describe.answer(reply))}>
            <Dictate>
              <input bind:value={reply} maxlength="300" aria-label={t.answer} placeholder={t.answer} autocomplete="off" use:focus />
            </Dictate>
            <Button type="submit" disabled={!reply.trim()}>{t.send}</Button>
          </form>
        {/if}
        <p class="hint">{t.askHint}</p>
        <div class="row"><Button variant="text" onclick={() => describe.write()}>{changing === null ? t.edit : t.backTo} ›</Button></div>
      {:else if describe.phase === 'limit'}
        <p class="say" role="status">{t.full(assist.limit)}</p>
        <p class="hint">{t.fullHint}</p>
        <div class="pair">
          <Button onclick={() => describe.retry()}>{t.anyway}</Button>
          <Button onclick={() => toOptions()}>{t.options}</Button>
        </div>
        {@render back()}
      {:else if failure && failure.kind !== 'cancelled'}
        <p class="say" role="status">{failure.kind === 'unclear' ? t.unclear : failureText(failure.kind)}</p>
        <p class="hint">{changing !== null ? t.changeStays : failure.kind === 'unclear' ? t.unclearHint : t.stays}</p>
        <div class="pair">
          {#if failure.kind === 'key' || failure.kind === 'model' || failure.kind === 'address' || failure.kind === 'store' || failure.kind === 'photo'}
            <Button onclick={() => toOptions(failure.kind === 'key')}>{failure.kind === 'key' ? t.checkKey : t.options}</Button>
          {:else if failure.kind !== 'unclear'}
            <Button onclick={() => describe.retry()}>{t.retry}</Button>
          {/if}
          <!-- The way on: other words, or back to what is there. First where asking again rarely helps. -->
          <Button onclick={() => describe.write()}>{changing === null ? t.edit : t.backTo}</Button>
          {#if failure.kind === 'unclear'}<Button onclick={() => describe.retry()}>{t.retry}</Button>{/if}
        </div>
        {#if changing === null}<div class="row"><Button variant="text" onclick={self}>{t.self} ›</Button></div>{/if}
      {/if}
    {/if}
  </ScrollArea>
  {#if describe.phase === 'wait'}
    <!-- Where "Vorschlag zeichnen" was, and in view however long the words are. -->
    <Button size="l" onclick={() => describe.cancel()}>{m().common.cancel}</Button>

  {:else if open}
    <!-- Always in view, with where it goes: a photo pushes the rest down on a low screen. -->
    <Button variant="primary" size="l" disabled={!describe.text.trim() && !describe.photo} onclick={() => describe.start()}>{t.draw}</Button>
    <p class="hint">{goes}</p>
  {/if}
</section>

<style>
  .panel {
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex: none;
    min-height: var(--touch);
  }
  header > :global(.btn) {
    margin-right: calc(-1 * var(--space-4));
  }
  h2 {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
    color: var(--text-muted);
  }
  textarea,
  input:not([hidden]) {
    width: 100%;
    min-width: 0;
    padding: var(--space-3);
    background: var(--field);
    border: 1px solid var(--field-border);
    border-radius: var(--radius-m);
    color: var(--text);
    font: inherit;
    font-size: 15px;
    line-height: 1.45;
    outline: none;
    user-select: text;
  }
  textarea {
    flex: none;
    resize: none;
    field-sizing: content;
    min-height: 98px;
    max-height: 220px;
  }
  /* The photo says most of it, and needs the room. */
  textarea.short {
    min-height: 70px;
  }
  /* Another photo asks for a place: that and the photo there stay in view. */
  textarea.line {
    min-height: var(--touch);
  }
  /* Low screen: the ways to a photo before how else it can be done. */
  @media (max-height: 760px) {
    textarea {
      min-height: 70px;
    }
    .how {
      display: none;
    }
  }
  input {
    min-height: var(--touch);
    padding: 0 var(--space-3);
  }
  textarea::placeholder,
  input::placeholder {
    color: var(--text-muted);
    opacity: 1;
  }
  textarea:focus,
  input:focus {
    border-color: var(--accent);
  }
  .quote {
    margin: 0;
    padding-left: var(--space-3);
    border-left: 3px solid var(--border-strong);
    color: var(--text-2);
    font-size: 14px;
    line-height: 1.4;
    white-space: pre-line;
    overflow-wrap: anywhere;
  }
  .say {
    margin: 0;
    font-size: 15px;
    line-height: 1.4;
  }
  .wait {
    flex: none;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    text-align: center;
  }
  .ask {
    font-weight: 600;
  }
  .warn {
    color: var(--warn);
  }
  /* A photo held over the window: this is where it goes. */
  .over textarea {
    border: 1px dashed var(--accent);
  }
  .hint {
    margin: 0;
    color: var(--text-muted);
    font-size: 14px;
    line-height: 1.4;
  }
  .pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-2);
  }
  .pair > :global(.btn) {
    padding: 0 var(--space-2);
  }
  .came {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    font-size: 14px;
    line-height: 1.3;
  }
  .came span {
    flex: 1;
  }
  .came > :global(.btn) {
    flex: none;
    min-width: var(--touch);
    padding: 0 var(--space-3);
  }
  .reply {
    display: flex;
    gap: var(--space-2);
  }
  .reply > :global(.dictate) {
    flex: 1;
  }
  .row {
    margin-left: calc(-1 * var(--space-4));
  }
</style>
