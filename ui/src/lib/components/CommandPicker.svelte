<script lang="ts">
  import { commands, GROUPS, type Command } from '../gcode-help';
  import { m } from '../i18n/i18n.svelte';
  import RiskTag from './RiskTag.svelte';

  let { onpick }: { onpick: (c: Command) => void } = $props();

  let group = $state(GROUPS[0]!);
  const items = $derived(commands().filter((c) => c.group === group));
  const t = $derived(m().console);
</script>

<div class="picker">
  <div class="tabs" role="tablist" aria-label={t.groupsLabel}>
    {#each GROUPS as g (g)}
      <button type="button" role="tab" aria-selected={g === group} class:sel={g === group} onclick={() => (group = g)}>{t.groups[g]}</button>
    {/each}
  </div>
  <div class="panel" role="tabpanel" aria-label={t.groups[group]}><ul>
    {#each items as c (c.code)}
      <li>
        <button type="button" onclick={() => onpick(c)}>
          <span class="top"><span class="label">{c.label}</span><RiskTag risk={c.risk} /></span>
          <span class="hint">{c.hint}</span>
          <span class="code mono">{c.code}</span>
        </button>
      </li>
    {/each}
  </ul></div>
</div>

<style>
  .picker {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .tabs {
    display: flex;
    gap: var(--space-1);
    background: var(--bg);
    border-radius: var(--radius-m);
    padding: 3px;
  }
  .tabs button {
    flex: 1;
    min-height: var(--touch);
    border: none;
    border-radius: 9px;
    background: transparent;
    color: var(--text-muted);
    font-weight: 600;
    cursor: pointer;
    outline-offset: -2px;
  }
  .tabs button.sel {
    background: var(--accent-bg-strong);
    color: var(--text);
  }
  .panel {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  li button {
    width: 100%;
    min-height: var(--touch-l);
    padding: var(--space-3);
    border-radius: var(--radius-m);
    border: 1px solid var(--border);
    background: var(--canvas);
    text-align: left;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    cursor: pointer;
  }
  li button:active {
    border-color: var(--accent);
  }
  .top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
  }
  .label {
    font-weight: 600;
    font-size: 15px;
  }
  .hint {
    font-size: 13px;
    color: var(--text-muted);
    line-height: 1.4;
  }
  .code {
    font-size: 13px;
    color: var(--accent-strong);
  }
</style>
