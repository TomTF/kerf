<script lang="ts">
  /** A name on one line; where it is too long it is cut in the middle, as numbers stand at the end. */
  let { name }: { name: string } = $props();
  const END = 5;
</script>

{#if name.length > 12}<span class="long"><span class="start">{name.slice(0, -END)}</span><span>{name.slice(-END)}</span></span>{:else}{name}{/if}

<style>
  .long {
    display: flex;
    min-width: 0;
    white-space: pre;
  }
  .start {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
</style>
