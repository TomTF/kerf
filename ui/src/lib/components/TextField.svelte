<script lang="ts">
  /** A labelled text input in the style of NumberField. */
  let {
    label,
    value = $bindable(),
    placeholder = '',
    maxlength = 40,
  }: { label: string; value: string; placeholder?: string; maxlength?: number } = $props();
</script>

<label class="field">
  <span>{label}</span>
  <input bind:value {placeholder} {maxlength} />
</label>

<style>
  .field {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    min-height: var(--touch);
    padding: 0 var(--space-3);
    background: var(--field);
    border: 1px solid var(--field-border);
    border-radius: var(--radius-s);
    color: var(--text-2);
  }
  .field:focus-within {
    border-color: var(--accent);
  }
  input {
    flex: 1;
    min-width: 0;
    min-height: calc(var(--touch) - 2px);
    background: transparent;
    border: none;
    color: var(--text);
    font: inherit;
    text-align: right;
    outline: none;
  }
</style>
