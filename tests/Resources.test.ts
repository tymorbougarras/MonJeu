import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { GameMapType } from "@sovnation/engine-api/game/Maps.gen";
import {
  fullResourceRegions,
  inArea,
  RESOURCE_TYPES,
  boxMeetsRegion,
  resourceAreaAt,
  resourceRegionAt,
  RESOURCES,
  THUMB_H,
  THUMB_W,
  resourceRegionTiles,
} from "@sovnation/engine-lib/game/Resources";
import { ResourceSiteExecution } from "@sovnation/engine/execution/ResourceSiteExecution";
import { Game, Player } from "@sovnation/engine/game/Game";
import { setup } from "./util/Setup";
import { executeTicks } from "./util/utils";

/**
 * Regional resources, on big_plains (200×200, all land) played as the Earth
 * map, so the regions scale onto it.
 */
let game: Game;
let me: Player;

const GULF = RESOURCES[UnitType.OilWell].regions[0];

function gulfCentre(): { x: number; y: number } {
  const [x0, y0, x1, y1] = resourceRegionTiles(game, GULF);
  return { x: Math.floor((x0 + x1) / 2), y: Math.floor((y0 + y1) / 2) };
}

describe("regional resources", () => {
  beforeEach(async () => {
    game = await setup(
      "big_plains",
      {
        gameMap: GameMapType.World4000,
        infiniteGold: true,
        instantBuild: true,
      },
      [new PlayerInfo("me", PlayerType.Human, null, "me_id")],
    );
    me = game.player("me_id");
    for (let x = 0; x < 200; x++) {
      for (let y = 0; y < 200; y++) me.conquer(game.ref(x, y));
    }
    executeTicks(game, 5);
  });

  test("a site stands only in a region known for it", () => {
    const { x, y } = gulfCentre();
    expect(me.canBuild(UnitType.OilWell, game.ref(x, y))).not.toBe(false);
    // The middle of the Pacific has no oil.
    expect(me.canBuild(UnitType.OilWell, game.ref(5, 100))).toBe(false);
    // big_plains has no shore: no fishery anywhere.
    expect(me.canBuild(UnitType.Fishery, game.ref(x, y))).toBe(false);
  });

  test("a region holds a capped number of sites", () => {
    // The scaled-down region is too small for structures 15 tiles apart.
    vi.spyOn(game.config(), "structureMinDist").mockReturnValue(2);
    const [x0, y0, x1, y1] = resourceRegionTiles(game, GULF);
    for (let x = x0; x < x1; x += 2) {
      for (let y = y0; y < y1; y += 2) {
        const tile = me.canBuild(UnitType.OilWell, game.ref(x, y));
        if (tile === false) continue;
        me.buildUnit(UnitType.OilWell, tile, {});
      }
    }
    // The search around a tile can also reach a neighbouring region.
    const inGulf = game
      .units(UnitType.OilWell)
      .filter(
        (u) => resourceRegionAt(game, UnitType.OilWell, u.tile(), true) === 0,
      );
    expect(inGulf).toHaveLength(GULF.cap);
    const wells = game.units(UnitType.OilWell);
    const full = fullResourceRegions(game, UnitType.OilWell, wells, true);
    expect(full.has(0)).toBe(true);
    expect(
      fullResourceRegions(game, UnitType.OilWell, inGulf.slice(1), true).size,
    ).toBe(0);
  });

  test("the box test in front of the outlines changes no answer", () => {
    for (const type of RESOURCE_TYPES) {
      const { regions } = RESOURCES[type];
      for (let x = 0; x < 200; x += 3) {
        for (let y = 0; y < 200; y += 3) {
          const [tx, ty] = [(x * THUMB_W) / 200, (y * THUMB_H) / 200];
          expect(resourceAreaAt(game, type, game.ref(x, y))).toBe(
            regions.findIndex((r) => inArea(r.area, tx, ty)),
          );
        }
      }
    }
  });

  test("a box that meets no region with room holds no tile of one", () => {
    for (const type of RESOURCE_TYPES) {
      const { regions } = RESOURCES[type];
      const full = new Set([0]);
      const met = { open: 0, shut: 0 };
      for (let x = 0; x < 200; x += 20) {
        for (let y = 0; y < 200; y += 20) {
          const box = { minX: x, minY: y, maxX: x + 19, maxY: y + 19 };
          const areas = new Set<number>();
          for (let i = 0; i < 400; i++) {
            const tile = game.ref(x + (i % 20), y + Math.floor(i / 20));
            areas.add(resourceAreaAt(game, type, tile));
          }
          areas.delete(-1);
          const meets = boxMeetsRegion(game, type, box, new Set());
          if (areas.size > 0) expect(meets).toBe(true);
          met[meets ? "open" : "shut"]++;
          areas.delete(0);
          if (areas.size > 0) {
            expect(boxMeetsRegion(game, type, box, full)).toBe(true);
          }
        }
      }
      // It does leave most of the world out.
      expect(met.open).toBeGreaterThan(0);
      expect(met.shut).toBeGreaterThan(met.open);
      const all = new Set(regions.map((_, i) => i));
      const world = { minX: 0, minY: 0, maxX: 199, maxY: 199 };
      expect(boxMeetsRegion(game, type, world, all)).toBe(false);
    }
  });

  test("a finished site pays gold every tick", () => {
    const { x, y } = gulfCentre();
    const base = game.config().goldAdditionRate(me);
    const tile = me.canBuild(UnitType.OilWell, game.ref(x, y));
    expect(tile).not.toBe(false);
    const well = me.buildUnit(UnitType.OilWell, tile as number, {});
    game.addExecution(new ResourceSiteExecution(well));
    expect(game.config().goldAdditionRate(me)).toBeGreaterThan(base);
  });

  test("there are no regions on other maps", () => {
    const tile = game.ref(gulfCentre().x, gulfCentre().y);
    expect(
      resourceRegionAt(game, UnitType.OilWell, tile, /* hasRegions */ false),
    ).toBe(-1);
  });
});
