<script lang="ts">
  /**
   * Before saving over a library entry: overwrite it, keep it and save a new one, or cancel.
   * `many`: several parts are being saved.
   */
  import type { Question } from '../cam/keep';
  import Button from './Button.svelte';
  import ConfirmBox from './ConfirmBox.svelte';

  let {
    question,
    many = false,
    onreplace,
    onnew,
    oncancel,
  }: { question: Question; many?: boolean; onreplace: () => void; onnew: () => void; oncancel: () => void } = $props();

  const text = $derived(
    question.kind === 'from' ? `„${question.item.name}“ in der Bibliothek überschreiben?` : `„${question.item.name}“ gibt es schon in der Bibliothek.`,
  );
</script>

<ConfirmBox label={text} {oncancel}>
  <p>{text}</p>
  <!-- No blue here: "Auf die Tafel" above stays the one main action, and overwriting is not
       the choice to push. -->
  <Button onclick={onreplace}>Überschreiben</Button>
  <Button onclick={onnew}>{many ? 'Als neue Teile speichern' : 'Als neues Teil speichern'}</Button>
  <Button onclick={oncancel}>Abbrechen</Button>
</ConfirmBox>
