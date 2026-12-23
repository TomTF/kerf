<script lang="ts">
  import type { Snippet } from 'svelte';
  import Button from './Button.svelte';
  import Icon from './Icon.svelte';
  import { dictation } from '../dictation/dictation.svelte';
  import { m } from '../i18n/i18n.svelte';

  /** Around a text field: a microphone in its lower right corner, if there is one to speak into. */
  let { children }: { children: Snippet } = $props();
  let box: HTMLElement | undefined = $state();
</script>

<div class="dictate" class:mic={dictation.available} bind:this={box}>
  {@render children()}
  {#if dictation.available}
    <!-- The cursor stays in the field: leaving it would end the dictation, and the tap then start it anew. -->
    <div class="at" role="presentation" onmousedown={(e) => e.preventDefault()}>
      <Button variant="text" label={m().assist.dictate} onclick={() => dictation.into(box?.querySelector<HTMLElement>('textarea, input'))}><Icon name="mic" size={20} /></Button>
    </div>
  {/if}
</div>

<style>
  .dictate {
    position: relative;
    flex: none;
    display: flex;
    min-width: 0;
  }
  /* The words never run under the microphone. */
  .dictate.mic > :global(textarea),
  .dictate.mic > :global(input:not([hidden])) {
    padding-right: var(--touch);
  }
  .at {
    position: absolute;
    right: 0;
    bottom: 0;
  }
  .at > :global(.btn) {
    width: var(--touch);
    padding: 0;
  }
</style>
