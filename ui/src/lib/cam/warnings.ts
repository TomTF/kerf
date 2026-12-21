/** Warnings joined with ` · `, a text that comes more than once only once, as `2 × text`. */
export function joinWarnings(list: readonly string[]): string {
  const count = new Map<string, number>();
  for (const w of list) count.set(w, (count.get(w) ?? 0) + 1);
  return [...count].map(([w, n]) => (n > 1 ? `${n} × ${w}` : w)).join(' · ');
}
