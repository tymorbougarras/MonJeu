import { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import { COASTAL_STRIP_WIDTH } from "@sovnation/engine-lib/game/CoastalBattery";
import {
  inTollZone,
  squareAt,
  type TollWaters,
  tollWaters,
  type TollZone,
  zonesIn,
  zonesNear,
} from "../game/CoastalToll";
import type { Game, Player } from "../game/Game";
import { MinHeap } from "./algorithms/PriorityQueue";

/**
 * SovNation: ships steer around foreign coastal batteries' zones, the thin
 * strip of water along the coast each defends (game/CoastalToll.ts), when the
 * way round is short: a little further out to sea, most of the time. Where
 * the only way is through (a strait, a canal) or the way round is long (round
 * Africa instead of Suez), they go through: a merchant pays the toll, a
 * warship takes a shell or two. To and from a port or a beach that lies
 * behind such a strip, they cross it at its narrowest.
 *
 * The water route is found as usual, then each stretch of it under foreign
 * guns is searched again, a tile there costing as much as GUNS_COST at sea.
 * A pure function of the route, the zones and the terrain, so every client
 * agrees.
 */

/** Tiles a detour may add to a voyage, at most (about 800 km on Terre). */
export const TOLL_DETOUR_MAX_EXTRA = 80;
/** ...and at most this share of the voyage. */
export const TOLL_DETOUR_MAX_SHARE = 0.3;
/** A short voyage may still sidestep a zone by this many tiles. */
export const TOLL_DETOUR_MIN_EXTRA = 12;
/** How far beside the route a detour may sail. */
const MARGIN = 30;
/** Route tiles before and after a zone where the detour leaves and rejoins it. */
const ANCHOR = 10;
/** A stretch longer than this is searched in several times. */
const MAX_STRETCH = 300;
/** Largest search box (tiles). */
const MAX_NODES = 250_000;
/** Stretches handled per route, at most. */
const MAX_PASSES = 12;
/** Straight across a strip, more or less: nothing to gain. */
const STRAIGHT_ACROSS = COASTAL_STRIP_WIDTH + 3;

const STRAIGHT = 10;
const DIAGONAL = 14;
/** Hugging the shore costs a little more, as in the main water search. */
const SHORE_PENALTY = 6;
/** A tile under foreign guns: worth sailing ten more to avoid. */
const GUNS_COST = 100;
/** Greedy search: a near-best detour, found much faster. */
const HEURISTIC_WEIGHT = 2;

/** One skirted stretch: route tiles a..b replaced by `seg`. */
interface Splice {
  a: number;
  b: number;
  seg: Uint32Array;
}

/** How a route was mended, and the zones and the water it was mended for. */
interface Answer {
  zones: readonly TollZone[];
  /** waterVersionIn() the box the search kept to. */
  water: number;
  /** Null when it is best left as it is. */
  splices: Splice[] | null;
}

/**
 * Per-game state: the search scratch and a memo of answers. Trade ships ask
 * the same routes again and again; an answer depends only on the route, the
 * owner (whose zones are skipped), the zones and the water along it, so the
 * memo is keyed by a hash of the route and the owner, and an answer holds for
 * as long as those are the same: elsewhere, the sea may freeze and break all
 * winter. It only saves work: a restored game, with an empty memo, computes
 * the same answers.
 */
interface DetourState {
  search: BoxSearch;
  memo: Map<string, Answer>;
}

const MEMO_MAX = 20_000;
const states = new WeakMap<Game, DetourState>();

function stateFor(game: Game): DetourState {
  let st = states.get(game);
  if (st === undefined) {
    st = { search: new BoxSearch(game), memo: new Map() };
    states.set(game, st);
  }
  if (st.memo.size > MEMO_MAX) st.memo.clear();
  return st;
}

function sameZones(a: readonly TollZone[], b: readonly TollZone[]): boolean {
  return a.length === b.length && a.every((zone, i) => zone === b[i]);
}

function routeKey(path: TileRef[], owner: Player): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < path.length; i++) {
    h1 = Math.imul(h1 ^ path[i], 0x01000193);
    h2 = Math.imul(h2 + path[i], 0x5bd1e995) ^ (h2 >>> 15);
  }
  return `${owner.smallID()}:${path.length}:${h1 >>> 0}:${h2 >>> 0}`;
}

function applySplices(path: TileRef[], splices: Splice[]): TileRef[] {
  let out = path;
  for (const { a, b, seg } of splices) out = splice(out, a, b, seg);
  return out;
}

