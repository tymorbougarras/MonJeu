import type { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  type BuildableUnit,
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  GameUpdateType,
  type UnitUpdate,
} from "@sovnation/engine-api/game/GameUpdates";
import {
  BRIDGE_BUILD_TICKS,
  BRIDGE_PRICE,
  BRIDGE_SPAN,
  bridgeCauseway,
} from "@sovnation/engine-lib/game/BridgeRules";
import { frontSegment } from "@sovnation/engine-lib/game/Front";
import {
  ClosedBy,
  WorldEventKind,
} from "@sovnation/engine-lib/game/WorldEvents";
import { ConstructionExecution } from "@sovnation/engine/execution/ConstructionExecution";
import type { Game, Player } from "@sovnation/engine/game/Game";
import { worldEvents } from "@sovnation/engine/game/WorldEventState";
import { EventBus } from "@sovnation/shared/EventBus";
import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  bridgeableWater,
  bridgePreview,
  mayBridgeTo,
} from "../../src/client/controllers/BridgePreview";
import { BuildPreviewController } from "../../src/client/controllers/BuildPreviewController";
import {
  frontMask,
  frontTargetNear,
  openPart,
} from "../../src/client/controllers/FrontHoverController";
import { buildRefusal, closedFront } from "../../src/client/hud/Refusal";
import { ToggleStructureEvent } from "../../src/client/InputHandler";
import type { RegionMask } from "../../src/client/render/types";
import { GameView, type PlayerView } from "../../src/client/view";
import { rageAt } from "../util/Events";
import { riverGame, riverMaps } from "../util/RiverMap";
import { executeTicks } from "../util/utils";
import {
  makeEmptyGu,
  makeUnitUpdate,
  stubConfig,
  stubWorker,
} from "../util/viewStubs";

/** `me` holds the west of a river that starts at x = 100, `them` the east. */
const AT = 100;
const ROW = 48;
let river: number;
let game: Game;
let me: Player;
let them: Player;

const at = (x: number, y = ROW) => game.ref(x, y);

/** The engine's own objects, with the few names the client's views add. */
const viewOf = (p: Player) =>
  new Proxy(p, {
    get(on, key) {
      if (key === "units") return (...types: UnitType[]) => on.units(types);
      if (key === "peaceUntil") {
        return (o: PlayerView) =>
          game.wars().peaceUntil(on, o as unknown as Player);
      }
      const value = Reflect.get(on, key, on);
      return typeof value === "function" ? value.bind(on) : value;
    },
  }) as unknown as PlayerView;
const gameView = () => game as unknown as GameView;
const map = () => game as unknown as GameMap;

async function start(water: number) {
  river = water;
  game = await riverGame({ river }, [
    new PlayerInfo("me", PlayerType.Human, null, "me_id"),
    new PlayerInfo("them", PlayerType.Human, null, "them_id"),
  ]);
  Object.assign(game, {
    elapsedGameSeconds: () => 1000,
    inSpawnPhase: () => false,
  });
  me = game.player("me_id");
  them = game.player("them_id");
  for (let y = 0; y < game.height(); y++) {
    for (let x = 60; x < 140 + river; x++) {
      if (game.isLand(at(x, y))) (x < AT ? me : them).conquer(at(x, y));
    }
  }
  me.addGold(1_000_000n);
  // Past the opening truce.
  vi.spyOn(game.config(), "spawnImmunityDuration").mockReturnValue(0);
}

beforeEach(() => start(6));

const aim = (tile: TileRef): BuildableUnit =>
  me
    .buildableUnits(tile, [UnitType.MilitaryBridge])
    .find((u) => u.type === UnitType.MilitaryBridge)!;
const lit = (mask: RegionMask | null, x: number, y = ROW) =>
  mask === null ||
  x < mask.x0 ||
  y < mask.y0 ||
  x >= mask.x0 + mask.w ||
  y >= mask.y0 + mask.h
    ? 0
    : mask.data[(y - mask.y0) * mask.w + x - mask.x0];

describe("where a bridge can go", () => {
  const water = () =>
    bridgeableWater(
      map(),
      me.borderTiles(),
      mayBridgeTo(gameView(), viewOf(me)),
    );

  test("the river is lit from bank to bank, the land is not", () => {
    const mask = water();
    for (let x = AT; x < AT + river; x++) expect(lit(mask, x)).toBe(1);
    expect(lit(mask, AT - 1)).toBe(0);
    expect(lit(mask, AT + river)).toBe(0);
  });

  test("it is red as long as I can't pay for one", () => {
    const shores = me.borderTiles();
    const may = mayBridgeTo(gameView(), viewOf(me));
    expect(lit(bridgeableWater(map(), shores, may, false), AT)).toBe(7);
  });

  test("not toward an ally, nor a country at peace", () => {
    game.wars().sign(me, them, game.ticks(), game.ticks() + 500);
    expect(water()).toBeNull();
    executeTicks(game, 501);
    expect(water()).not.toBeNull();
    vi.spyOn(me, "isFriendly").mockImplementation((p) => p === them);
    expect(water()).toBeNull();
  });

  test("nothing is lit over a wide sea", async () => {
    await start(BRIDGE_SPAN + 1);
    expect(water()).toBeNull();
  });
});

