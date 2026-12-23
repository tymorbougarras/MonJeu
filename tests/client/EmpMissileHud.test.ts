import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  type BuildableUnit,
  type EmpAim,
  PlayerInfo,
  PlayerType,
  Structures,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { EMP_AIM_RADIUS, EMP_RANGE } from "@sovnation/engine-lib/game/EmpRules";
import type { Game, Player } from "@sovnation/engine/game/Game";
import { UniversalPathFinding } from "@sovnation/engine/pathfinding/PathFinder";
import { EventBus } from "@sovnation/shared/EventBus";
import { readFileSync } from "fs";
import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  BuildPreviewController,
  shouldPreserveGhostAfterBuild,
} from "../../src/client/controllers/BuildPreviewController";
import { unitTypeName } from "../../src/client/hud/BuildCategories";
import { buildRefusal } from "../../src/client/hud/Refusal";
import { highlightTypesForUnit } from "../../src/client/InputHandler";
import { buildNukeTrajectory } from "../../src/client/render/gl/utils/NukeTrajectory";
import { BuildUnitIntentEvent } from "../../src/client/Transport";
import type { GameView, PlayerView } from "../../src/client/view";
import { setup } from "../util/Setup";
import { executeTicks } from "../util/utils";

let game: Game;
let me: Player;
let them: Player;
let truce: number;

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

beforeEach(async () => {
  game = await setup("big_plains", { instantBuild: true }, [
    new PlayerInfo("me", PlayerType.Human, null, "me_id"),
    new PlayerInfo("them", PlayerType.Nation, null, "them_id"),
  ]);
  me = game.player("me_id");
  them = game.player("them_id");
  for (let x = 0; x < 200; x++) {
    for (let y = 80; y < 120; y++) {
      (x < 90 ? me : them).conquer(game.ref(x, y));
    }
  }
  me.addGold(1_000_000n);
  truce = 0;
  Object.assign(game, {
    elapsedGameSeconds: () => 1000,
    inSpawnPhase: () => false,
  });
  vi.spyOn(game.config(), "spawnImmunityDuration").mockImplementation(
    () => truce,
  );
});

const place = (p: Player, type: UnitType, x: number) =>
  p.buildUnit(type as UnitType.Farm, game.ref(x, 100), {});
const aim = (tile: TileRef): BuildableUnit =>
  me
    .buildableUnits(tile, [UnitType.EmpMissile])
    .find((u) => u.type === UnitType.EmpMissile)!;

describe("why no EMP missile leaves", () => {
  const why = (tile: TileRef) =>
    buildRefusal(game as unknown as GameView, viewOf(me), aim(tile), tile);

  test("each reason has its own words", () => {
    const spot = game.ref(120, 100);
    expect(why(spot).key).toBe("emp_no_target");

    const farm = place(them, UnitType.Farm, 120);
    expect(why(spot).key).toBe("emp_no_launcher");

    place(me, UnitType.Farm, 0);
    expect(why(spot)).toEqual({
      key: "emp_too_far",
      params: { range: EMP_RANGE },
    });

    const near = place(me, UnitType.Farm, 80);
    expect(aim(spot).canBuild).toBe(near.tile());

    near.noteEmpFired();
    executeTicks(game, 10);
    expect(why(spot)).toEqual({
      key: "emp_reloading",
      params: { seconds: 59 },
    });

    farm.disable(20);
    expect(why(spot).key).toBe("emp_off");
    executeTicks(game, 21);
    expect(why(spot).key).toBe("emp_sheltered");
    expect(why(spot).params?.time).toBeDefined();
  });

  test("an ally, a country at peace, the truce, the gold", () => {
    const spot = place(them, UnitType.Farm, 120).tile();
    place(me, UnitType.Farm, 80);
    me.removeGold(me.gold());
    expect(why(spot).key).toBe("gold");
    me.addGold(1_000_000n);

    game.wars().sign(me, them, game.ticks(), game.ticks() + 1230);
    expect(why(spot)).toEqual({ key: "at_peace", params: { time: "2:03" } });

    truce = 20_000;
    expect(why(spot).key).toBe("truce");
  });

  test("a silo that is off is not a missing silo", () => {
    const tile = place(them, UnitType.Farm, 120).tile();
    const silo = place(me, UnitType.MissileSilo, 60);
    const seen = {
      ...silo,
      isUnderConstruction: () => true,
      isConverting: () => true,
    };
    const unit = { type: UnitType.AtomBomb, canBuild: false } as BuildableUnit;
    const told = (secondsOff: number) =>
      buildRefusal(
        game as unknown as GameView,
        {
          units: (type: UnitType) =>
            type === UnitType.MissileSilo
              ? [{ ...seen, secondsOff: () => secondsOff }]
              : [],
        } as unknown as PlayerView,
        unit,
        tile,
      );
    expect(told(12)).toEqual({
      key: "building_off",
      params: { unit: "unit_type.missile_silo", seconds: 12 },
    });
    expect(told(0).key).toBe("no_silo");
  });
});

