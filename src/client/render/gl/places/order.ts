/** What stands on the map: hidden by whatever stands further down. */
export interface Standing {
  readonly x: number;
  readonly y: number;
  /** Drawn as if it stood that much higher up. */
  readonly behind?: number;
}

const depth = ({ y, behind }: Standing) => y - (behind ?? 0);
const byDepth = (a: Standing, b: Standing) => depth(a) - depth(b) || a.x - b.x;

/**
 * All of these in the order they are drawn, from the top of the map down.
 * There are thousands several times a second: they are put row by row first,
 * so that only the few of a same row are left to compare.
 */
export function inDepth<T extends Standing>(
  lists: readonly (readonly T[])[],
): T[] {
  let top = Infinity;
  for (const list of lists) {
    for (const t of list) top = Math.min(top, Math.floor(depth(t)));
  }
  const rows: (T[] | undefined)[] = [];
  for (const list of lists) {
    for (const t of list) (rows[Math.floor(depth(t)) - top] ??= []).push(t);
  }
  const all: T[] = [];
  for (const row of rows) {
    if (row === undefined) continue;
    if (row.length > 1) row.sort(byDepth);
    for (const t of row) all.push(t);
  }
  return all;
}
