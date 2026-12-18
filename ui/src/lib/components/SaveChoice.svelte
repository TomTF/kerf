<script lang="ts">
  /**
   * Before saving over a library entry: overwrite it, keep it and save a new one, or cancel.
   * `many`: several parts are being saved.
   */
  import type { Question } from '../cam/keep';
  import { m } from '../i18n/i18n.svelte';
  import Button from './Button.svelte';
  import ConfirmBox from './ConfirmBox.svelte';

  let {
    question,
    many = false,
    onreplace,
    onnew,
    oncancel,
  }: { question: Question; many?: boolean; onreplace: () => void; onnew: () => void; oncancel: () => void } = $props();

  const t = $derived(m().library.keep);
  const text = $derived(question.kind === 'from' ? t.overwriteQuestion(question.item.name) : t.taken(question.item.name));
</script>

<ConfirmBox label={text} {oncancel}>
  <p>{text}</p>
  <!-- No blue here: "Auf die Tafel" above stays the one main action, and overwriting is not
       the choice to push. -->
  <Button onclick={onreplace}>{t.overwrite}</Button>
  <Button onclick={onnew}>{many ? t.asNewMany : t.asNew}</Button>
  <Button onclick={oncancel}>{m().common.cancel}</Button>
</ConfirmBox>
