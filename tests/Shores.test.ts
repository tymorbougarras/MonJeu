import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { PlayerInfo, PlayerType } from "@sovnation/engine-api/game/GameTypes";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import type { Game, Player } from "@sovnation/engine/game/Game";
import {
  shoresByWater,
  shoresOf,
  shoresTowards,
} from "@sovnation/engine/game/Shores";
import { PathFinding } from "@sovnation/engine/pathfinding/PathFinder";
import { SpatialQuery } from "@sovnation/engine/pathfinding/spatial/SpatialQuery";
import { setup } from "./util/Setup";

/** SovNation: a country's shores are read once, and known again by the searches. */
let game: Game;
let me: Player;

function take(x0: number, y0: number, size: number) {
  for (let x = x0; x < x0 + size; x++) {
    for (let y = y0; y < y0 + size; y++) {
      const t = game.ref(x, y);
      if (game.isLand(t)) me.conquer(t);
    }
  }
}

/** Read tile by tile, as it used to be. */
function walked(sea?: number | null): TileRef[] {
  return [...me.borderTiles()].filter(
    (t) =>
      game.isShore(t) &&
      (sea === undefined || game.getWaterComponent(t) === sea),
  );
}

beforeEach(async () => {
  game = await setup("world", { instantBuild: true }, [
    new PlayerInfo("me", PlayerType.Human, null, "me_id"),
  ]);
  me = game.player("me_id");
  take(500, 340, 60);
});

/** Shores nobody holds, far and near. */
function coasts(count: number): TileRef[] {
  const random = new PseudoRandom(3);
  const found: TileRef[] = [];
  while (found.length < count) {
    const t = random.nextInt(0, game.width() * game.height());
    if (game.isShore(t) && !game.hasOwner(t)) found.push(t);
  }
  return found;
}

test("they are those of its border, all of them or on one water", () => {
  expect(walked().length).toBeGreaterThan(50);
  expect(shoresOf(game, me)).toEqual(walked());
  const waters = shoresByWater(game, me);
  expect(waters.size).toBeGreaterThan(0);
  for (const [sea, there] of waters) expect(there).toEqual(walked(sea));
  for (const coast of coasts(20)) {
    expect(shoresTowards(game, me, coast)).toEqual(
      walked(game.getWaterComponent(coast)),
    );
  }
});

test("the same list while nothing moves, a new one once land did", () => {
  const all = shoresOf(game, me);
  const waters = shoresByWater(game, me);
  expect(shoresOf(game, me)).toBe(all);
  expect(shoresByWater(game, me)).toBe(waters);

  const before = [...all];
  for (const coast of coasts(3)) me.conquer(coast);
  expect(shoresOf(game, me)).not.toBe(all);
  expect(shoresOf(game, me)).toEqual(walked());
  expect(all).toEqual(before);
  for (const [sea, there] of shoresByWater(game, me)) {
    expect(there).toEqual(walked(sea));
  }
});

test("a search finds the same from a list it knows as from a new one", () => {
  const all = shoresOf(game, me) as TileRef[];
  let found = 0;
  const search = () => {
    for (const coast of coasts(25)) {
      const again = PathFinding.Water(game).findPath(all, coast);
      expect(again).toEqual(PathFinding.Water(game).findPath([...all], coast));
      if (again !== null) found++;
    }
  };
  search();
  expect(found).toBeGreaterThan(5);
});

test("the shore a boat leaves from follows the land that changes hands", () => {
  const there = coasts(12);
  const launches = () =>
    there.map((t) => new SpatialQuery(game).closestShoreByWater(me, t));
  const first = launches();
  expect(first.some((t) => t !== null)).toBe(true);
  const gone = first.find((t) => t !== null)!;
  me.relinquish(gone);
  for (const [i, launch] of launches().entries()) {
    expect(launch).not.toBe(gone);
    if (launch !== null) expect(me.borderTiles().has(launch)).toBe(true);
    expect(launch === null).toBe(first[i] === null);
  }
});
