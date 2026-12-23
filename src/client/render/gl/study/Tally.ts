/**
 * What each country owns, in one line under its name: how many of each kind,
 * what matters most to who would attack it first, then how many others. It
 * stays within the country or the width of its name, and a small country's
 * gives way to a larger one's: it is shorter, or not there, never over another.
 */

import type { Box, Building } from "./PinLayout";

/** One kind in a country's line. */
export interface Count {
  /** Its column in the icon atlas; for all resource sites, that of the kind
   *  they have most of. */
  kind: number;
  count: number;
}

/** Everything a country owns, `order`: the columns, what matters most first;
 *  from `sites` on the columns are resource sites, told as one. */
export function countsOf(
  buildings: readonly Pick<Building, "owner" | "kind">[],
  order: readonly number[],
  sites: number,
): Map<number, Count[]> {
  const counts = new Map<number, Map<number, number>>();
  for (const { owner, kind } of buildings) {
    let mine = counts.get(owner);
    if (mine === undefined) counts.set(owner, (mine = new Map()));
    mine.set(kind, (mine.get(kind) ?? 0) + 1);
  }
  const out = new Map<number, Count[]>();
  for (const [owner, mine] of counts) {
    const line: Count[] = [];
    let mined: Count | null = null;
    let most = 0;
    for (const kind of order) {
      const count = mine.get(kind) ?? 0;
      if (count === 0) continue;
      if (kind < sites) line.push({ kind, count });
      else if (mined === null) {
        mined = { kind, count };
        most = count;
        line.push(mined);
      } else {
        mined.count += count;
        if (count > most) [mined.kind, most] = [kind, count];
      }
    }
    out.set(owner, line);
  }
  return out;
}

/** Where a country's line may go: under its name, no wider than what is the
 *  country's own, so that nobody wonders whose it is. Tiles. */
export interface Place {
  owner: number;
  x: number;
  /** The top of the line. */
  y: number;
  /** Larger ones are served first. */
  size: number;
  name: Box;
  /** Where it may be, from the left to the right: the first is tried first. */
  rooms: readonly Room[];
}

export interface Room {
  from: number;
  to: number;
}

/** What a line says: some kinds, how many other buildings, and its middle. */
export interface Line {
  told: readonly Count[];
  more: number;
  x: number;
}

const totalOf = (counts: readonly Count[]) =>
  counts.reduce((sum, { count }) => sum + count, 0);

/** A line that says less than that is no use, when there is more to say. */
const LEAST_KINDS = 2;

/** The line of each country that has room for one. `wide`: of some kinds with
 *  their numbers, and of how many more there are; `tall`: of a line; `gap`:
 *  between a line and another one or a name; tiles. */
export function fitLines(
  places: readonly Place[],
  counts: ReadonlyMap<number, readonly Count[]>,
  wide: (told: readonly Count[], more: number) => number,
  tall: number,
  gap: number,
): Map<number, Line> {
  const names = places.map(({ owner, name }) => ({ owner, box: name }));
  const lines: Box[] = [];
  const out = new Map<number, Line>();
  const meets = (a: Box, b: Box) =>
    Math.abs(a.x - b.x) < a.halfW + b.halfW + gap &&
    Math.abs(a.y - b.y) < a.halfH + b.halfH + gap;
  for (const p of [...places].sort((a, b) => b.size - a.size)) {
    const all = counts.get(p.owner) ?? [];
    const least = Math.min(LEAST_KINDS, all.length);
    const fits = (halfW: number): Box | undefined =>
      p.rooms
        .filter(({ from, to }) => halfW * 2 <= to - from)
        .map(({ from, to }) => ({
          x: Math.min(to - halfW, Math.max(from + halfW, p.x)),
          ...{ y: p.y + tall / 2, halfW, halfH: tall / 2 },
        }))
        .find(
          (box) =>
            !lines.some((b) => meets(b, box)) &&
            !names.some((o) => o.owner !== p.owner && meets(o.box, box)),
        );
    for (let n = all.length; n > 0 && n >= least; n--) {
      const told = all.slice(0, n);
      const more = totalOf(all.slice(n));
      const box = fits(wide(told, more) / 2);
      if (box === undefined) continue;
      lines.push(box);
      out.set(p.owner, { told, more, x: box.x });
      break;
    }
  }
  return out;
}

/** How far a country goes to both sides of a point that is its own, no farther
 *  than `far`, over what is narrow enough to be a river; tiles. */
export function reachOf(
  ownerAt: (x: number, y: number) => number,
  owner: number,
  x: number,
  y: number,
  far: number,
): Room | null {
  const [cx, cy] = [Math.floor(x), Math.floor(y)];
  if (ownerAt(cx, cy) !== owner) return null;
  const go = (way: 1 | -1) => {
    let last = 0;
    for (let d = 1; d <= far && d - last <= RIVER; d++) {
      if (ownerAt(cx + d * way, cy) === owner) last = d;
    }
    return last;
  };
  return { from: cx - go(-1), to: cx + 1 + go(1) };
}
const RIVER = 4;
