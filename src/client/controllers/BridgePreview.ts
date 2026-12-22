/**
 * What the map shows while a military bridge is in hand: the waters it can be
 * thrown over, lit from one bank to the other, and the very bridge a click
 * would build, with the width of the front it opens.
 */

import type { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import type { BuildableUnit } from "@sovnation/engine-api/game/GameTypes";
import {
  bridgeDeck,
  bridgeLanes,
  landsAcross,
} from "@sovnation/engine-lib/game/BridgeRules";
import { landingRule } from "@sovnation/engine-lib/game/Continents";
import type { BridgePlan, RegionMask } from "../render/types";
import type { GameView, PlayerView } from "../view";

/** Mask values, as region-highlight.frag.glsl draws them. */
const OPEN = 1;
const DECK = 4;
const FRONT = 6;
const REFUSED = 7;

/** Whether a bridge of mine may lead to the land at `far`. */
export function mayBridgeTo(
  game: GameView,
  me: PlayerView,
): (far: TileRef) => boolean {
  const mayLand = landingRule(game, me);
  const owners = new Map<number, boolean>([[me.smallID(), false]]);
  const welcome = (owner: number) => {
    if (owner === 0) return true;
    const other = game.playerBySmallID(owner);
    return (
      other.isPlayer() &&
      !me.isFriendly(other as PlayerView) &&
      me.peaceUntil(other as PlayerView) <= game.ticks()
    );
  };
  return (far) => {
    const owner = game.ownerID(far);
    let open = owners.get(owner);
    if (open === undefined) {
      open = welcome(owner);
      owners.set(owner, open);
    }
    return open && mayLand(far);
  };
}

/**
 * The water between my `shores` and every land a bridge from there can reach,
 * red while I can't pay for one. Null when there is none.
 */
export function bridgeableWater(
  map: GameMap,
  shores: Iterable<TileRef>,
  mayJoin: (far: TileRef) => boolean,
  canPay = true,
): RegionMask | null {
  const tiles = new Map<TileRef, number>();
  for (const near of shores) {
    if (!map.isShore(near)) continue;
    for (const far of landsAcross(map, near)) {
      if (!mayJoin(far)) continue;
      for (const t of bridgeDeck(map, near, far)) {
        if (map.isWater(t)) tiles.set(t, canPay ? OPEN : REFUSED);
      }
    }
  }
  return maskOf(map, tiles);
}

/** The bridge a click would build, for the map to draw as a blueprint. */
export function bridgePlan(
  map: GameMap,
  unit: BuildableUnit,
): BridgePlan | null {
  const { near, far } = unit.bridge ?? { near: null, far: null };
  if (near === null || far === null) return null;
  return {
    x: map.x(near),
    y: map.y(near),
    dx: map.x(far) - map.x(near),
    dy: map.y(far) - map.y(near),
    allowed: unit.canBuild !== false,
  };
}

/** The front it opens, null when a click would build none. */
export function bridgePreview(
  map: GameMap,
  unit: BuildableUnit | null,
): RegionMask | null {
  const { near, far } = unit?.bridge ?? { near: null, far: null };
  if (unit === null || near === null || far === null) return null;
  const ready = unit.canBuild !== false;
  const tiles = new Map<TileRef, number>();
  for (const [a, b] of bridgeLanes(map, near, far)) {
    for (const t of bridgeDeck(map, a, b)) {
      tiles.set(t, ready ? FRONT : REFUSED);
    }
  }
  for (const t of bridgeDeck(map, near, far)) {
    tiles.set(t, ready ? DECK : REFUSED);
  }
  return maskOf(map, tiles);
}

function maskOf(
  map: GameMap,
  tiles: ReadonlyMap<TileRef, number>,
): RegionMask | null {
  if (tiles.size === 0) return null;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const t of tiles.keys()) {
    x0 = Math.min(x0, map.x(t));
    y0 = Math.min(y0, map.y(t));
    x1 = Math.max(x1, map.x(t));
    y1 = Math.max(y1, map.y(t));
  }
  const w = x1 - x0 + 1;
  const h = y1 - y0 + 1;
  const data = new Uint8Array(w * h);
  for (const [t, value] of tiles) {
    data[(map.y(t) - y0) * w + map.x(t) - x0] = value;
  }
  return { x0, y0, w, h, data };
}
