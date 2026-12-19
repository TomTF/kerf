/**
 * `use:fadeBelow` on a list that scrolls on its own: while more lies below its edge it carries the
 * class `below`, and the list's own style fades its lower edge out (as ScrollArea and the step
 * list do), so a cut row reads as "scrolls". Measured again when the list or a row changes size
 * and when it scrolls.
 */
export function fadeBelow(node: HTMLElement) {
  const measure = () => node.classList.toggle('below', node.scrollTop + node.clientHeight < node.scrollHeight - 1);
  const ro = new ResizeObserver(measure);
  const watch = (changes: MutationRecord[] = []) => {
    for (const ch of changes) ch.removedNodes.forEach((n) => n instanceof Element && ro.unobserve(n));
    for (const c of node.children) ro.observe(c);
    measure();
  };
  ro.observe(node);
  const mo = new MutationObserver(watch);
  mo.observe(node, { childList: true });
  node.addEventListener('scroll', measure, { passive: true });
  watch();
  return {
    destroy() {
      ro.disconnect();
      mo.disconnect();
      node.removeEventListener('scroll', measure);
    },
  };
}
