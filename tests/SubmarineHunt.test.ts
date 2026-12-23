import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { WARSHIP_SONAR_RANGE } from "@sovnation/engine-lib/game/Balance";
import { MoveWarshipExecution } from "@sovnation/engine/execution/MoveWarshipExecution";
import { SubmarineExecution } from "@sovnation/engine/execution/SubmarineExecution";
import { WarshipExecution } from "@sovnation/engine/execution/WarshipExecution";
import { Game, Player, Unit } from "@sovnation/engine/game/Game";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { setup } from "./util/Setup";
import { roundTrip } from "./util/Snapshot";
import { declareWar, executeTicks } from "./util/utils";

/**
 * SovNation: a submarine that fires from further than it is heard, keeps out
 * of the way of what would sink it, and mends.
 */
let game: Game;
let me: Player;
let them: Player;

const CX = 720;
const CY = 340;
const at = (dx: number, dy = 0): TileRef => game.ref(CX + dx, CY + dy);

beforeEach(async () => {
  game = await setup("world", { infiniteGold: true, instantBuild: true }, [
    new PlayerInfo("me", PlayerType.Human, null, "me_id"),
    new PlayerInfo("them", PlayerType.Human, null, "them_id"),
  ]);
  me = game.player("me_id");
  them = game.player("them_id");
  let k = 0;
  for (let i = 0; i < game.width() * game.height() && k < 40; i += 997) {
    if (game.isLand(i) && !game.hasOwner(i)) [me, them][k++ % 2].conquer(i);
  }
  declareWar(game, me, them);
});

function submarine(p: Player, tile: TileRef): Unit {
  const u = p.buildUnit(UnitType.Submarine, tile, { patrolTile: tile });
  u.setTargetable(false);
  game.addExecution(new SubmarineExecution(u));
  return u;
}

function warship(p: Player, tile: TileRef, moves = true): Unit {
  const u = p.buildUnit(UnitType.Warship, tile, { patrolTile: tile });
  if (moves) game.addExecution(new WarshipExecution(u));
  return u;
}

const near = (u: Unit, tile: TileRef, d = 12) =>
  game.euclideanDistSquared(u.tile(), tile) <= d * d;

function runUntil(max: number, done: () => boolean): number {
  for (let t = 0; t < max; t++) {
    if (done()) return t;
    game.executeNextTick();
  }
  return max;
}

describe("a submarine on the hunt", () => {
  test("sinks a warship that sails alone, and lives", () => {
    const sub = submarine(me, at(0));
    const foe = warship(them, at(45));
    expect(runUntil(1500, () => !foe.isActive())).toBeLessThan(1500);
    expect(sub.isActive()).toBe(true);
  });

  test("leaves a pack alone, out of its hearing", () => {
    const sub = submarine(me, at(0));
    const pack = [-10, 0, 10].map((y) => warship(them, at(55, y)));
    executeTicks(game, 600);
    expect(sub.isActive()).toBe(true);
    expect(pack.every((w) => w.isActive())).toBe(true);
    for (const w of pack) {
      expect(game.euclideanDistSquared(sub.tile(), w.tile())).toBeGreaterThan(
        WARSHIP_SONAR_RANGE ** 2,
      );
    }
  });

  test("touches the merchants of a country at war only", () => {
    game.wars()["wars"].clear();
    submarine(me, at(0));
    const port = them.buildUnit(UnitType.Port, [...them.tiles()][0], {});
    const merchant = them.buildUnit(UnitType.TradeShip, at(20), {
      targetUnit: port,
    });
    executeTicks(game, 60);
    expect(merchant.isActive()).toBe(true);
    declareWar(game, me, them);
    executeTicks(game, 60);
    expect(merchant.isActive()).toBe(false);
  });
});

describe("a submarine sent somewhere", () => {
  test("goes round a warship on its way, unheard", () => {
    const sub = submarine(me, at(-60));
    warship(them, at(0, 3), false);
    game.addExecution(new MoveWarshipExecution(me, [sub.id()], at(60)));
    let heard = 0;
    const ticks = runUntil(200, () => {
      if (sub.isTargetable()) heard++;
      return near(sub, at(60), 5);
    });
    expect(ticks).toBeLessThan(150);
    expect(heard).toBe(0);
  });

  test("goes straight at a spot beside a warship", () => {
    const sub = submarine(me, at(-60));
    warship(them, at(60, 10), false);
    game.addExecution(new MoveWarshipExecution(me, [sub.id()], at(60)));
    expect(runUntil(200, () => near(sub, at(60), 5))).toBeLessThan(100);
  });

  test("its way round is part of a saved game", async () => {
    const sub = submarine(me, at(-60));
    warship(them, at(0, 3), false);
    game.addExecution(new MoveWarshipExecution(me, [sub.id()], at(60)));
    executeTicks(game, 22);
    const { bytes, again, restored } = await roundTrip(game, "world");
    expect(again).toEqual(bytes);
    executeTicks(game, 30);
    executeTicks(restored, 30);
    expect(restored.player("me_id").units(UnitType.Submarine)[0].tile()).toBe(
      sub.tile(),
    );
  });
});

describe("a submarine that is hurt", () => {
  test("goes home, mends, and comes back to its post", () => {
    me.buildUnit(UnitType.Port, game.ref(CX - 200, CY), {});
    const sub = submarine(me, at(0));
    executeTicks(game, 2);
    sub.modifyHealth(150 - sub.health());
    runUntil(300, () => sub.warshipState().state === "retreating");
    expect(sub.warshipState().state).toBe("retreating");
    runUntil(900, () => near(sub, at(0), 5) && sub.health() > 700);
    expect(near(sub, at(0), 5)).toBe(true);
    expect(sub.health()).toBeGreaterThan(700);
  });

  test("its owner is told who hears it, once", () => {
    const said = vi.spyOn(game, "displayMessage");
    submarine(me, at(0));
    warship(them, at(4), false);
    warship(them, at(4, 5), false);
    warship(them, at(4, -5), false);
    executeTicks(game, 100);
    expect(
      said.mock.calls.filter(
        ([key]) => key === "events_display.submarine_heard",
      ),
    ).toHaveLength(1);
  });
});
