import { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  inTollZone,
  type TollWaters,
  tollWaters,
  type TollZone,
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
 * warship takes a shell or two.
 *
 * The water route is found as usual, then each foreign zone it crosses is
 * skirted by a local search around that zone, kept only when it costs
 * little. A pure function of the route, the zones and the terrain, so every
 * client agrees.
 */

/** Tiles a detour may add to a voyage, at most (about 800 km on Terre). */
export const TOLL_DETOUR_MAX_EXTRA = 80;
/** ...and at most this share of the voyage. */
export const TOLL_DETOUR_MAX_SHARE = 0.3;
/** A short voyage may still sidestep a zone by this many tiles. */
export const TOLL_DETOUR_MIN_EXTRA = 12;
/** How far beyond a zone's edge a detour may sail. */
const MARGIN = 30;
/** Route tiles before and after a zone where the detour leaves and rejoins it. */
const ANCHOR = 10;
/** Largest search box (tiles); bigger zones are not skirted. */
const MAX_NODES = 250_000;
/** Zones handled per route, at most. */
const MAX_PASSES = 12;

const STRAIGHT = 10;
const DIAGONAL = 14;
/** Hugging the shore costs a little more, as in the main water search. */
const SHORE_PENALTY = 6;
/** Greedy search: a near-best detour, found much faster. */
const HEURISTIC_WEIGHT = 2;

/** One skirted stretch: route tiles a..b replaced by `seg`. */
interface Splice {
  a: number;
  b: number;
  seg: Uint32Array;
}

/** How a route was mended, and the zones it was mended for. */
interface Answer {
  zones: readonly TollZone[];
  /** Null when it is best left as it is. */
  splices: Splice[] | null;
}

/**
 * Per-game state: the search scratch and a memo of answers. Trade ships ask
 * the same routes again and again; an answer depends only on the route, the
 * owner (whose zones are skipped), the zones along it and the terrain, so the
 * memo is keyed by a hash of the route and the owner, and an answer holds for
 * as long as those zones are the same. It only saves work: a restored game,
 * with an empty memo, computes the same answers.
 */
interface DetourState {
  search: BoxSearch;
  memo: Map<string, Answer>;
  waterVersion: number;
}

const MEMO_MAX = 20_000;
const states = new WeakMap<Game, DetourState>();

function stateFor(game: Game): DetourState {
  const waterVersion = game.map().waterVersion();
  let st = states.get(game);
  if (st === undefined) {
    st = { search: new BoxSearch(game), memo: new Map(), waterVersion };
    states.set(game, st);
  }
  if (waterVersion !== st.waterVersion || st.memo.size > MEMO_MAX) {
    st.waterVersion = waterVersion;
    st.memo.clear();
  }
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
 * `path` with every foreign battery zone it crosses skirted, where that
 * costs little. Zones of `owner` are ignored, and so is a zone the voyage
 * starts or ends in (a ship can't avoid the port it sails to).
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
  const zones = all.filter(
    (z) => z.owner !== owner && reaches(z, minX, minY, maxX, maxY),
  );
  if (zones.length === 0) return path;
  // The memo also knows the routes that cross no zone, which most do.
  const st = stateFor(game);
  const key = routeKey(path, owner);
  const known = st.memo.get(key);
  if (known !== undefined && sameZones(known.zones, zones)) {
    return known.splices === null ? path : applySplices(path, known.splices);
  }
  const marks = markZones(path, owner, waters, width);
  const splices =
    marks === null
      ? []
      : skirt(game, st.search, path, marks, owner, zones, waters);
  st.memo.set(key, { zones, splices: splices.length === 0 ? null : splices });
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

/**
 * For each route tile, the first foreign zone holding it (null: none); null
 * when the route crosses none.
 */
function markZones(
  route: TileRef[],
  owner: Player,
  waters: TollWaters,
  width: number,
): (TollZone | null)[] | null {
  const marks: (TollZone | null)[] = new Array(route.length).fill(null);
  let any = false;
  for (let k = 0; k < route.length; k++) {
    const x = route[k] % width;
    const y = (route[k] / width) | 0;
    for (const zone of zonesNear(waters, x, y)) {
      if (zone.owner !== owner && inTollZone(zone, x, y)) {
        marks[k] = zone;
        any = true;
        break;
      }
    }
  }
  return any ? marks : null;
}

function skirt(
  game: Game,
  search: BoxSearch,
  path: TileRef[],
  firstMarks: (TollZone | null)[],
  owner: Player,
  zones: readonly TollZone[],
  waters: TollWaters,
): Splice[] {
  const width = game.width();
  const splices: Splice[] = [];
  const steps0 = path.length - 1;
  let budget = Math.min(
    TOLL_DETOUR_MAX_EXTRA,
    Math.max(TOLL_DETOUR_MIN_EXTRA, Math.floor(TOLL_DETOUR_MAX_SHARE * steps0)),
  );
  let out = path;
  let marks = firstMarks;
  let from = 0;
  // Where the port it leaves, and the zone over it, are behind it.
  let left = 0;
  for (let pass = 0; pass < MAX_PASSES && from < out.length; pass++) {
    // The first route tile, from `from` on, inside a foreign zone.
    let i = from;
    while (i < out.length && marks[i] === null) i++;
    if (i >= out.length) break;
    const zone = marks[i]!;
    const inZone = (t: TileRef) => inTollZone(zone, t % width, (t / width) | 0);
    // A port in the zone can't be avoided, only what comes after it...
    if (i === 0) {
      while (i < out.length && inZone(out[i])) i++;
      from = left = i;
      continue;
    }
    // ...or before it, when that is where the voyage ends.
    let end = out.length;
    while (end > i && inZone(out[end - 1])) end--;
    if (end === i) break;
    // The last route tile inside the zone, short of that port.
    let j = end - 1;
    while (j > i && !inZone(out[j])) j--;
    const a = Math.max(left, i - ANCHOR);
    const b = Math.min(end - 1, j + ANCHOR);
    const start = out[a];
    const goal = out[b];
    let spliced = false;
    if (!inZone(start) && !inZone(goal)) {
      // Keep clear of every foreign zone the detour's ends are not in.
      const sx = start % width;
      const sy = (start / width) | 0;
      const gx = goal % width;
      const gy = (goal / width) | 0;
      const blockers = zones.filter(
        (o) => !inTollZone(o, sx, sy) && !inTollZone(o, gx, gy),
      );
      const seg = search.find(start, goal, zone, blockers, b - a + budget);
      if (seg !== null) {
        const extra = seg.length - 1 - (b - a);
        if (extra <= budget) {
          const tiles = Uint32Array.from(seg);
          splices.push({ a, b, seg: tiles });
          out = splice(out, a, b, tiles);
          marks =
            markZones(out, owner, waters, width) ??
            new Array(out.length).fill(null);
          budget -= Math.max(0, extra);
          from = a + seg.length;
          spliced = true;
        }
      }
    }
    if (!spliced) from = j + 1;
  }
  return splices;
}

/** The search box around a zone: the zone and MARGIN tiles beyond it. */
interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  w: number;
  h: number;
}

function boxAround(map: GameMap, { strip }: TollZone): Box | null {
  const { survey } = strip;
  const minX = Math.max(0, survey.minX - MARGIN);
  const maxX = Math.min(map.width() - 1, survey.minX + survey.w - 1 + MARGIN);
  const minY = Math.max(0, survey.minY - MARGIN);
  const maxY = Math.min(map.height() - 1, survey.minY + survey.h - 1 + MARGIN);
  const w = maxX - minX + 1;
  const h = maxY - minY + 1;
  return w * h > MAX_NODES ? null : { minX, minY, maxX, maxY, w, h };
}

/**
 * A* over the water in a box around one zone, 8 ways, never into the zone
 * or a blocker, and never longer than a given number of steps. Before
 * searching it checks that the two ends lie in one patch of the sea round
 * the zone: in a strait or a canal they don't, and the answer is instant.
 */
class BoxSearch {
  private readonly map: GameMap;
  private stamp = 0;
  private closed = new Uint32Array(0);
  private seen = new Uint32Array(0);
  private g = new Int32Array(0);
  private steps = new Int32Array(0);
  private cameFrom = new Int32Array(0);
  private heap = new MinHeap(1024);
  private heapCapacity = 1024;
  /** Per zone: the patches of sea round it (labels by box cell, 0 = none). */
  private patches = new WeakMap<
    TollZone,
    { labels: Int32Array | Uint16Array; version: number }
  >();

  constructor(game: Game) {
    this.map = game.seaMap();
  }

  private ensure(nodes: number): void {
    if (this.closed.length >= nodes) return;
    this.closed = new Uint32Array(nodes);
    this.seen = new Uint32Array(nodes);
    this.g = new Int32Array(nodes);
    this.steps = new Int32Array(nodes);
    this.cameFrom = new Int32Array(nodes);
    this.stamp = 0;
    this.heapCapacity = nodes * 2;
    this.heap = new MinHeap(this.heapCapacity);
  }

  private nextStamp(): number {
    this.stamp++;
    if (this.stamp === 0xffffffff) {
      this.closed.fill(0);
      this.seen.fill(0);
      this.stamp = 1;
    }
    return this.stamp;
  }

  /** Whether a ship may step from (cx, cy) to the water at (nx, ny). */
  private canStep(cx: number, cy: number, nx: number, ny: number): boolean {
    const map = this.map;
    if (nx === cx || ny === cy) return true;
    // No slipping between two land corners.
    return map.isWater(map.ref(nx, cy)) && map.isWater(map.ref(cx, ny));
  }

  private patchesOf(zone: TollZone, box: Box): Int32Array | Uint16Array {
    const map = this.map;
    const { minX, minY, maxX, maxY, w, h } = box;
    // Elsewhere, the sea may freeze and break all winter.
    const version = map.waterVersionIn(minX, minY, maxX, maxY);
    const known = this.patches.get(zone);
    if (known !== undefined && known.version === version) return known.labels;
    const labels = new Int32Array(w * h);
    const stack: number[] = [];
    let next = 0;
    for (let start = 0; start < w * h; start++) {
      if (labels[start] !== 0) continue;
      const sx = (start % w) + minX;
      const sy = ((start / w) | 0) + minY;
      if (!map.isWater(map.ref(sx, sy)) || inTollZone(zone, sx, sy)) continue;
      const label = ++next;
      labels[start] = label;
      stack.push(start);
      while (stack.length > 0) {
        const cur = stack.pop()!;
        const cx = (cur % w) + minX;
        const cy = ((cur / w) | 0) + minY;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = cy + dy;
          if (ny < minY || ny > maxY) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = cx + dx;
            if ((dx === 0 && dy === 0) || nx < minX || nx > maxX) continue;
            const n = (ny - minY) * w + (nx - minX);
            if (labels[n] !== 0) continue;
            if (!map.isWater(map.ref(nx, ny)) || inTollZone(zone, nx, ny))
              continue;
            if (!this.canStep(cx, cy, nx, ny)) continue;
            labels[n] = label;
            stack.push(n);
          }
        }
      }
    }
    // A few hundred patches at most: half the memory to keep them.
    const kept = next < 0x10000 ? Uint16Array.from(labels) : labels;
    this.patches.set(zone, { labels: kept, version });
    return kept;
  }

  /** The patches a ship at `tile` is in, or can step into. */
  private patchesAt(
    labels: Int32Array | Uint16Array,
    box: Box,
    tile: TileRef,
  ): number[] {
    const map = this.map;
    const tx = map.x(tile);
    const ty = map.y(tile);
    const own = labels[(ty - box.minY) * box.w + (tx - box.minX)];
    if (own !== 0) return [own];
    const out: number[] = [];
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = tx + dx;
        const ny = ty + dy;
        if (nx < box.minX || nx > box.maxX || ny < box.minY || ny > box.maxY)
          continue;
        const l = labels[(ny - box.minY) * box.w + (nx - box.minX)];
        if (l !== 0 && !out.includes(l)) out.push(l);
      }
    }
    return out;
  }

  find(
    start: TileRef,
    goal: TileRef,
    zone: TollZone,
    blockers: readonly TollZone[],
    maxSteps: number,
  ): TileRef[] | null {
    const map = this.map;
    const box = boxAround(map, zone);
    if (box === null) return null;
    const { minX, minY, maxX, maxY, w, h } = box;
    const sx = map.x(start);
    const sy = map.y(start);
    const gx = map.x(goal);
    const gy = map.y(goal);
    if (
      sx < minX ||
      sx > maxX ||
      sy < minY ||
      sy > maxY ||
      gx < minX ||
      gx > maxX ||
      gy < minY ||
      gy > maxY
    ) {
      return null;
    }
    if (Math.max(Math.abs(gx - sx), Math.abs(gy - sy)) > maxSteps) return null;

    // A strait or a canal: no way round inside the box.
    const labels = this.patchesOf(zone, box);
    const from = this.patchesAt(labels, box, start);
    const to = this.patchesAt(labels, box, goal);
    if (!from.some((l) => to.includes(l))) return null;

    this.ensure(w * h);
    const stamp = this.nextStamp();
    const { closed, seen, g, steps, cameFrom } = this;
    const heap = this.heap;
    heap.clear();

    // Other zones that reach into the box.
    const near = blockers.filter(
      (o) => o !== zone && reaches(o, minX, minY, maxX, maxY),
    );
    const heuristic = (x: number, y: number): number => {
      const dx = Math.abs(x - gx);
      const dy = Math.abs(y - gy);
      return (
        HEURISTIC_WEIGHT *
        (STRAIGHT * Math.max(dx, dy) + (DIAGONAL - STRAIGHT) * Math.min(dx, dy))
      );
    };
    const open = (x: number, y: number): boolean => {
      if (labels[(y - minY) * w + (x - minX)] === 0) return false;
      for (const o of near) if (inTollZone(o, x, y)) return false;
      return true;
    };

    const s = (sy - minY) * w + (sx - minX);
    const goalLocal = (gy - minY) * w + (gx - minX);
    g[s] = 0;
    steps[s] = 0;
    seen[s] = stamp;
    cameFrom[s] = -1;
    heap.push(s, heuristic(sx, sy));

    let pushes = 1;
    while (!heap.isEmpty()) {
      const cur = heap.pop();
      if (closed[cur] === stamp) continue;
      closed[cur] = stamp;
      if (cur === goalLocal) return this.build(cur, w, minX, minY);
      const cx = (cur % w) + minX;
      const cy = ((cur / w) | 0) + minY;
      const cg = g[cur];
      const nextSteps = steps[cur] + 1;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = cy + dy;
        if (ny < minY || ny > maxY) continue;
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = cx + dx;
          if (nx < minX || nx > maxX) continue;
          const n = (ny - minY) * w + (nx - minX);
          if (closed[n] === stamp) continue;
          // Too far to make it back to the route within the allowance.
          if (
            nextSteps + Math.max(Math.abs(gx - nx), Math.abs(gy - ny)) >
            maxSteps
          ) {
            continue;
          }
          const isGoal = n === goalLocal;
          if (!isGoal && !open(nx, ny)) continue;
          if (!this.canStep(cx, cy, nx, ny)) continue;
          let cost = dx !== 0 && dy !== 0 ? DIAGONAL : STRAIGHT;
          if (!isGoal && map.magnitude(map.ref(nx, ny)) < 2) {
            cost += SHORE_PENALTY;
          }
          const ng = cg + cost;
          if (seen[n] === stamp && ng >= g[n]) continue;
          seen[n] = stamp;
          g[n] = ng;
          steps[n] = nextSteps;
          cameFrom[n] = cur;
          if (++pushes > this.heapCapacity) return null;
          heap.push(n, ng + heuristic(nx, ny));
        }
      }
    }
    return null;
  }

  private build(end: number, w: number, minX: number, minY: number): TileRef[] {
    const out: TileRef[] = [];
    for (let cur = end; cur !== -1; cur = this.cameFrom[cur]) {
      out.push(this.map.ref((cur % w) + minX, ((cur / w) | 0) + minY));
    }
    out.reverse();
    return out;
  }
}
