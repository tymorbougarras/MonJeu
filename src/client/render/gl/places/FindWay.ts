/**
 * FindWay — the way a road takes from one town to another: round the hills,
 * round what is built, over a river where it is narrow, and along the roads
 * that are there already.
 */

import { smooth } from "./Dice";
import { PX } from "./PlaceAtlas";
import { type Claims, Held, type Land } from "./Plan";

/** How far off the straight line it looks, tiles. */
const ASIDE = 16;
/** The farthest from the shore a bridge may stand (heightAt). */
const SHALLOW = 2;
const SHUT = 1e6;
/** What each step costs over `Held` ground, beside plain land at 1. */
const OVER: Readonly<Record<Held, number>> = {
  [Held.Core]: SHUT,
  [Held.Part]: 9,
  [Held.Street]: 0.7,
  [Held.House]: 9,
  [Held.Tree]: 1.5,
  [Held.Wild]: 4,
};
/** ...and each step over tracks: it goes straight over them, never along. */
const TRACKS = 2.6;
const DIAGONAL = Math.SQRT2;

export interface End {
  /** Tiles. */
  x: number;
  y: number;
  /** The building itself: its own ground is no obstacle. */
  id: number;
}

/**
 * The tiles from `a` to `b`, or null when there is no way over `owner`'s land.
 * `paved` holds the tiles that have a road.
 */
export function findWay(
  land: Land,
  claims: Claims,
  mapW: number,
  mapH: number,
  owner: number,
  a: End,
  b: End,
  paved: ReadonlyMap<number, unknown>,
): [x: number, y: number][] | null {
  const x0 = Math.max(0, Math.min(a.x, b.x) - ASIDE);
  const y0 = Math.max(0, Math.min(a.y, b.y) - ASIDE);
  const w = Math.min(mapW - 1, Math.max(a.x, b.x) + ASIDE) - x0 + 1;
  const h = Math.min(mapH - 1, Math.max(a.y, b.y) + ASIDE) - y0 + 1;
  const cost = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tx = x0 + x;
      const ty = y0 + y;
      const high = land.heightAt(tx, ty);
      let c: number;
      if (!land.isLand(tx, ty)) c = high <= SHALLOW ? 6 : SHUT;
      else if (land.ownerAt(tx, ty) !== owner) c = SHUT;
      else {
        c = 0.8 + 0.7 * smooth(tx / 9, ty / 9, 91);
        if (high >= 20) c += 3;
        else if (high >= 10) c += 0.6;
        if (land.taken(tx, ty)) c += TRACKS;
      }
      cost[y * w + x] = c;
    }
  }
  const box = { x: x0 * PX, y: y0 * PX, w: w * PX, h: h * PX };
  for (const c of new Set(claims.hits(box))) {
    let k = OVER[c.held];
    if (c.soft) k = 1.1;
    if (c.held === Held.Core && ours(c.bundle.site, a, b)) k = 1;
    const cx1 = Math.min(w - 1, Math.floor((c.x + c.w - 0.01) / PX) - x0);
    const cy1 = Math.min(h - 1, Math.floor((c.y + c.h - 0.01) / PX) - y0);
    for (let y = Math.max(0, Math.floor(c.y / PX) - y0); y <= cy1; y++) {
      for (let x = Math.max(0, Math.floor(c.x / PX) - x0); x <= cx1; x++) {
        cost[y * w + x] *= k;
      }
    }
  }
  for (const [at] of paved) {
    const x = (at % mapW) - x0;
    const y = Math.floor(at / mapW) - y0;
    if (x >= 0 && y >= 0 && x < w && y < h) cost[y * w + x] = 0.35;
  }
  const from = (a.y - y0) * w + a.x - x0;
  const to = (b.y - y0) * w + b.x - x0;
  const cells = walk(cost, w, h, from, to);
  return cells?.map((at) => [x0 + (at % w), y0 + Math.floor(at / w)]) ?? null;
}

const ours = (site: number, a: End, b: End) => site === a.id || site === b.id;

/** A*, eight ways. */
function walk(
  cost: Float32Array,
  w: number,
  h: number,
  from: number,
  to: number,
): number[] | null {
  const spent = new Float32Array(w * h).fill(Infinity);
  const came = new Int32Array(w * h).fill(-1);
  const heap = new Heap();
  const tx = to % w;
  const ty = Math.floor(to / w);
  const left = (at: number) => {
    const dx = Math.abs((at % w) - tx);
    const dy = Math.abs(Math.floor(at / w) - ty);
    return 0.8 * (Math.max(dx, dy) + (DIAGONAL - 1) * Math.min(dx, dy));
  };
  spent[from] = 0;
  heap.push(from, left(from));
  for (let at = heap.pop(); at >= 0; at = heap.pop()) {
    if (at === to) break;
    const x = at % w;
    const y = Math.floor(at / w);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const next = ny * w + nx;
        if (cost[next] >= SHUT) continue;
        const step = dx !== 0 && dy !== 0 ? DIAGONAL : 1;
        const all = spent[at] + cost[next] * step;
        if (all >= spent[next]) continue;
        spent[next] = all;
        came[next] = at;
        heap.push(next, all + left(next));
      }
    }
  }
  if (spent[to] === Infinity) return null;
  const out: number[] = [];
  for (let at = to; at >= 0; at = came[at]) out.push(at);
  return out.reverse();
}

/** The cheapest first; the same cell may be in it twice. */
class Heap {
  private readonly cells: number[] = [];
  private readonly keys: number[] = [];

  push(cell: number, key: number): void {
    const { cells, keys } = this;
    let i = cells.length;
    for (; i > 0;) {
      const up = (i - 1) >> 1;
      if (keys[up] <= key) break;
      cells[i] = cells[up];
      keys[i] = keys[up];
      i = up;
    }
    cells[i] = cell;
    keys[i] = key;
  }

  /** -1 when it is empty. */
  pop(): number {
    const { cells, keys } = this;
    if (cells.length === 0) return -1;
    const first = cells[0];
    const cell = cells.pop()!;
    const key = keys.pop()!;
    const n = cells.length;
    if (n === 0) return first;
    let i = 0;
    for (;;) {
      let next = 2 * i + 1;
      if (next >= n) break;
      if (next + 1 < n && keys[next + 1] < keys[next]) next++;
      if (keys[next] >= key) break;
      cells[i] = cells[next];
      keys[i] = keys[next];
      i = next;
    }
    cells[i] = cell;
    keys[i] = key;
    return first;
  }
}
