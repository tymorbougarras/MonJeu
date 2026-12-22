/**
 * A solo game's screen for the test panel's tests: a real GameView with three
 * countries on a map that is half land, half sea, and the real rules. What
 * the panel sends the engine is noted in `sent`.
 */

import type { CheatOrder, NationMind } from "@sovnation/engine-api/Cheats";
import {
  Difficulty,
  GameMapSize,
  GameMapType,
  GameMode,
  GameType,
  PEACE_REASONS,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  GameUpdateType,
  type GameUpdateViewData,
} from "@sovnation/engine-api/game/GameUpdates";
import type { GameConfig, GameStartInfo } from "@sovnation/engine-api/Schemas";
import { Config } from "@sovnation/engine-lib/configuration/Config";
import { GameMapImpl } from "@sovnation/engine-lib/game/GameMapImpl";
import type { TerrainMapData } from "@sovnation/engine-lib/game/TerrainMapLoader";
import { EventBus } from "@sovnation/shared/EventBus";
import { vi } from "vitest";
import type { CheatPlace } from "../../../src/client/cheats/CheatDesk";
import type { MapRenderer } from "../../../src/client/render/gl";
import type { TransformHandler } from "../../../src/client/TransformHandler";
import { SendCheatOrderEvent } from "../../../src/client/Transport";
import { GameView } from "../../../src/client/view";
import type { WorkerClient } from "../../../src/client/WorkerClient";
import {
  makeEmptyGu,
  makeNameViewData,
  makePlayerUpdate,
  makeUnitUpdate,
} from "../../util/viewStubs";

const HEIGHT = 60;
/** The sea starts there. */
export const COAST = 40;
const LAND = 1 << 7;
const OCEAN = 1 << 5;

function gameConfig(some: Partial<GameConfig>): GameConfig {
  return {
    donateGold: false,
    donateTroops: false,
    gameMap: GameMapType.World,
    gameType: GameType.Singleplayer,
    gameMapSize: GameMapSize.Normal,
    difficulty: Difficulty.Medium,
    nations: "default",
    infiniteGold: false,
    infiniteTroops: false,
    gameMode: GameMode.FFA,
    bots: 0,
    instantBuild: false,
    randomSpawn: false,
    ...some,
  };
}

/** A nation at war with the player, that saves for a port. */
const MIND: NationMind = {
  thinks: {
    temperament: "guardian",
    power: true,
    tired: 0.4,
    saving: { unit: UnitType.Port, price: 250_000, aside: 90_000 },
    views: [{ player: 1, atWar: true, grudge: 0.7, fear: 0.2 }],
    peace: { accept: false, lean: "closed", reason: PEACE_REASONS[0] },
  },
  frozen: false,
  gold: 120_000,
  troops: 40_000,
  maxTroops: 90_000,
  troopRate: 800,
  tiles: 90,
  attacks: [{ player: 1, troops: 9000 }],
  attackedBy: [{ player: 3, troops: 4000 }],
  units: [{ type: UnitType.City, count: 2 }],
  shadows: [
    { id: 7, kind: "embargo", by: 2, on: 1, until: 620 },
    { id: 8, kind: "mobilization", by: 2, on: 2, until: 300 },
  ],
};

export interface Place extends CheatPlace {
  /** The orders sent to the engine, the last one last. */
  sent: CheatOrder[];
  /** One more tick of the game, with what `fill` puts in its updates. */
  next: (fill?: (gu: GameUpdateViewData) => void) => void;
}

/**
 * Country ids: "me", "france" and "japan" (nations), "tribe" (a bot). A wider
 * map has more sea.
 */
export function makePlace(some: Partial<GameConfig> = {}, width = 60): Place {
  const terrain = new Uint8Array(width * HEIGHT).map((_, i) =>
    i % width < COAST ? LAND : OCEAN,
  );
  const map = new GameMapImpl(width, HEIGHT, terrain, HEIGHT * COAST);
  for (let y = 0; y < HEIGHT; y++) {
    // France's land lies right of x = 25, the player's left of it.
    for (let x = 0; x < COAST; x++)
      map.setOwnerID(map.ref(x, y), x < 25 ? 1 : 2);
  }
  const config = new Config(gameConfig(some), false);
  const game = new GameView(
    { nationMind: async () => MIND } as unknown as WorkerClient,
    config,
    {
      nations: [],
      additionalNations: [],
      gameMap: map,
      miniGameMap: map,
    } as unknown as TerrainMapData,
    "client-a",
    "tester",
    null,
    "test-game",
    [],
  );
  const eventBus = new EventBus();
  const sent: CheatOrder[] = [];
  eventBus.on(SendCheatOrderEvent, (e) => sent.push(e.order));

  let tick = 0;
  const next: Place["next"] = (fill) => {
    const gu = makeEmptyGu(++tick);
    fill?.(gu);
    game.update(gu);
  };
  next((gu) => {
    const nation = { clientID: null as never, playerType: PlayerType.Nation };
    gu.updates[GameUpdateType.Player] = [
      makePlayerUpdate({ id: "me", smallID: 1, tilesOwned: 50, gold: 500n }),
      makePlayerUpdate({
        id: "france",
        smallID: 2,
        tilesOwned: 90,
        ...nation,
        name: "France",
        displayName: "France",
      }),
      makePlayerUpdate({
        id: "japan",
        smallID: 3,
        tilesOwned: 70,
        ...nation,
        name: "Japan",
        displayName: "Japan",
      }),
      makePlayerUpdate({
        id: "tribe",
        smallID: 4,
        tilesOwned: 5,
        clientID: null as never,
        name: "Tribe",
        displayName: "Tribe",
        playerType: PlayerType.Bot,
      }),
    ];
    gu.playerNameViewData = {
      me: makeNameViewData({ x: 10, y: 10 }),
      france: makeNameViewData({ x: 30, y: 10 }),
      japan: makeNameViewData({ x: 10, y: 50 }),
      tribe: makeNameViewData({ x: 12, y: 12 }),
    };
    // A silo of the player's, a warship of France's.
    gu.updates[GameUpdateType.Unit] = [
      makeUnitUpdate({
        id: 1,
        ownerID: 1,
        pos: map.ref(10, 12),
        unitType: UnitType.MissileSilo,
      }),
      makeUnitUpdate({
        id: 2,
        ownerID: 2,
        pos: map.ref(50, 10),
        unitType: UnitType.Warship,
      }),
    ];
  });
  next((gu) => {
    gu.updates[GameUpdateType.SpawnPhaseEnd] = [
      { type: GameUpdateType.SpawnPhaseEnd, startTick: tick },
    ];
  });

  return {
    game,
    eventBus,
    sent,
    next,
    // One tile a pixel: a click's place is a tile's.
    camera: {
      scale: 1,
      hasGlobe: vi.fn(() => true),
      onGlobe: vi.fn(() => false),
      riseToGlobe: vi.fn(),
      leaveGlobe: vi.fn(),
      diveOnClick: vi.fn(),
      screenToWorldCoordinates: (x: number, y: number) => ({ x, y }),
      flatCamera: () => ({ x: 20, y: 20, zoom: 1 }),
      lookAt: vi.fn(),
    } as unknown as TransformHandler,
    ui: {
      attackRatio: 0.2,
      ghostStructure: null,
      rocketDirectionUp: true,
      upgradeMultiplier: 1,
    },
    view: {
      setZones: vi.fn(),
      setSeeAll: vi.fn(),
      takePicture: async () => null,
      gpu: null,
    } as unknown as MapRenderer,
    autosaveID: "auto",
    start: {} as GameStartInfo,
    clientID: "client-a",
  };
}
