/** Where the keyboard goes on when what it was on has gone, such as a tile that was tapped. */
import { tick } from 'svelte';

const lost = () => !document.activeElement || document.activeElement === document.body;

/** Focus comes here once the element shows, unless it is somewhere already. */
export function lands(node: HTMLElement) {
  if (node.tabIndex < 0) {
    node.tabIndex = -1;
    node.style.outline = 'none';
  }
  void tick().then(() => {
    if (node.isConnected && lost()) node.focus({ preventScroll: true });
  });
}
/** The field to type in next. */
export function typesHere(node: HTMLElement, wanted = true) {
  if (wanted) void tick().then(() => node.isConnected && node.focus());
}
