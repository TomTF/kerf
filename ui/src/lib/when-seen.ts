/** Calls `then` once the element is on screen or about to be. */
export function whenSeen(node: Element, then: () => void) {
  if (typeof IntersectionObserver === 'undefined') {
    then();
    return {};
  }
  let run = then;
  let seen = false;
  const eye = new IntersectionObserver(
    (all) => {
      if (!all.some((e) => e.isIntersecting)) return;
      seen = true;
      eye.disconnect();
      run();
    },
    { rootMargin: '120px' },
  );
  eye.observe(node);
  return {
    update(next: () => void) {
      run = next;
      if (seen) run();
    },
    destroy: () => eye.disconnect(),
  };
}

/** Scrolls the element into view as soon as `wanted`. */
export function inView(node: Element, wanted: boolean) {
  let now = wanted;
  const go = () => {
    if (now) node.scrollIntoView?.({ block: 'nearest' });
  };
  // Once all of its neighbours are there; by then another one may be wanted.
  const first = requestAnimationFrame(go);
  return {
    update(next: boolean) {
      now = next;
      go();
    },
    destroy: () => cancelAnimationFrame(first),
  };
}
