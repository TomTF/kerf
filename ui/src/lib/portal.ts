/**
 * Moves an overlay (keypad, dialog) to the end of `<body>` while it is shown.
 *
 * A fixed overlay that stays inside a list with a fading lower edge (`mask-image`, see
 * ScrollArea, fade-below, WorkflowCard) is painted through that mask: the dark backdrop shows
 * only over the list and the dialog itself, centred on the screen, is cut away. The operator
 * then sees a dimmed panel and nothing to type into. Outside the list nothing clips it.
 * Svelte keeps the scoped classes and the event handlers on the moved node.
 */
export function portal(node: HTMLElement, target: HTMLElement = document.body) {
  target.appendChild(node);
  return {
    destroy() {
      node.remove();
    },
  };
}