describe("the bridge under the cursor", () => {
  test("is drawn with the width of the front it opens", () => {
    const mask = bridgePreview(map(), aim(at(AT - 2)));
    expect(lit(mask, AT - 1)).toBe(4);
    expect(lit(mask, AT + 3)).toBe(4);
    expect(lit(mask, AT + river)).toBe(4);
    expect(lit(mask, AT + 3, ROW + 4)).toBe(6);
    expect(lit(mask, AT + 3, ROW + 5)).toBe(0);
  });

  test("is red without the gold for it, and gone far from the water", () => {
    me.removeGold(me.gold());
    expect(lit(bridgePreview(map(), aim(at(AT - 2))), AT + 3)).toBe(7);
    expect(bridgePreview(map(), aim(at(70)))).toBeNull();
    expect(bridgePreview(map(), null)).toBeNull();
  });
});

describe("in hand", () => {
  function inHand(unit: BuildableUnit, cursor: TileRef) {
    const drawn = { front: vi.fn(), regions: vi.fn(), plan: vi.fn() };
    const ui = {
      ghostStructure: UnitType.MilitaryBridge,
      upgradeMultiplier: 1,
    };
    const bus = new EventBus();
    const player = viewOf(me);
    Object.assign(game, {
      myPlayer: () =>
        new Proxy(player, {
          get: (on, key) =>
            key === "borderTiles"
              ? async () => ({ borderTiles: me.borderTiles() })
              : Reflect.get(on, key),
        }),
    });
    const controller = new BuildPreviewController(
      gameView(),
      bus,
      ui as any,
      {
        screenToWorldCoordinatesFloat: () => ({ x: 0, y: 0 }),
        worldToScreenCoordinates: () => ({ x: 0, y: 0 }),
      } as any,
      {
        updateGhostPreview: vi.fn(),
        updateNukeTrajectory: vi.fn(),
        setFrontHover: drawn.front,
        setBridgePlan: drawn.plan,
        setRegionHighlights: drawn.regions,
      } as any,
      { cursorCostLabel: () => true, snapBuildPreview: () => false } as any,
    ) as any;
    controller.init();
    controller.ghostUnit = { buildableUnit: unit };
    controller.emitGhostPreview(cursor, "none", cursor);
    return { controller, bus, ui, drawn };
  }

  test("it stands on my bank, whichever side the cursor is on", () => {
    const cursor = at(AT + river + 3);
    const { controller, drawn } = inHand(aim(cursor), cursor);
    expect(controller.lastGhostData).toMatchObject({
      tileX: AT - 1,
      snapToPlacement: true,
      canBuild: true,
      cost: BRIDGE_PRICE,
    });
    expect(lit(drawn.front.mock.lastCall![0], AT + 2)).toBe(4);
    expect(drawn.plan).toHaveBeenLastCalledWith(
      expect.objectContaining({ x: AT - 1, dy: 0, allowed: true }),
    );
    controller.clearGhostStructure();
    expect(drawn.front).toHaveBeenLastCalledWith(null);
    expect(drawn.plan).toHaveBeenLastCalledWith(null);
  });

  test("the waters go dark once it is put away", async () => {
    const { controller, ui, drawn } = inHand(aim(at(AT)), at(AT));
    controller.syncRegionHighlights();
    await vi.waitFor(() => expect(drawn.regions).toHaveBeenCalled());
    expect(lit(drawn.regions.mock.lastCall![0], AT + 2)).toBe(1);
    ui.ghostStructure = null as never;
    controller.syncRegionHighlights();
    expect(drawn.regions).toHaveBeenLastCalledWith(null);
  });

  test("its button lights them, the EMP missile's lights no region", async () => {
    const { bus, ui, drawn } = inHand(aim(at(AT)), at(AT));
    ui.ghostStructure = null as never;
    bus.emit(
      new ToggleStructureEvent([UnitType.MilitaryBridge, UnitType.OilWell]),
    );
    expect(drawn.regions).not.toHaveBeenCalled();
    bus.emit(new ToggleStructureEvent([UnitType.MilitaryBridge]));
    await vi.waitFor(() => expect(drawn.regions).toHaveBeenCalled());
  });
});

describe("why there is no bridge", () => {
  const why = (tile: TileRef) =>
    buildRefusal(gameView(), viewOf(me), aim(tile), tile);

  test("each reason has its own words", () => {
    expect(why(at(70)).key).toBe("bridge_no_bank");
    me.removeGold(me.gold());
    expect(why(at(AT)).key).toBe("gold");
    game.wars().sign(me, them, game.ticks(), game.ticks() + 500);
    expect(why(at(AT)).key).toBe("bridge_peace");
    vi.spyOn(me, "isFriendly").mockImplementation((p) => p === them);
    expect(why(at(AT)).key).toBe("ally");
  });

  test("too much water, or both banks already mine", async () => {
    for (let y = 0; y < game.height(); y++) {
      for (let x = AT + river; x < 140; x++) me.conquer(at(x, y));
    }
    expect(why(at(AT)).key).toBe("bridge_own");
    await start(BRIDGE_SPAN + 1);
    expect(why(at(AT))).toEqual({
      key: "bridge_too_wide",
      params: { range: BRIDGE_SPAN },
    });
  });
});

