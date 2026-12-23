import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  Difficulty,
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { CARRIER_AIR_ZONE } from "@sovnation/engine-lib/game/Balance";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { NationEmojiBehavior } from "@sovnation/engine/execution/nation/NationEmojiBehavior";
import { NationWarshipBehavior } from "@sovnation/engine/execution/nation/NationWarshipBehavior";
import { WarshipExecution } from "@sovnation/engine/execution/WarshipExecution";
import { Game, Player, Unit } from "@sovnation/engine/game/Game";
import { setup } from "./util/Setup";
import { declareWar, executeTicks } from "./util/utils";

/**
 * SovNation: an enemy carrier sinks lone warships from beyond their guns, so
 * Hard nations answer one that covers their waters: a submarine if they can
 * afford it, else a pack that gathers before it strikes, and meanwhile their
 * lone ships leave its air zone.
 */
let game: Game;
let nation: Player;
let enemy: Player;

function behavior(seed = 7): NationWarshipBehavior {
  const random = new PseudoRandom(seed);
  return new NationWarshipBehavior(
    random,
    game,
    nation,
    new NationEmojiBehavior(random, game, nation),
  );
}

async function start(
  map: string,
  gold: boolean,
  difficulty: Difficulty = Difficulty.Hard,
) {
  game = await setup(map, {
    infiniteGold: gold,
    instantBuild: true,
    difficulty,
  });
  game.addPlayer(
    new PlayerInfo("nation", PlayerType.Nation, null, "nation_id"),
  );
  game.addPlayer(new PlayerInfo("enemy", PlayerType.Human, null, "enemy_id"));
  nation = game.player("nation_id");
  enemy = game.player("enemy_id");
  declareWar(game, enemy, nation);
}

/** Land for both, so both are alive. */
function giveLand() {
  let k = 0;
  const total = game.width() * game.height();
  for (let i = 0; i < total && k < 40; i += 997) {
    if (game.isLand(i) && !game.hasOwner(i)) {
      (k % 2 === 0 ? nation : enemy).conquer(i);
      k++;
    }
  }
}

function dist(a: TileRef, b: TileRef): number {
  return Math.sqrt(game.euclideanDistSquared(a, b));
}

/** Open water on the world test map spans x 520..840 along y = 340. */
const Y = 340;

function warshipAt(x: number, y = Y): Unit {
  const tile = game.ref(x, y);
  expect(game.isWater(tile)).toBe(true);
  const w = nation.buildUnit(UnitType.Warship, tile, { patrolTile: tile });
  game.addExecution(new WarshipExecution(w));
  return w;
}

function enemyCarrierAt(x: number, y = Y): Unit {
  // No execution: it stays put and launches no fighters.
  return enemy.buildUnit(UnitType.AircraftCarrier, game.ref(x, y), {
    patrolTile: game.ref(x, y),
  });
}

