<script lang="ts">
  /** Why a place gave nothing, and what helps. */
  import Button from '../../lib/components/Button.svelte';
  import TroubleLine from './TroubleLine.svelte';
  import { m } from '../../lib/i18n/i18n.svelte';
  import { drawing } from '../../lib/cam/file.svelte';
  import { model } from '../../lib/models/parts.svelte';
  import { nav } from '../../lib/nav.svelte';
  import { PASSWORD, places, troubleText } from '../../lib/places/places.svelte';
  import { sameFile } from '../../lib/places/source';
  import { day } from '../../lib/places/words';

  const t = $derived(m().places.trouble);
  const f = $derived(places.trouble);
  /** What is open beside it: that state need not be offered again. */
  const open = $derived(places.view === null ? (model.open ? (model.from?.kind === 'file' ? model.from.from : null) : drawing.from) : null);
  const beside = $derived(!!f?.file && !!open && sameFile(open.at, f.file) && open.at.modified === f.file.modified && open.at.size === f.file.size);
  const copy = $derived(f?.file && !beside ? f.file : null);
  /** When the state Kerf still has was written; when it was opened if nobody says that. */
  const of = $derived(copy ? day(copy.modified ?? copy.opened, true) : '');
  const hint = $derived.by(() => {
    if (!f) return '';
    if (copy) return t.stillHas(of);
    if (beside && open?.old) return m().places.old(day(open.at.modified ?? open.when, true));
    if (f.ftp && (f.kind === 'offline' || f.kind === 'timeout')) return t.serverHint;
    if (f.kind === 'away') return t.awayHint;
    return f.kind === 'server' || f.kind === 'store' ? f.detail : '';
  });
  const server = $derived(f?.ftp && !f.unset && !['gone', 'large', 'denied'].includes(f.kind) ? f.ftp : null);
  /** Trying again helps only where something can have changed by itself. */
  const again = $derived(f && ['offline', 'timeout', 'away', 'server', 'store', 'denied'].includes(f.kind) && !f.unset);
  function check() {
    nav.interface = f?.unset ? 'new' : f?.kind === 'login' ? `${server}${PASSWORD}` : server;
    nav.settings = 'interfaces';
  }
</script>

{#if f && f.kind !== 'stopped'}
  <TroubleLine text={troubleText(f)} {hint}>
    {#if f.unset}<Button variant="text" onclick={check}>{m().places.add} ›</Button>
    {:else if server}<Button variant="text" onclick={check}>{f.kind === 'login' ? t.newPassword : t.check} ›</Button>{/if}
    {#if copy}<Button onclick={() => places.openCopy(copy, f)}>{t.openOld(of)}</Button>
    {:else if again}<Button onclick={() => places.retry()}>{t.retry}</Button>{/if}
  </TroubleLine>
{/if}