/** `route` with tiles a..b replaced by `seg`. */
function splice(
  route: TileRef[],
  a: number,
  b: number,
  seg: ArrayLike<TileRef>,
): TileRef[] {
  const out: TileRef[] = new Array(route.length - (b - a + 1) + seg.length);
  let n = 0;
  for (let k = 0; k < a; k++) out[n++] = route[k];
  for (let k = 0; k < seg.length; k++) out[n++] = seg[k];
  for (let k = b + 1; k < route.length; k++) out[n++] = route[k];
  return out;
}

/**
 * `path` with every stretch under foreign guns skirted, where that costs
 * little, and the shortest way through where it can't be. Zones of `owner`
 * are ignored.
 */
export function avoidTollZones(
  game: Game,
  path: TileRef[],
  owner: Player,
): TileRef[] {
  if (path.length < 3) return path;
  const waters = tollWaters(game);
  const all = waters.zones;
  if (all.length === 0) return path;
  const width = game.width();
  // Most routes pass nowhere near a zone: test the route's bounds first.
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let k = 0; k < path.length; k++) {
    const x = path[k] % width;
    const y = (path[k] / width) | 0;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  // Those a detour may meet as well: the answer depends on them all.
  minX = Math.max(0, minX - MARGIN);
  minY = Math.max(0, minY - MARGIN);
  maxX = Math.min(width - 1, maxX + MARGIN);
  maxY = Math.min(game.height() - 1, maxY + MARGIN);
  const zones = all.filter(
    (z) => z.owner !== owner && reaches(z, minX, minY, maxX, maxY),
  );
  if (zones.length === 0) return path;
  // The memo also knows the routes that cross no zone, which most do.
  const st = stateFor(game);
  const key = routeKey(path, owner);
  const water = game.seaMap().waterVersionIn(minX, minY, maxX, maxY);
  const known = st.memo.get(key);
  if (
    known !== undefined &&
    known.water === water &&
    sameZones(known.zones, zones)
  ) {
    return known.splices === null ? path : applySplices(path, known.splices);
  }
  const box = { minX, minY, maxX, maxY };
  const splices = skirt(st.search, path, { owner, waters, width, box });
  st.memo.set(key, {
    zones,
    water,
    splices: splices.length === 0 ? null : splices,
  });
  return splices.length === 0 ? path : applySplices(path, splices);
}

/** Whether the box around a zone's strip meets a rectangle. */
function reaches(
  { strip: { survey } }: TollZone,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): boolean {
  return (
    survey.minX <= maxX &&
    survey.minX + survey.w > minX &&
    survey.minY <= maxY &&
    survey.minY + survey.h > minY
  );
}

/** Whose guns to keep clear of: every zone's but `owner`'s. */
interface Guns {
  owner: Player;
  waters: TollWaters;
  width: number;
  /** The search looks at nothing beyond. */
  box: { minX: number; minY: number; maxX: number; maxY: number };
}

function underGuns({ owner, waters }: Guns, x: number, y: number): boolean {
  return reachedBy(zonesNear(waters, x, y), owner, x, y);
}

/** Whether one of `zones`, but for `owner`'s, holds (x, y). */
function reachedBy(
  zones: readonly TollZone[],
  owner: Player,
  x: number,
  y: number,
): boolean {
  for (const zone of zones) {
    if (zone.owner !== owner && inTollZone(zone, x, y)) return true;
  }
  return false;
}

/** For each route tile, whether it lies under foreign guns. */
function markGuns(route: ArrayLike<TileRef>, guns: Guns): boolean[] {
  const { width, owner, waters } = guns;
  const marks: boolean[] = new Array(route.length);
  // A route stays in the same square for many tiles.
  let square = -1;
  let zones: readonly TollZone[] = [];
  for (let k = 0; k < route.length; k++) {
    const x = route[k] % width;
    const y = (route[k] / width) | 0;
    const there = squareAt(waters, x, y);
    if (there !== square) {
      square = there;
      zones = zonesIn(waters, there);
    }
    marks[k] = zones.length > 0 && reachedBy(zones, owner, x, y);
  }
  return marks;
}

function count(marks: readonly boolean[], a: number, b: number): number {
  let n = 0;
  for (let k = a; k <= b; k++) if (marks[k]) n++;
  return n;
}