describe("the front across an open bridge", () => {
  test("lights on both banks, and only while it is open", () => {
    const near = () => frontTargetNear(gameView(), viewOf(me), at(AT - 3), 5);
    expect(near()).toBeNull();
    game.addExecution(
      new ConstructionExecution(me, UnitType.MilitaryBridge, at(AT)),
    );
    executeTicks(game, 20);
    expect(near()).toBeNull();
    executeTicks(game, BRIDGE_BUILD_TICKS);
    expect(near()).toBe(them.smallID());

    const segment = frontSegment(
      map(),
      me.smallID(),
      them.smallID(),
      at(AT - 3),
      false,
      10,
    );
    const mask = frontMask(map(), segment, them.smallID(), me.smallID(), 4);
    expect(lit(mask, AT - 1)).toBe(4);
    expect(lit(mask, AT + river)).toBeGreaterThan(4);
    expect(lit(mask, AT + river + 1)).toBeGreaterThan(4);
  });

  test("lights in a flood where the bridge keeps the way dry, no farther", () => {
    const lit = () => {
      const segment = frontSegment(
        map(),
        me.smallID(),
        them.smallID(),
        at(AT - 3),
        false,
        40,
      );
      return openPart(gameView(), segment, them.smallID()).map((t) =>
        game.y(t),
      );
    };
    Object.assign(game, { worldEvents: { all: () => worldEvents(game) } });
    game.addExecution(
      new ConstructionExecution(me, UnitType.MilitaryBridge, at(AT)),
    );
    executeTicks(game, 20 + BRIDGE_BUILD_TICKS);
    const all = lit();
    expect(all.length).toBeGreaterThan(0);
    rageAt(game, WorldEventKind.Flood, at(AT), 60);
    expect(lit()).toEqual(all);
    expect(closedFront(gameView(), viewOf(me), at(AT + river))).toBe(null);
    rageAt(game, WorldEventKind.Sandstorm, at(AT + river + 9), 30);
    expect(lit()).toEqual([]);
    expect(closedFront(gameView(), viewOf(me), at(AT + river))).toBe(
      "sandstorm",
    );
  });

  test("the client's map joins the banks when the bridge is open", async () => {
    const { gameMap, miniGameMap } = await riverMaps({ river });
    const view = new GameView(
      stubWorker(),
      stubConfig(),
      { nations: [], additionalNations: [], gameMap, miniGameMap } as any,
      undefined,
      "tester",
      null,
      "test-game",
      [],
    );
    const near = gameMap.ref(AT - 1, ROW);
    const far = gameMap.ref(AT + river, ROW);
    const tick = (n: number, change: Partial<UnitUpdate>) => {
      const gu = makeEmptyGu(n);
      gu.updates[GameUpdateType.Unit] = [
        makeUnitUpdate({
          id: 7,
          unitType: UnitType.MilitaryBridge,
          pos: near,
          lastPos: near,
          targetTile: far,
          ...change,
        }),
      ];
      view.update(gu);
    };
    tick(1, { underConstruction: true });
    expect(view.crossings(near)).toEqual([]);
    tick(2, { underConstruction: false });
    expect(view.crossings(near)).toEqual([far]);
    expect(view.crossings(far)).toEqual([near]);
    // And knows the land that the engine keeps out of the floods.
    expect(new Set(view.causewayTiles)).toEqual(
      bridgeCauseway(gameMap, near, far),
    );
    expect(view.isCauseway(far)).toBe(true);
    const event = { id: 1, region: 0, warnAt: 0, startAt: 0, endAt: 999 };
    const flood = { ...event, kind: WorldEventKind.Flood, tile: near };
    expect(view.isKeptDry(far)).toBe(false);
    vi.spyOn(view.worldEvents, "all").mockReturnValue([
      { ...flood, radius: 60 },
    ]);
    expect(view.isKeptDry(far)).toBe(true);
    expect(view.closedGround(far)).toBe(null);
    tick(3, { conversion: { start: 3, end: 5, emp: true } });
    expect(view.crossings(near)).toEqual([]);
    expect(view.causewayTiles).toEqual([]);
    expect(view.closedGround(far)).toBe(ClosedBy.Flood);
    // It opens again by itself, without a word from the engine.
    for (const n of [4, 5, 6]) view.update(makeEmptyGu(n));
    expect(view.crossings(near)).toEqual([far]);
    tick(7, { isActive: false });
    expect(view.crossings(near)).toEqual([]);
  });
});
