import { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  inTollZone,
  mayBeTolled,
  type TollWaters,
  tollWaters,
  type TollZone,
} from "../game/CoastalToll";
import type { Game, Player } from "../game/Game";
import { MinHeap } from "./algorithms/PriorityQueue";

/**
 * SovNation: automated ships steer around foreign coastal batteries' zones
 * (checkpoints that charge a toll, see game/CoastalToll.ts) when the way
 * round is short, like real shipping avoiding a checkpoint that a small
 * detour skips. Where the only way is through (a strait, a canal) or the way
 * round is long (round Africa instead of Suez), they pay the toll.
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
const MAX_PASSES = 8;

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

/**
 * Per-game state: the search scratch and a memo of answers. Trade ships ask
 * the same routes again and again; an answer depends only on the route, the
 * owner (whose zones are skipped), the zones and the terrain, so the memo is
 * keyed by a hash of the route and the owner, and dropped whenever the zones
 * or the water change. It only saves work: a restored game, with an empty
 * memo, computes the same answers.
 */
interface DetourState {
  search: BoxSearch;
  memo: Map<string, Splice[] | null>;
  zones: readonly TollZone[] | null;
  signature: string;
  waterVersion: number;
}

const MEMO_MAX = 20_000;
/** Zones whose sea patches are kept: a late game has 150 batteries. */
const PATCHES_MAX = 400;
const states = new WeakMap<Game, DetourState>();

function stateFor(game: Game, zones: readonly TollZone[]): DetourState {
  let st = states.get(game);
  if (st === undefined) {
    st = {
      search: new BoxSearch(game),
      memo: new Map(),
      zones: null,
      signature: "",
      waterVersion: game.map().waterVersion(),
    };
    states.set(game, st);
  }
  if (st.zones !== zones) {
    // A new list whenever a battery changes: compare what matters.
    st.zones = zones;
    const signature = zones
      .map((z) => `${z.battery.id()}/${z.owner.smallID()}/${z.r}`)
      .join(",");
    if (signature !== st.signature) {
      st.signature = signature;
      st.memo.clear();
    }
  }
  const wv = game.map().waterVersion();
  if (wv !== st.waterVersion) {
    st.waterVersion = wv;
    st.memo.clear();
  }
  if (st.memo.size > MEMO_MAX) st.memo.clear();
  return st;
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
    (z) =>
      z.owner !== owner &&
      z.x + z.r >= minX &&
      z.x - z.r <= maxX &&
      z.y + z.r >= minY &&
      z.y - z.r <= maxY,
  );
  if (zones.length === 0) return path;
  // The memo also knows the routes that cross no zone, which most do.
  const st = stateFor(game, all);
  const key = routeKey(path, owner);
  const known = st.memo.get(key);
  if (known !== undefined) {
    return known === null ? path : applySplices(path, known);
  }
  const marks = markZones(path, zones, waters, width);
  if (marks === null) {
    st.memo.set(key, null);
    return path;
  }
  const splices = skirt(game, st.search, path, marks, zones, waters);
  st.memo.set(key, splices.length === 0 ? null : splices);
  return splices.length === 0 ? path : applySplices(path, splices);
}

/**
 * For each route tile, the index of the first zone holding it (-1: none);
 * null when the route crosses none.
 */
function markZones(
  route: TileRef[],
  zones: readonly TollZone[],
  waters: TollWaters,
  width: number,
): Int16Array | null {
  const marks = new Int16Array(route.length).fill(-1);
  let any = false;
  for (let k = 0; k < route.length; k++) {
    const x = route[k] % width;
    const y = (route[k] / width) | 0;
    if (!mayBeTolled(waters, x, y)) continue;
    for (let z = 0; z < zones.length; z++) {
      if (inTollZone(zones[z], x, y)) {
        marks[k] = z;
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
  firstMarks: Int16Array,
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
  let marks: Int16Array = firstMarks;
  let from = 0;
  for (let pass = 0; pass < MAX_PASSES && from < out.length; pass++) {
    // The first route tile, from `from` on, inside a foreign zone.
    let i = from;
    while (i < out.length && marks[i] < 0) i++;
    if (i >= out.length) break;
    const zone = zones[marks[i]];
    const inZone = (t: TileRef) => inTollZone(zone, t % width, (t / width) | 0);
    // The last route tile inside it.
    let j = out.length - 1;
    while (j > i && !inZone(out[j])) j--;
    // Starting or ending in the zone: nothing to avoid.
    if (i === 0 || j === out.length - 1) {
      from = j + 1;
      continue;
    }
    const a = Math.max(0, i - ANCHOR);
    const b = Math.min(out.length - 1, j + ANCHOR);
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
            markZones(out, zones, waters, width) ??
            new Int16Array(out.length).fill(-1);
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

function boxAround(map: GameMap, zone: TollZone): Box | null {
  const reach = zone.r + MARGIN;
  const minX = Math.max(0, zone.x - reach);
  const maxX = Math.min(map.width() - 1, zone.x + reach);
  const minY = Math.max(0, zone.y - reach);
  const maxY = Math.min(map.height() - 1, zone.y + reach);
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
  private patches = new Map<string, Int32Array | Uint16Array>();
  private patchesWaterVersion = -1;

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
    const wv = this.map.waterVersion();
    if (wv !== this.patchesWaterVersion) {
      this.patches.clear();
      this.patchesWaterVersion = wv;
    }
    const key = `${zone.battery.id()}:${zone.x}:${zone.y}:${zone.r}`;
    const known = this.patches.get(key);
    if (known !== undefined) return known;
    if (this.patches.size > PATCHES_MAX) this.patches.clear();
    const map = this.map;
    const { minX, minY, maxX, maxY, w, h } = box;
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
    this.patches.set(key, kept);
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
      (o) =>
        o !== zone &&
        o.x + o.r >= minX &&
        o.x - o.r <= maxX &&
        o.y + o.r >= minY &&
        o.y - o.r <= maxY,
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