function skirt(search: BoxSearch, path: TileRef[], guns: Guns): Splice[] {
  let marks = markGuns(path, guns);
  if (!marks.includes(true)) return [];
  const splices: Splice[] = [];
  let budget = Math.min(
    TOLL_DETOUR_MAX_EXTRA,
    Math.max(
      TOLL_DETOUR_MIN_EXTRA,
      Math.floor(TOLL_DETOUR_MAX_SHARE * (path.length - 1)),
    ),
  );
  let out = path;
  // A port or a beach is ashore: the voyage is from the water beside it.
  let first = 0;
  while (first < out.length && !search.isSea(out[first])) first++;
  let end = out.length - 1;
  while (end > first && !search.isSea(out[end])) end--;
  let from = first;
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    let i = from;
    while (i <= end && !marks[i]) i++;
    if (i > end) break;
    // To the last tile under guns before a good stretch of free water.
    let j = i;
    const farthest = Math.min(end, i + MAX_STRETCH);
    for (let k = i + 1; k <= farthest && k - j <= 2 * ANCHOR; k++) {
      if (marks[k]) j = k;
    }
    if ((i === first || j === end) && j - i < STRAIGHT_ACROSS) {
      from = j + 1;
      continue;
    }
    const a = Math.max(from, i - ANCHOR);
    const b = Math.min(end, j + ANCHOR);
    const seg = search.find(out, a, b, guns, b - a + budget);
    const extra = seg === null ? 0 : seg.length - 1 - (b - a);
    if (seg === null || extra > budget) {
      from = j + 1;
      continue;
    }
    const now = markGuns(seg, guns);
    const saved = count(marks, a, b) - count(now, 0, seg.length - 1);
    if (saved <= 0 || saved * GUNS_COST < extra * STRAIGHT) {
      from = j + 1;
      continue;
    }
    const tiles = Uint32Array.from(seg);
    splices.push({ a, b, seg: tiles });
    out = splice(out, a, b, tiles);
    marks = [...marks.slice(0, a), ...now, ...marks.slice(b + 1)];
    end += extra;
    budget -= Math.max(0, extra);
    from = a + seg.length;
    // Cut in the middle of a long coast: on from the open sea before it.
    if (from <= end && now[seg.length - 1]) {
      const sea = now.lastIndexOf(false);
      if (sea > 0) from = a + sea;
    }
  }
  return splices;
}

/** The least a way costs to a goal that many tiles across and down. */
function toGoal(x: number, y: number): number {
  return (
    HEURISTIC_WEIGHT *
    (STRAIGHT * Math.max(x, y) + (DIAGONAL - STRAIGHT) * Math.min(x, y))
  );
}

/** What a tile of the box is to the search: see BoxSearch.look(). */
const WATER = 1;
const SHALLOW = 2;
const GUNS = 4;

/**
 * A* over the water in a box around a stretch of a route, 8 ways, a tile
 * under foreign guns costing GUNS_COST more, and never longer than a given
 * number of steps.
 */
class BoxSearch {
  private readonly map: GameMap;
  private stamp = 0;
  private closed = new Uint32Array(0);
  private seen = new Uint32Array(0);
  private g = new Int32Array(0);
  private steps = new Int32Array(0);
  private cameFrom = new Int32Array(0);
  /** What a tile is, and the search that looked: each is asked 8 times. */
  private kind = new Uint8Array(0);
  private looked = new Uint32Array(0);
  private heap = new MinHeap(1024);
  private heapCapacity = 1024;

  constructor(game: Game) {
    this.map = game.seaMap();
  }

  isSea(tile: TileRef): boolean {
    return this.map.isWater(tile);
  }

  private ensure(nodes: number): void {
    if (this.closed.length >= nodes) return;
    this.closed = new Uint32Array(nodes);
    this.seen = new Uint32Array(nodes);
    this.g = new Int32Array(nodes);
    this.steps = new Int32Array(nodes);
    this.cameFrom = new Int32Array(nodes);
    this.kind = new Uint8Array(nodes);
    this.looked = new Uint32Array(nodes);
    this.stamp = 0;
    this.heapCapacity = nodes * 2;
    this.heap = new MinHeap(this.heapCapacity);
  }

  private nextStamp(): number {
    this.stamp++;
    if (this.stamp === 0xffffffff) {
      this.closed.fill(0);
      this.seen.fill(0);
      this.looked.fill(0);
      this.stamp = 1;
    }
    return this.stamp;
  }

  /** The kind of the tile at (x, y), number `n` of the box: 0 on land. */
  private look(n: number, x: number, y: number, guns: Guns): number {
    if (this.looked[n] === this.stamp) return this.kind[n];
    const { map } = this;
    const tile = map.ref(x, y);
    let kind = 0;
    if (map.isWater(tile)) {
      kind = WATER;
      if (map.magnitude(tile) < 2) kind |= SHALLOW;
      if (underGuns(guns, x, y)) kind |= GUNS;
    }
    this.looked[n] = this.stamp;
    this.kind[n] = kind;
    return kind;
  }