describe("aiming it", () => {
  const W = 200;
  const target = 100 * W + 120;

  function aiming(emp: EmpAim, canBuild: TileRef | false) {
    const emitted: unknown[] = [];
    const bus = new EventBus();
    vi.spyOn(bus, "emit").mockImplementation((e) => void emitted.push(e));
    const draw = { ghost: vi.fn(), arc: vi.fn() };
    const victim = { isPlayer: () => true, isFriendly: () => false };
    const launcher = {
      type: () => UnitType.City,
      tile: () => 100 * W + 5,
      isActive: () => true,
      isUnderConstruction: () => false,
    };
    const post = {
      type: () => UnitType.DefensePost,
      tile: () => 100 * W + 115,
      owner: () => victim,
      isUnderConstruction: () => false,
    };
    const view = {
      x: (t: number) => t % W,
      y: (t: number) => Math.floor(t / W),
      ref: (x: number, y: number) => y * W + x,
      width: () => W,
      height: () => W,
      isValidCoord: () => true,
      isImpassable: () => false,
      owner: () => victim,
      units: () => [post],
      euclideanDistSquared: (a: number, b: number) =>
        ((a % W) - (b % W)) ** 2 + (Math.floor(a / W) - Math.floor(b / W)) ** 2,
      config: () => ({ defensePostRange: () => 30, samRange: () => 70 }),
      myPlayer: () => ({
        smallID: () => 1,
        isAlive: () => true,
        gold: () => 1_000_000n,
        isFriendly: () => false,
        units: () => [launcher],
      }),
    };
    const controller = new BuildPreviewController(
      view as any,
      bus,
      { ghostStructure: UnitType.EmpMissile, upgradeMultiplier: 5 } as any,
      {
        screenToWorldCoordinatesFloat: () => ({ x: 128, y: 104 }),
        worldToScreenCoordinates: () => ({ x: 128, y: 104 }),
      } as any,
      { updateGhostPreview: draw.ghost, updateNukeTrajectory: draw.arc } as any,
      { cursorCostLabel: () => true, snapBuildPreview: () => false } as any,
    ) as any;
    controller.ghostUnit = {
      buildableUnit: {
        type: UnitType.EmpMissile,
        canBuild,
        canUpgrade: false,
        cost: 50_000n,
        overlappingRailroads: [],
        ghostRailPaths: [],
        emp,
      },
    };
    const cursor = 104 * W + 128;
    controller.emitGhostPreview(cursor, "none", cursor);
    return { controller, emitted, draw, cursor };
  }

  test("its cross jumps to the building it would hit, one at a time", () => {
    const { controller } = aiming(
      { target, block: null, until: 0 },
      100 * W + 60,
    );
    const ghost = controller.lastGhostData;
    expect([ghost.tileX, ghost.tileY]).toEqual([120, 100]);
    expect(ghost.snapToPlacement).toBe(true);
    expect(ghost).toMatchObject({ canBuild: true, cost: 50_000 });
    expect(ghost.multiplier).toBe(1);
  });

  test("its arc goes from the building that fires to the one it hits", () => {
    const { controller, draw } = aiming(
      { target, block: null, until: 0 },
      100 * W + 60,
    );
    controller.cursorLoop();
    const arc = draw.arc.mock.lastCall![0];
    expect([arc.p0x, arc.p0y, arc.p3x, arc.p3y]).toEqual([60, 100, 120, 100]);
    // A tenth of a nuke's height, and the post on its way shows as a threat.
    expect(arc.p1y).toBeCloseTo(90);
    expect(arc.tSamIntercept).toBeLessThan(1);
  });

  test("nothing in reach of the cursor: the circle it looks in", () => {
    const { controller, draw } = aiming(
      { target: null, block: "no_target", until: 0 },
      false,
    );
    const ghost = controller.lastGhostData;
    expect([ghost.tileX, ghost.tileY]).toEqual([128, 104]);
    expect(ghost).toMatchObject({
      snapToPlacement: false,
      canBuild: false,
      rangeRadius: EMP_AIM_RADIUS,
    });
    expect(draw.arc).toHaveBeenLastCalledWith(null);
  });

  test("too far: the circle my nearest building reaches", () => {
    const { controller } = aiming(
      { target, block: "too_far", until: 0 },
      false,
    );
    expect(controller.lastGhostData).toMatchObject({
      rangeRadius: EMP_RANGE,
      radiusTileX: 5,
      radiusTileY: 100,
      canBuild: false,
    });
  });

  test("it is fired at the building itself, and stays in hand", () => {
    const { controller, emitted, cursor } = aiming(
      { target, block: null, until: 0 },
      100 * W + 60,
    );
    controller.userSettings.nukeAllianceSafetyDuration = () => 0;
    controller.createStructure(cursor, false);
    expect(emitted).toEqual([
      new BuildUnitIntentEvent(UnitType.EmpMissile, target),
    ]);
    expect(controller.ghostUnit).not.toBeNull();
    expect(shouldPreserveGhostAfterBuild(UnitType.EmpMissile)).toBe(true);
  });
});

