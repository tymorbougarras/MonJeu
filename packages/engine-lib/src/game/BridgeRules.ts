import type { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import type { BridgeBlock } from "@sovnation/engine-api/game/GameTypes";
import { riversOf } from "./Rivers";

// SovNation: the military bridge. Thrown from one's own coast to the land
// across a narrow water, it makes the two banks touch: an attack walks over
// it as over any border, and so does whoever stands on the other side. Ships
// pass under it.
//
// It stands on the bank it was built from, and obeys whoever holds that bank:
// taken, it stays open. An EMP missile, a missile or a coup closes it for a
// while; a bomb breaks it, and so does losing a bank to the water.
//
// While it is open, a strip of land behind each of its ends stays out of the
// floods, up to the dry land: armies cross a river in flood by it, and only
// by it.

/** Gold of the first bridge, of each more one has, and the most one costs. */
export const BRIDGE_PRICE = 150_000;
export const BRIDGE_PRICE_STEP = 50_000;
export const BRIDGE_PRICE_MAX = 300_000;
/** Ticks to build it (10 s): the other bank sees it coming. */
export const BRIDGE_BUILD_TICKS = 100;
/**
 * Most water it spans (tiles): the Channel, the Bosphorus, Gibraltar, Hormuz.
 * Korea to Japan or Sicily to Tunisia take boats.
 */
export const BRIDGE_SPAN = 12;
/** Its bridgehead: tiles beside its middle that the two banks touch by. */
export const BRIDGE_HALF_WIDTH = 4;
/** How far back a bank may bend beside the bridge and still be reached. */
const BANK_BEND = 3;
/** A click this close to a bank of one's own is about a bridge (tiles). */
export const BRIDGE_AIM = 16;
/**
 * Over a narrower water, an army already walks between two banks its country
 * holds (one cell of the living army): a bridge there would be paid for
 * nothing. Wider, it joins one's own island to the rest.
 */
const OWN_SPAN = 8;
/** Between two spots, a shorter bridge is worth this many tiles of aim. */
const LENGTH_WEIGHT = 0.6;

/** Sixteen ways to cross: [dx, dy] per step along the longer axis, halved. */
const WAYS: readonly (readonly [number, number])[] = [
  [2, 0],
  [2, 1],
  [2, 2],
  [1, 2],
  [0, 2],
  [-1, 2],
  [-2, 2],
  [-2, 1],
  [-2, 0],
  [-2, -1],
  [-2, -2],
  [-1, -2],
  [0, -2],
  [1, -2],
  [2, -2],
  [2, -1],
];

/** The two ends of a bridge: its owner's bank, and the land across. */
export interface BridgeSite {
  near: TileRef;
  far: TileRef;
}

/**
 * The bridge a click at `click` calls for: over the water nearest it, from a
 * bank `owner` holds, the shorter the better, toward someone else's land
 * first. `judge` says why the land at `far` may not be joined, `isFree`
 * whether a bank has room for the bridge.
 */
export function bridgeSiteAt(
  map: GameMap,
  owner: number,
  click: TileRef,
  judge: (far: TileRef) => BridgeBlock | null,
  isFree: (near: TileRef) => boolean,
): BridgeSite | BridgeBlock {
  const cx = map.x(click);
  const cy = map.y(click);
  let best: BridgeSite | null = null;
  let bestScore = Infinity;
  /** The best one between two banks of the owner's. */
  let link: BridgeSite | null = null;
  let linkScore = Infinity;
  let linkLength = 0;
  let block: BridgeBlock = "no_bank";
  let blockScore = Infinity;
  const refuse = (why: BridgeBlock, score: number) => {
    if (score >= blockScore) return;
    block = why;
    blockScore = score;
  };
  const verdicts = new Map<number, BridgeBlock>();
  for (let dy = -BRIDGE_AIM; dy <= BRIDGE_AIM; dy++) {
    for (let dx = -BRIDGE_AIM; dx <= BRIDGE_AIM; dx++) {
      if (dx * dx + dy * dy > BRIDGE_AIM * BRIDGE_AIM) continue;
      const x = cx + dx;
      const y = cy + dy;
      if (!map.isValidCoord(x, y)) continue;
      const near = map.ref(x, y);
      if (map.ownerID(near) !== owner || !map.isShore(near)) continue;
      const toNear = Math.sqrt(dx * dx + dy * dy);
      let crossed = false;
      let free: boolean | null = null;
      for (const way of WAYS) {
        const far = landAcross(map, near, way);
        if (far === null) continue;
        crossed = true;
        const fx = map.x(far) - cx;
        const fy = map.y(far) - cy;
        const toFar = Math.sqrt(fx * fx + fy * fy);
        const mx = (dx + fx) / 2;
        const my = (dy + fy) / 2;
        const toMiddle = Math.sqrt(mx * mx + my * my);
        const length = Math.sqrt((fx - dx) * (fx - dx) + (fy - dy) * (fy - dy));
        const score =
          Math.min(toNear, toFar, toMiddle) + LENGTH_WEIGHT * length;
        const across = map.ownerID(far);
        const mine = across === owner;
        if (score >= (mine ? linkScore : bestScore)) continue;
        // An owner refused once is for good; a carrier depends on the spot.
        let why = verdicts.get(across) ?? null;
        if (!mine && why === null) {
          why = judge(far);
          if (why !== null && why !== "carrier") verdicts.set(across, why);
        }
        if (why !== null) {
          refuse(why, score);
          continue;
        }
        free ??= isFree(near);
        if (!free) {
          refuse("crowded", score);
          continue;
        }
        if (mine) {
          link = { near, far };
          linkScore = score;
          linkLength = length;
        } else {
          best = { near, far };
          bestScore = score;
        }
      }
      // Any real crossing says more than a coast on the open sea.
      if (!crossed) refuse("too_wide", 1_000 + toNear);
    }
  }
  if (best !== null) return best;
  if (link === null) return block;
  return linkLength > OWN_SPAN ? link : "own";
}

/**
 * The bank nearest `click`, whoever holds it, that a bridge leads from to
 * land that `open` accepts; null when there is none (the test panel's).
 */
export function bankToCross(
  map: GameMap,
  click: TileRef,
  open: (far: TileRef) => boolean,
): BridgeSite | null {
  let best: BridgeSite | null = null;
  let bestD = BRIDGE_AIM * BRIDGE_AIM + 1;
  for (let dy = -BRIDGE_AIM; dy <= BRIDGE_AIM; dy++) {
    for (let dx = -BRIDGE_AIM; dx <= BRIDGE_AIM; dx++) {
      const d = dx * dx + dy * dy;
      if (d >= bestD) continue;
      const x = map.x(click) + dx;
      const y = map.y(click) + dy;
      if (!map.isValidCoord(x, y)) continue;
      const near = map.ref(x, y);
      if (!map.isLand(near) || map.isImpassable(near) || !map.isShore(near)) {
        continue;
      }
      let shortest = Infinity;
      for (const far of landsAcross(map, near)) {
        const length = map.euclideanDistSquared(near, far);
        if (length >= shortest || !open(far)) continue;
        best = { near, far };
        bestD = d;
        shortest = length;
      }
    }
  }
  return best;
}

/** Every land a bridge from the bank at `near` can reach, one per way. */
export function landsAcross(map: GameMap, near: TileRef): TileRef[] {
  const lands: TileRef[] = [];
  for (const way of WAYS) {
    const far = landAcross(map, near, way);
    if (far !== null) lands.push(far);
  }
  return lands;
}

/** The first land over the water from `near` that way, within BRIDGE_SPAN. */
function landAcross(
  map: GameMap,
  near: TileRef,
  [wx, wy]: readonly [number, number],
): TileRef | null {
  const x0 = map.x(near);
  const y0 = map.y(near);
  for (let k = 1; k <= BRIDGE_SPAN + 1; k++) {
    const dx = halfway(wx * k);
    const dy = halfway(wy * k);
    if (dx * dx + dy * dy > (BRIDGE_SPAN + 1) * (BRIDGE_SPAN + 1)) return null;
    const x = x0 + dx;
    const y = y0 + dy;
    if (!map.isValidCoord(x, y)) return null;
    const t = map.ref(x, y);
    if (map.isWater(t)) continue;
    return k === 1 || map.isImpassable(t) ? null : t;
  }
  return null;
}

/** Half of `n`, rounded away from zero, so a way and its opposite match. */
function halfway(n: number): number {
  return n < 0 ? -((1 - n) >> 1) : (n + 1) >> 1;
}

/**
 * The pairs of tiles a bridge joins, its own bank first: its two ends, and
 * what faces what beside them, BRIDGE_HALF_WIDTH tiles on each side.
 */
export function bridgeLanes(
  map: GameMap,
  near: TileRef,
  far: TileRef,
): (readonly [TileRef, TileRef])[] {
  const deck = bridgeDeck(map, near, far);
  const lanes: (readonly [TileRef, TileRef])[] = [[near, far]];
  const alongX = Math.abs(map.x(far) - map.x(near)) >= deck.length - 1;
  const seen = new Set<TileRef>([near, far]);
  for (let side = -1; side <= 1; side += 2) {
    for (let k = 1; k <= BRIDGE_HALF_WIDTH; k++) {
      const lane = laneBeside(map, deck, alongX, side * k);
      // Past a cape or the mouth of a river, the banks no longer face.
      if (lane === null) break;
      if (seen.has(lane[0]) || seen.has(lane[1])) continue;
      seen.add(lane[0]).add(lane[1]);
      lanes.push(lane);
    }
  }
  return lanes;
}

/** The two banks facing each other, `offset` tiles beside a deck. */
function laneBeside(
  map: GameMap,
  deck: readonly TileRef[],
  alongX: boolean,
  offset: number,
): readonly [TileRef, TileRef] | null {
  const beside = (k: number): TileRef | null => {
    // Past the ends of the deck, straight on.
    const end = Math.max(0, Math.min(deck.length - 1, k));
    const step = Math.sign(
      alongX
        ? map.x(deck[deck.length - 1]) - map.x(deck[0])
        : map.y(deck[deck.length - 1]) - map.y(deck[0]),
    );
    const on = (k - end) * step;
    const x = map.x(deck[end]) + (alongX ? on : offset);
    const y = map.y(deck[end]) + (alongX ? offset : on);
    return map.isValidCoord(x, y) ? map.ref(x, y) : null;
  };
  const land = (from: number, step: number): TileRef | null => {
    for (
      let k = from;
      k >= -BANK_BEND && k < deck.length + BANK_BEND;
      k += step
    ) {
      const t = beside(k);
      if (t === null) return null;
      if (map.isLand(t)) return map.isImpassable(t) ? null : t;
    }
    return null;
  };
  const middle = Math.floor(deck.length / 2);
  const start = beside(middle);
  if (start === null || map.isLand(start)) return null;
  const a = land(middle - 1, -1);
  const b = land(middle + 1, 1);
  return a === null || b === null ? null : [a, b];
}

/** The tiles under a bridge, from bank to bank (both included). */
export function bridgeDeck(
  map: GameMap,
  near: TileRef,
  far: TileRef,
): TileRef[] {
  const ax = map.x(near);
  const ay = map.y(near);
  const dx = map.x(far) - ax;
  const dy = map.y(far) - ay;
  const steps = Math.max(Math.abs(dx), Math.abs(dy), 1);
  const deck: TileRef[] = [];
  for (let k = 0; k <= steps; k++) {
    deck.push(
      map.ref(
        ax + Math.round((dx * k) / steps),
        ay + Math.round((dy * k) / steps),
      ),
    );
  }
  return deck;
}

/** Banks reach no further from a river than this (tiles on foot). */
const CAUSEWAY_REACH = 30;

/**
 * The land an open bridge keeps out of the floods: from each of its ends, the
 * shortest way to land that no flood ever covers, BRIDGE_HALF_WIDTH tiles
 * wide on either side of it. A bank with no such land near it (an island in
 * the river) stays dry as far as one walks.
 */
export function bridgeCauseway(
  map: GameMap,
  near: TileRef,
  far: TileRef,
): Set<TileRef> {
  const dry = new Set<TileRef>();
  for (const bank of [near, far]) {
    for (const step of wayOffTheBank(map, bank)) {
      const x = map.x(step);
      const y = map.y(step);
      for (let dy = -BRIDGE_HALF_WIDTH; dy <= BRIDGE_HALF_WIDTH; dy++) {
        for (let dx = -BRIDGE_HALF_WIDTH; dx <= BRIDGE_HALF_WIDTH; dx++) {
          if (!map.isValidCoord(x + dx, y + dy)) continue;
          const t = map.ref(x + dx, y + dy);
          if (map.isLand(t)) dry.add(t);
        }
      }
    }
  }
  return dry;
}

/** The tiles from `bank` to the nearest land out of reach of any flood. */
function wayOffTheBank(map: GameMap, bank: TileRef): TileRef[] {
  const rivers = riversOf(map);
  const cameFrom = new Map<TileRef, TileRef>([[bank, bank]]);
  let edge = [bank];
  let last = bank;
  search: for (let step = 0; step < CAUSEWAY_REACH; step++) {
    const next: TileRef[] = [];
    for (const t of edge) {
      last = t;
      if (rivers.rank(rivers.cellOf(t)) === 0) break search;
      for (const n of map.neighbors(t)) {
        if (cameFrom.has(n) || !map.isLand(n) || map.isImpassable(n)) continue;
        cameFrom.set(n, t);
        next.push(n);
      }
    }
    if (next.length === 0) break;
    edge = next;
  }
  const way = [last];
  for (let t = last; t !== bank;) {
    t = cameFrom.get(t)!;
    way.push(t);
  }
  return way;
}

/** What GameMap.setCrossings takes, for the lanes of every open bridge. */
export function crossingLinks(
  lanes: Iterable<readonly [TileRef, TileRef]>,
): Map<TileRef, TileRef[]> {
  const links = new Map<TileRef, TileRef[]>();
  const join = (from: TileRef, to: TileRef) => {
    const list = links.get(from);
    if (list === undefined) links.set(from, [to]);
    else if (!list.includes(to)) list.push(to);
  };
  for (const [a, b] of lanes) {
    join(a, b);
    join(b, a);
  }
  return links;
}