  /** Another way from route[a] to route[b], in single steps; null if none. */
  find(
    route: ArrayLike<TileRef>,
    a: number,
    b: number,
    guns: Guns,
    maxSteps: number,
  ): TileRef[] | null {
    const map = this.map;
    const sx = map.x(route[a]);
    const sy = map.y(route[a]);
    const gx = map.x(route[b]);
    const gy = map.y(route[b]);
    if (!map.isWater(route[a]) || !map.isWater(route[b])) return null;
    let minX = sx;
    let maxX = sx;
    let minY = sy;
    let maxY = sy;
    for (let k = a; k <= b; k++) {
      const x = map.x(route[k]);
      const y = map.y(route[k]);
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    minX = Math.max(guns.box.minX, minX - MARGIN);
    minY = Math.max(guns.box.minY, minY - MARGIN);
    maxX = Math.min(guns.box.maxX, maxX + MARGIN);
    maxY = Math.min(guns.box.maxY, maxY + MARGIN);
    const w = maxX - minX + 1;
    const h = maxY - minY + 1;
    if (w * h > MAX_NODES) return null;

    this.ensure(w * h);
    const stamp = this.nextStamp();
    const { closed, seen, g, steps, cameFrom } = this;
    const heap = this.heap;
    heap.clear();
    const s = (sy - minY) * w + (sx - minX);
    const goal = (gy - minY) * w + (gx - minX);
    g[s] = 0;
    steps[s] = 0;
    seen[s] = stamp;
    cameFrom[s] = -1;
    heap.push(s, toGoal(Math.abs(gx - sx), Math.abs(gy - sy)));

    let pushes = 1;
    while (!heap.isEmpty()) {
      const cur = heap.pop();
      if (closed[cur] === stamp) continue;
      closed[cur] = stamp;
      if (cur === goal) return this.build(cur, w, minX, minY, guns);
      const cx = (cur % w) + minX;
      const cy = ((cur / w) | 0) + minY;
      const gHere = g[cur];
      const stepsHere = steps[cur];
      const fromX = cx === minX ? 0 : -1;
      const toX = cx === maxX ? 0 : 1;
      const toY = cy === maxY ? 0 : 1;
      for (let dy = cy === minY ? 0 : -1; dy <= toY; dy++) {
        const ny = cy + dy;
        const offY = Math.abs(gy - ny);
        const row = cur + dy * w;
        for (let dx = fromX; dx <= toX; dx++) {
          const n = row + dx;
          // The tile itself is closed already.
          if (closed[n] === stamp) continue;
          const slant = dx !== 0 && dy !== 0;
          let ng = gHere + (slant ? DIAGONAL : STRAIGHT);
          const known = seen[n] === stamp;
          if (known && ng >= g[n]) continue;
          const nx = cx + dx;
          const offX = Math.abs(gx - nx);
          const nextSteps = stepsHere + (slant ? 2 : 1);
          // Too far to make it back to the route within the allowance.
          if (nextSteps + offX + offY > maxSteps) continue;
          const kind = this.look(n, nx, ny, guns);
          if (kind === 0) continue;
          if (kind !== WATER) {
            if ((kind & SHALLOW) !== 0) ng += SHORE_PENALTY;
            if ((kind & GUNS) !== 0) ng += GUNS_COST;
            if (known && ng >= g[n]) continue;
          }
          // No slipping between two land corners.
          if (
            slant &&
            (this.look(cur + dx, nx, cy, guns) === 0 ||
              this.look(row, cx, ny, guns) === 0)
          ) {
            continue;
          }
          seen[n] = stamp;
          g[n] = ng;
          steps[n] = nextSteps;
          cameFrom[n] = cur;
          if (++pushes > this.heapCapacity) return null;
          heap.push(n, ng + toGoal(offX, offY));
        }
      }
    }
    return null;
  }

  /** The way found, tile by tile: ships sail no faster on a slant. */
  private build(
    end: number,
    w: number,
    minX: number,
    minY: number,
    guns: Guns,
  ): TileRef[] {
    const { map } = this;
    const out: TileRef[] = [];
    let px = -1;
    let py = -1;
    for (let cur = end; cur !== -1; cur = this.cameFrom[cur]) {
      const x = (cur % w) + minX;
      const y = ((cur / w) | 0) + minY;
      if (px !== -1 && x !== px && y !== py) {
        out.push(underGuns(guns, px, y) ? map.ref(x, py) : map.ref(px, y));
      }
      out.push(map.ref(x, y));
      px = x;
      py = y;
    }
    out.reverse();
    return out;
  }
}
