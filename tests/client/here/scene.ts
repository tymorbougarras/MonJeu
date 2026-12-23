import { TerrainType, UnitType } from "@sovnation/engine-api/game/GameTypes";
import { Ground } from "@sovnation/engine-lib/game/Seasons";
import type {
  ActiveWorldEvent,
  ClosedBy,
} from "@sovnation/engine-lib/game/WorldEvents";
import { HereLog } from "../../../src/client/hud/here/HereLog";
import type { HereView, Look } from "../../../src/client/hud/here/Look";
import type { GameView, PlayerView, UnitView } from "../../../src/client/view";

/** A plain the size of the Earth, with nobody and nothing on it. */
export const W = 4120;
export const H = 2060;

export interface Fake {
  /** The kind of ground of each tile that is no firm plain. */
  land?: (x: number, y: number) => boolean;
  terrain?: TerrainType;
  ground?: Ground;
  ticks?: number;
  ice?: boolean;
  dry?: boolean;
  events?: Partial<ActiveWorldEvent>[];
  season?: { kind: string; until: number } | null;
  /** What closes all of the land, and whether a bridge keeps it dry. */
  closed?: ClosedBy;
  keptDry?: boolean;
  owner?: PlayerView | null;
  /** Whose the land is, from west to east. */
  owners?: (x: number) => PlayerView;
  me?: PlayerView | null;
  units?: UnitView[];
  replay?: boolean;
}

export const country = (name: string, id = 1): PlayerView =>
  ({
    isPlayer: () => true,
    isAlive: () => true,
    id: () => name,
    smallID: () => id,
    displayName: () => name,
    territoryColor: () => ({ toRgbString: () => "rgb(1, 2, 3)" }),
    isFriendly: () => false,
    isAtWarWith: () => false,
    peaceUntil: () => 0,
  }) as unknown as PlayerView;

export function fakeUnit(
  type: UnitType,
  owner: PlayerView,
  x: number,
  y: number,
  rest: object = {},
): UnitView {
  return {
    id: () => 7,
    type: () => type,
    owner: () => owner,
    tile: () => y * W + x,
    isActive: () => true,
    isUnderConstruction: () => false,
    hasHealth: () => false,
    targetable: () => true,
    targetUnitId: () => undefined,
    targetTile: () => undefined,
    missileTimerQueue: () => [],
    isInCombat: () => false,
    veterancy: () => 0,
    warshipState: () => ({ state: "patrolling" }),
    level: () => 1,
    troops: () => 1000,
    secondsOff: () => 0,
    createdAt: () => 0,
    ...rest,
  } as unknown as UnitView;
}

export function fakeGame(f: Fake = {}): GameView {
  const isLand = (tile: number) =>
    f.land?.(tile % W, Math.floor(tile / W)) ?? true;
  const events = (f.events ?? []).map((e, id) => ({
    ...{ id, radius: 50, startAt: 0, endAt: 100_000, tile: 0 },
    ...e,
  }));
  const game = {
    width: () => W,
    height: () => H,
    x: (tile: number) => tile % W,
    y: (tile: number) => Math.floor(tile / W),
    ref: (x: number, y: number) => y * W + x,
    isValidCoord: (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H,
    neighbors: (tile: number) => [tile - 1, tile + 1, tile - W, tile + W],
    isLand,
    isWater: (tile: number) => !isLand(tile),
    isOcean: (tile: number) => !isLand(tile),
    isShore: () => false,
    isImpassable: () => false,
    hasFallout: () => false,
    terrainType: () => f.terrain ?? TerrainType.Plains,
    terrainByte: (tile: number) => (isLand(tile) ? 0x80 : 0x3f),
    magnitude: () => 0,
    isSolidIce: () => f.ice === true,
    isDryRiver: () => f.dry === true,
    seasonEventAt: () => f.season ?? null,
    closedGround: () => f.closed ?? null,
    isKeptDry: () => f.keptDry === true,
    euclideanDistSquared: (a: number, b: number) =>
      ((a % W) - (b % W)) ** 2 + (Math.floor(a / W) - Math.floor(b / W)) ** 2,
    worldEvents: f.replay ? undefined : { all: () => events },
    nearbyUnits: f.replay ? undefined : () => [],
    updatesSinceLastTick: () => null,
    ticks: () => f.ticks ?? 13.8 * 600,
    inSpawnPhase: () => false,
    owner: (tile: number) =>
      f.owners?.(tile % W) ?? f.owner ?? { isPlayer: () => false },
    myPlayer: () => f.me ?? null,
    units: (...types: UnitType[]) =>
      (f.units ?? []).filter((u) => types.includes(u.type())),
    unit: () => undefined,
    config: () => ({
      seasons: () => true,
      seasonShift: () => 0,
      groundAt: () => f.ground ?? Ground.Firm,
      polarClimate: () => true,
      resourceRegions: () => false,
      isUnitDisabled: () => false,
      warshipVeterancyHealthBonus: () => 20,
      wonders: () => false,
    }),
  };
  return game as unknown as GameView;
}

export function lookAt(
  game: GameView,
  x = 2700,
  y = 420,
  rest: Partial<Look> = {},
): Look {
  return {
    ...{ game, x: x + 0.5, y: y + 0.5, tile: game.ref(x, y), scale: 4 },
    ...{ me: game.myPlayer(), view: null, log: new HereLog(game) },
    ...{ forecasts: null, before: null, wide: true },
    ...rest,
  };
}

/** What the map draws, when it draws nothing. */
export const bareView = (rest: Partial<HereView> = {}): HereView => ({
  buildingAt: () => null,
  standingAt: () => null,
  beastAt: () => null,
  skyAt: () => null,
  traceAt: () => null,
  natureAt: () => null,
  seaAt: () => null,
  drawnAt: () => null,
  ...rest,
});
