/** Paths as they come: of Windows (`C:\…`) or of a server (`/…`). */

const windows = (path: string) => /^([a-z]:|\\\\)/i.test(path);
const sep = (path: string) => (windows(path) ? '\\' : '/');
const bare = (path: string) => path.replace(/[\\/]+$/, '');

export const join = (dir: string, name: string) => bare(dir) + sep(dir) + name;

/** The folder a file is in. */
export function folderOf(path: string): string {
  const s = sep(path);
  const dir = path.slice(0, path.lastIndexOf(s));
  // The root of a drive or server keeps its sign.
  return dir === '' || /^[a-z]:$/i.test(dir) ? dir + s : dir;
}
export const nameIn = (path: string) => path.slice(path.lastIndexOf(sep(path)) + 1);

/** The names of the folders from `top` down to `path`; null if it is not below. */
export function below(top: string, path: string): string[] | null {
  const [a, b] = [bare(top), bare(path)];
  const same = (x: string) => (windows(top) ? x.toLowerCase() : x);
  if (same(a) === same(b)) return [];
  return same(b).startsWith(same(a) + sep(top)) ? b.slice(a.length + 1).split(sep(top)) : null;
}

export interface Crumb {
  name: string;
  path: string;
}

/** `top` and every folder down to `path`. */
export function trail(top: Crumb, path: string): Crumb[] {
  const all = [top];
  for (const name of below(top.path, path) ?? []) all.push({ name, path: join(all[all.length - 1]!.path, name) });
  return all;
}

/** Long ones without their middle: the first and the place, a gap that leads one folder up from what is left, the last two. */
export function shortened<T extends { name: string }>(all: T[]): (T & { gap?: true })[] {
  if (all.length <= 5) return all;
  const n = all.length;
  return [all[0]!, all[1]!, { ...all[n - 3]!, gap: true }, all[n - 2]!, all[n - 1]!];
}
