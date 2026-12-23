<script lang="ts">
  /**
   * "Teil beschreiben" in the side panel of the sketch (concept 13): the words, then what Kerf is
   * waiting for, a question back, or why there is no proposal. The words always stay.
   */
  import { onMount } from 'svelte';
  import Button from '../../lib/components/Button.svelte';
  import ScrollArea from '../../lib/components/ScrollArea.svelte';
  import { describe } from '../../lib/assist/describe.svelte';
  import { assist, hostName, reachOf } from '../../lib/assist/settings.svelte';
  import { m } from '../../lib/i18n/i18n.svelte';
  import { nav } from '../../lib/nav.svelte';

  const t = $derived(m().assist);
  const own = $derived(assist.provider === 'other' || assist.provider === 'local');
  const who = $derived(assist.provider === null ? '' : own ? hostName(assist.address(assist.provider)) : t.names[assist.provider]);
  const reach = $derived(assist.provider && own ? reachOf(assist.address(assist.provider)) : 'internet');
  const failure = $derived(describe.failure);

  let reply = $state('');
  /** "Andere Antwort": the field instead of the answers to tap. */
  let typing = $state(false);
  $effect(() => {
    void describe.question;
    reply = '';
    typing = false;
  });

  onMount(() => {
    describe.watched = true;
    return () => (describe.watched = false);
  });

  /** Enter sends, Shift+Enter makes a new line. */
  function enter(e: KeyboardEvent, send: () => void) {
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
    e.preventDefault();
    send();
  }
  /** The cursor where the operator goes on writing; not while reading back (a failure, a wait). */
  const focus = (node: HTMLElement) => node.focus({ preventScroll: true });

  function self() {
    describe.write();
    describe.open = false;
  }
</script>

<section class="panel" aria-labelledby="describe-title">
  <header>
    <h2 id="describe-title">{t.title}</h2>
    <Button variant="text" onclick={() => (describe.open = false)}>{t.close}</Button>
  </header>
  <ScrollArea>
    {#if describe.phase === 'write' && describe.proposal}
      <!-- It came while the operator went on drawing: it waits, and never takes the canvas by itself. -->
      <p class="quote">{describe.text}</p>
      <p class="say" role="status">{t.ready}</p>
      <Button onclick={() => (describe.shown = true)}>{t.look}</Button>
    {:else if describe.phase === 'write'}
      <textarea bind:value={describe.text} rows="4" maxlength="2000" aria-label={t.title} placeholder={t.example} onkeydown={(e) => enter(e, () => describe.start())} use:focus></textarea>
      <Button variant="primary" size="l" disabled={!describe.text.trim()} onclick={() => describe.start()}>{t.draw}</Button>
      <p class="hint">{reach === 'internet' ? t.goes.internet(who) : t.goes[reach]}</p>
    {:else}
      <p class="quote">{describe.text}</p>
      {#if describe.phase === 'wait'}
        <p class="say" role="status">{t.waiting}</p>
        <p class="hint">{describe.slow ? t.slow : t.waitHint}</p>
        <Button onclick={() => describe.cancel()}>{m().common.cancel}</Button>
      {:else if describe.phase === 'question' && describe.question}
        <p class="say ask" role="status">{describe.question.question}</p>
        {#if describe.question.answers.length && !typing}
          <div class="pair">
            {#each describe.question.answers as a (a)}<Button onclick={() => describe.answer(a)}>{a}</Button>{/each}
            <Button onclick={() => (typing = true)}>{t.otherAnswer}</Button>
          </div>
        {:else}
          <form class="reply" onsubmit={(e) => (e.preventDefault(), describe.answer(reply))}>
            <input bind:value={reply} maxlength="300" aria-label={t.answer} placeholder={t.answer} autocomplete="off" use:focus />
            <Button type="submit" disabled={!reply.trim()}>{t.send}</Button>
          </form>
        {/if}
        <p class="hint">{t.askHint}</p>
        <div class="row"><Button variant="text" onclick={() => describe.write()}>{t.edit} ›</Button></div>
      {:else if describe.phase === 'limit'}
        <p class="say" role="status">{t.full(assist.limit)}</p>
        <p class="hint">{t.fullHint}</p>
        <div class="pair">
          <Button onclick={() => describe.retry()}>{t.anyway}</Button>
          <Button onclick={() => (nav.settings = 'assist')}>{t.options}</Button>
          <Button onclick={self}>{t.self}</Button>
          <Button onclick={() => describe.write()}>{t.edit}</Button>
        </div>
      {:else if failure && failure.kind !== 'cancelled'}
        <p class="say" role="status">{failure.kind === 'unclear' ? t.unclear : t.failure[failure.kind](who)}</p>
        <p class="hint">{failure.kind === 'unclear' ? t.unclearHint : t.stays}</p>
        <div class="pair">
          {#if failure.kind === 'key' || failure.kind === 'model' || failure.kind === 'address' || failure.kind === 'store'}
            <Button onclick={() => (nav.settings = 'assist')}>{failure.kind === 'key' ? t.checkKey : t.options}</Button>
          {:else}
            <Button onclick={() => describe.retry()}>{t.retry}</Button>
          {/if}
          <Button onclick={self}>{t.self}</Button>
        </div>
        <div class="row"><Button variant="text" onclick={() => describe.write()}>{t.edit} ›</Button></div>
      {/if}
    {/if}
  </ScrollArea>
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
    margin: -14px 0;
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
  input {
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
  input {
    min-height: var(--touch);
    padding: 0 var(--space-3);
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
  .ask {
    font-weight: 600;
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
  .reply {
    display: flex;
    gap: var(--space-2);
  }
  .row {
    margin-left: calc(-1 * var(--space-4));
  }
</style>
