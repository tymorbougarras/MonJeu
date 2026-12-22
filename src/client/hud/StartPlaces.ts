import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  GameMapSize,
  GameMapType,
  GameType,
} from "@sovnation/engine-api/game/GameTypes";
import manifest from "resources/maps/world4000/manifest.json";
import type { GameView } from "../view";

export interface Spot {
  x: number;
  y: number;
}

/**
 * The three starting places offered to a player who picked no country, from
 * the roomiest to the most crowded. Measured over whole simulated games: an
 * empty South America leads the world within minutes, Europe is a fight from
 * the end of the truce.
 */
export const START_PLACES = [
  { id: "roomy", around: { x: 1250, y: 1330 } },
  { id: "balanced", around: { x: 1950, y: 760 } },
  { id: "crowded", around: { x: 2060, y: 500 } },
] as const satisfies readonly { id: string; around: Spot }[];

export type StartPlaceId = (typeof START_PLACES)[number]["id"];

/** How far from the asked spot a starting place may be looked for (tiles). */
const SEARCH_RADIUS = 110;
/** One spot in this many tiles is weighed, each way. */
const SEARCH_STEP = 6;
/** Room beyond this counts no more: it is all "nobody around". */
const ROOM_CAP = 140;

/** What the search reads of the map (GameView has it). */
export interface StartMap {
  width(): number;
  height(): number;
  ref(x: number, y: number): TileRef;
  isLand(ref: TileRef): boolean;
  hasOwner(ref: TileRef): boolean;
}

function freeLand(map: StartMap, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= map.width() || y >= map.height()) return false;
  const ref = map.ref(x, y);
  return map.isLand(ref) && !map.hasOwner(ref);
}

/** Free land all around, not a rock in the sea or a strip of beach. */
function openGround(map: StartMap, x: number, y: number): boolean {
  return [0, 5].every((d) =>
    [
      [d, 0],
      [-d, 0],
      [0, d],
      [0, -d],
    ].every(([dx, dy]) => freeLand(map, x + dx, y + dy)),
  );
}

/**
 * The best free ground near a spot: far from every other nation first, then
 * close to what was asked. Null when there is none.
 */
export function bestStart(
  map: StartMap,
  around: Spot,
  others: readonly Spot[],
  radius = SEARCH_RADIUS,
): TileRef | null {
  let best: TileRef | null = null;
  let bestScore = -Infinity;
  for (let dy = -radius; dy <= radius; dy += SEARCH_STEP) {
    for (let dx = -radius; dx <= radius; dx += SEARCH_STEP) {
      const away = Math.hypot(dx, dy);
      if (away > radius) continue;
      const x = around.x + dx;
      const y = around.y + dy;
      if (!openGround(map, x, y)) continue;
      let room = ROOM_CAP;
      for (const o of others) {
        room = Math.min(room, Math.hypot(o.x - x, o.y - y));
      }
      const score = room - away * 0.4;
      if (score > bestScore) {
        bestScore = score;
        best = map.ref(x, y);
      }
    }
  }
  return best;
}

/** Where a country itself starts: its own spot, or the nearest open ground. */
export function homeStart(map: StartMap, home: Spot): TileRef | null {
  if (openGround(map, home.x, home.y)) return map.ref(home.x, home.y);
  return bestStart(map, home, [], 40);
}

/** Every nation's place on the Earth, but those flying `except`. */
export function nationSpots(except?: string): Spot[] {
  return manifest.nations
    .filter((n) => n.flag !== except)
    .map((n) => ({ x: n.coordinates[0], y: n.coordinates[1] }));
}

/**
 * Whether the player is choosing where to start and the start card helps
 * them: a solo or private game on the Earth at its full size (the spots are
 * its own).
 */
export function choosingStart(game: GameView): boolean {
  const rules = game.config().gameConfig();
  return (
    game.inSpawnPhase() &&
    rules.gameType !== GameType.Public &&
    rules.gameMap === GameMapType.World4000 &&
    rules.gameMapSize === GameMapSize.Normal &&
    rules.tutorial !== true &&
    !game.config().isRandomSpawn() &&
    !game.config().isReplay() &&
    game.myPlayer()?.hasSpawned() !== true
  );
}
