<script lang="ts">
  /** Why a place gave nothing, and what helps. */
  import Button from '../../lib/components/Button.svelte';
  import LinkState from '../../lib/components/LinkState.svelte';
  import { m } from '../../lib/i18n/i18n.svelte';
  import { drawing } from '../../lib/cam/file.svelte';
  import { model } from '../../lib/models/parts.svelte';
  import { nav } from '../../lib/nav.svelte';
  import { places, troubleText } from '../../lib/places/places.svelte';
  import { sameState } from '../../lib/places/source';
  import { day } from '../../lib/places/words';

  const t = $derived(m().places.trouble);
  const f = $derived(places.trouble);
  /** What is open beside it: that state need not be offered again. */
  const open = $derived(places.view === null ? (model.open ? (model.from?.kind === 'file' ? model.from.from : null) : drawing.from) : null);
  const copy = $derived(f?.file && !(open && sameState(open.at, f.file)) ? f.file : null);
  /** When the state Kerf still has was written; when it was opened if nobody says that. */
  const of = $derived(copy ? day(copy.modified ?? copy.opened, true) : '');
  const hint = $derived.by(() => {
    if (!f) return '';
    if (copy) return t.stillHas(of);
    if (f.ftp && (f.kind === 'offline' || f.kind === 'timeout')) return t.serverHint;
    if (f.kind === 'away') return t.awayHint;
    return f.kind === 'server' || f.kind === 'store' ? f.detail : '';
  });
  const server = $derived(f?.ftp && !f.unset && !['gone', 'large', 'denied'].includes(f.kind) ? f.ftp : null);
  /** Trying again helps only where something can have changed by itself. */
  const again = $derived(f && ['offline', 'timeout', 'away', 'server', 'store', 'denied'].includes(f.kind) && !f.unset);
  function check() {
    nav.interface = f?.unset ? 'new' : server;
    nav.settings = 'interfaces';
  }
</script>

{#if f && f.kind !== 'stopped'}
  <div class="trouble" role="status">
    <div class="words">
      <LinkState text={troubleText(f)} tone="lost" />
      {#if hint}<p>{hint}</p>{/if}
    </div>
    {#if f.unset}<Button variant="text" onclick={check}>{m().places.add} ›</Button>
    {:else if server}<Button variant="text" onclick={check}>{f.kind === 'login' ? t.newPassword : t.check} ›</Button>{/if}
    {#if copy}<Button onclick={() => places.openCopy(copy, troubleText(f))}>{t.openOld(of)}</Button>
    {:else if again}<Button onclick={() => places.retry()}>{t.retry}</Button>{/if}
  </div>
{/if}

<style>
  .trouble {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-4);
    min-height: var(--touch);
    line-height: 1.4;
  }
  .words {
    flex: 1 1 280px;
    min-width: 0;
    font-weight: 600;
  }
  .words > :global(.state .text) {
    white-space: normal;
  }
  p {
    margin: 2px 0 0 var(--space-4);
    font-size: 14px;
    font-weight: 400;
    color: var(--text-muted);
    overflow-wrap: anywhere;
  }
  .trouble > :global(.btn) {
    flex: none;
  }
  .trouble > :global(.btn.text) {
    padding: 0;
  }
</style>