test("the arc drawn is the way it flies", () => {
  const from = game.ref(40, 100);
  const to = game.ref(130, 95);
  const flown = UniversalPathFinding.Parabola(game, {
    increment: 2,
    arcShare: 1 / 6,
  }).findPath(from, to)!;
  const a = buildNukeTrajectory(
    40,
    100,
    130,
    95,
    game.height(),
    true,
    [],
    1 / 6,
  );
  const at = (t: number, p: "x" | "y") => {
    const s = 1 - t;
    return (
      s ** 3 * a[`p0${p}`] +
      3 * s * s * t * a[`p1${p}`] +
      3 * s * t * t * a[`p2${p}`] +
      t ** 3 * a[`p3${p}`]
    );
  };
  for (const tile of flown) {
    let least = Infinity;
    for (let t = 0; t <= 1; t += 0.005) {
      least = Math.min(
        least,
        Math.hypot(at(t, "x") - game.x(tile), at(t, "y") - game.y(tile)),
      );
    }
    expect(least).toBeLessThan(1.5);
  }
});

test("every building has a name on screen, in both languages", () => {
  expect(highlightTypesForUnit(UnitType.EmpMissile)).toEqual(Structures.types);
  for (const lang of ["en", "fr"]) {
    const texts = JSON.parse(
      readFileSync(`resources/lang/${lang}.json`, "utf8"),
    );
    for (const type of Structures.types) {
      // As the engine words it (EmpMissileExecution.report).
      const key = type.toLowerCase().replace(/ /g, "_");
      expect(texts.unit_type[key], `${lang} ${type}`).toBeDefined();
      expect(unitTypeName(type)).toBe(`unit_type.${key}`);
    }
    for (const name of ["hit", "hit_city", "landed", "shot_down"]) {
      expect(texts.events_display[`emp_missile_${name}`], lang).toBeDefined();
    }
  }
});
