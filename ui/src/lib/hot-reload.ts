/**
 * Development only: a store that connects to the machine or the THC, or runs effects of its own,
 * must not be swapped in place by Vite's hot update. The new copy would run next to the old one,
 * and the two fight over the connection (the old THC store, hearing nothing, closes the new one's
 * link every few seconds). Such a module reloads the whole page instead; the layout is stored.
 */
export function reloadPageOnHotUpdate(hot: ImportMeta['hot']) {
  hot?.dispose(() => location.reload());
}