describe("nations answer an enemy carrier", () => {
  test("one submarine is not enough: with a second one, both go after it", async () => {
    await start("half_land_half_ocean", true);
    // Land is x <= 7, water x >= 8.
    for (let y = 0; y < 8; y++) nation.conquer(game.ref(0, y));
    for (let y = 8; y < 16; y++) enemy.conquer(game.ref(0, y));
    nation.buildUnit(UnitType.Port, game.ref(7, 4), {});
    nation.addGold(100_000_000n);
    const carrier = enemyCarrierAt(13, 10);
    executeTicks(game, 2);

    behavior().answerCarriers();
    executeTicks(game, 3);
    expect(nation.units(UnitType.Submarine)).toHaveLength(0);

    // It has one: it buys the other.
    nation.buildUnit(UnitType.Submarine, game.ref(9, 2), {
      patrolTile: game.ref(9, 2),
    });
    behavior().answerCarriers();
    executeTicks(game, 3);
    const subs = nation.units(UnitType.Submarine);
    expect(subs).toHaveLength(2);
    for (const sub of subs) {
      expect(dist(sub.warshipState().patrolTile!, carrier.tile())).toBeLessThan(
        12,
      );
    }
    behavior().answerCarriers();
    executeTicks(game, 3);
    expect(nation.units(UnitType.Submarine)).toHaveLength(2);
  });

  test("a lone warship under its fighters sails out of the air zone", async () => {
    await start("world", false);
    giveLand();
    const carrier = enemyCarrierAt(780);
    const lone = warshipAt(680);

    behavior().answerCarriers();

    const station = lone.warshipState().patrolTile!;
    expect(dist(station, carrier.tile())).toBeGreaterThan(CARRIER_AIR_ZONE);
    // Straight away from the carrier, not past it.
    expect(game.x(station)).toBeLessThan(game.x(lone.tile()));
  });

  test("Medium and Easy nations pull their ships out too", async () => {
    for (const difficulty of [Difficulty.Medium, Difficulty.Easy]) {
      await start("half_land_half_ocean", true, difficulty);
      for (let y = 0; y < 8; y++) nation.conquer(game.ref(0, y));
      for (let y = 8; y < 16; y++) enemy.conquer(game.ref(0, y));
      nation.buildUnit(UnitType.Port, game.ref(7, 4), {});
      nation.addGold(100_000_000n);
      const tile = game.ref(10, 2);
      const lone = nation.buildUnit(UnitType.Warship, tile, {
        patrolTile: tile,
      });
      enemyCarrierAt(13, 10);
      executeTicks(game, 2);

      behavior().answerCarriers();
      executeTicks(game, 3);

      expect(nation.units(UnitType.Submarine)).toHaveLength(0);
      expect(lone.warshipState().patrolTile).not.toBe(tile);
    }
  });

  test("a scattered pack gathers out of reach, then strikes as one", async () => {
    await start("world", false);
    giveLand();
    const carrier = enemyCarrierAt(780);
    const pack = [
      warshipAt(680),
      warshipAt(630, 330),
      warshipAt(600, 350),
      warshipAt(580, 335),
      warshipAt(560, 345),
      warshipAt(640, 345),
      warshipAt(610, 335),
      warshipAt(590, 345),
      warshipAt(575, 350),
      warshipAt(565, 335),
    ];
    const rearmost = pack[4].tile();

    // Spread from 100 to 220 tiles away: they gather around the rearmost.
    behavior().answerCarriers();
    executeTicks(game, 1);
    for (const w of pack) {
      expect(dist(w.warshipState().patrolTile!, rearmost)).toBeLessThan(40);
    }

    // Gathered at about the same distance: all sent at the carrier at once.
    for (const [i, w] of pack.entries()) {
      w.move(game.ref(570 + (i % 3) * 8, Y - 10 + i * 2));
    }
    behavior().answerCarriers();
    executeTicks(game, 1);
    for (const w of pack) {
      expect(dist(w.warshipState().patrolTile!, carrier.tile())).toBeLessThan(
        40,
      );
    }
  });

  test("no lone warship is sent to avenge a capture under an enemy carrier", async () => {
    await start("half_land_half_ocean", true);
    for (let y = 0; y < 8; y++) nation.conquer(game.ref(0, y));
    for (let y = 8; y < 16; y++) enemy.conquer(game.ref(0, y));
    nation.buildUnit(UnitType.Port, game.ref(7, 4), {});
    nation.addGold(100_000_000n);
    executeTicks(game, 2);
    const retaliate = (seed: number) =>
      // Private on purpose: the retaliation path every trigger goes through.
      (
        behavior(seed) as unknown as {
          maybeRetaliateWithWarship(
            tile: TileRef,
            enemy: Player,
            reason: string,
          ): void;
        }
      ).maybeRetaliateWithWarship(game.ref(12, 6), enemy, "trade");

    // Without a carrier, Hard retaliates half of the time.
    for (let seed = 0; seed < 10; seed++) retaliate(seed);
    executeTicks(game, 3);
    expect(nation.units(UnitType.Warship).length).toBeGreaterThan(0);
    for (const w of nation.units(UnitType.Warship)) w.delete(false);
    executeTicks(game, 1);

    // Under its fighters, never.
    enemyCarrierAt(13, 10);
    for (let seed = 0; seed < 10; seed++) retaliate(seed);
    executeTicks(game, 3);
    expect(nation.units(UnitType.Warship)).toHaveLength(0);
  });
});
