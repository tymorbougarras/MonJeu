import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  Difficulty,
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  EMP_PRICE,
  EMP_RELOAD_TICKS,
} from "@sovnation/engine-lib/game/EmpRules";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import {
  EMP_TUNING,
  NationEmp,
} from "@sovnation/engine/execution/nation/NationEmp";
import { isTrajectoryInterceptableBySam } from "@sovnation/engine/execution/nation/NationNukePlanning";
import { NationStrikeBehavior } from "@sovnation/engine/execution/nation/NationStrikeBehavior";
import { EmpMissileExecution } from "@sovnation/engine/execution/strike/EmpMissileExecution";
import { empsInFlightAt } from "@sovnation/engine/execution/strike/EmpShot";
import { Game, Player, Unit } from "@sovnation/engine/game/Game";
import { setup } from "./util/Setup";
import { executeTicks } from "./util/utils";

/**
 * SovNation: nations open their attacks, bombs and landings with EMP
 * missiles, at every difficulty. On an open plain, `nation` holds the west
 * and `them` (a person or another nation) the east, up to x = 100.
 */
const ALL = [
  Difficulty.Easy,
  Difficulty.Medium,
  Difficulty.Hard,
  Difficulty.Impossible,
];
let game: Game;
let nation: Player;
let them: Player;

const at = (x: number, y: number): TileRef => game.ref(x, y);

function build(p: Player, type: UnitType, x: number, y: number): Unit {
  return p.buildUnit(type as UnitType.City, at(x, y), {}, true);
}

async function start(
  difficulty: Difficulty,
  victim: PlayerType = PlayerType.Nation,
) {
  game = await setup("big_plains", { instantBuild: true, difficulty }, [
    new PlayerInfo("nation", PlayerType.Nation, null, "nation_id"),
    new PlayerInfo("them", victim, null, "them_id"),
  ]);
  nation = game.player("nation_id");
  them = game.player("them_id");
  for (let x = 0; x < 200; x++) {
    for (let y = 0; y < 200; y++) {
      if (game.isLand(at(x, y))) (x < 100 ? nation : them).conquer(at(x, y));
    }
  }
  nation.addTroops(100_000);
  them.addTroops(100_000);
  nation.addGold(10_000_000n);
  // Four launchers, far enough from each other.
  for (const y of [60, 90, 110, 140]) build(nation, UnitType.City, 85, y);
  executeTicks(game, 1);
}

const emp = (seed = 7) =>
  new NationEmp(new PseudoRandom(seed), game, nation, null);

/** Attacks until a missile leaves, or gives up. Returns those in the air. */
function attackUntilOneLeaves(times = 40, troops = 60_000): Unit[] {
  const mind = emp();
  for (let i = 0; i < times; i++) {
    mind.openAttack({ target: them, troops });
    executeTicks(game, 2);
    const missiles = nation.units(UnitType.EmpMissile);
    if (missiles.length > 0) return missiles;
  }
  return [];
}

describe.each(ALL)("nations on %s", (difficulty) => {
  test("open an attack by switching a city off", async () => {
    await start(difficulty);
    const city = build(them, UnitType.City, 115, 100);
    const missiles = attackUntilOneLeaves();
    expect(missiles).toHaveLength(1);
    expect(missiles[0].targetUnit()).toBe(city);
    executeTicks(game, 40);
    expect(city.isDisabled()).toBe(true);
  });

  test("not for a nibble, a walkover, a tribe, or without the gold", async () => {
    await start(difficulty);
    build(them, UnitType.City, 115, 100);
    expect(attackUntilOneLeaves(40, 5_000)).toHaveLength(0);
    expect(attackUntilOneLeaves(40, 500_000)).toHaveLength(0);
    nation.removeGold(nation.gold() - BigInt(EMP_PRICE - 1));
    expect(attackUntilOneLeaves()).toHaveLength(0);
    await start(difficulty, PlayerType.Bot);
    build(them, UnitType.City, 115, 100);
    expect(attackUntilOneLeaves()).toHaveLength(0);
  });

  test("never more in the air at a person than the difficulty allows", async () => {
    await start(difficulty, PlayerType.Human);
    for (const y of [40, 70, 100, 130, 160]) {
      build(them, UnitType.City, 170, y);
      build(them, UnitType.Farm, 175, y);
    }
    const most = EMP_TUNING[difficulty].atPerson;
    // Whoever orders them, on whatever tick: the launch itself counts.
    for (const y of [70, 100, 130, 160]) {
      game.addExecution(new EmpMissileExecution(nation, at(170, y), most));
    }
    executeTicks(game, 3);
    expect(empsInFlightAt(game, them)).toBeLessThanOrEqual(most);
    expect(empsInFlightAt(game, them)).toBeGreaterThan(0);
  });

  test("two of them don't join their missiles at one building of a person", async () => {
    await start(difficulty, PlayerType.Human);
    const city = build(them, UnitType.City, 170, 100);
    for (const y of [40, 70, 130, 160]) build(them, UnitType.Farm, 175, y);
    game.addPlayer(new PlayerInfo("third", PlayerType.Nation, null, "third"));
    const third = game.player("third");
    third.conquer(at(110, 100));
    third.addGold(10_000_000n);
    build(third, UnitType.City, 110, 100);
    const most = EMP_TUNING[difficulty].atPerson;
    // Both decide on the same tick, when neither missile is in the air yet.
    const order = (p: Player) =>
      game.addExecution(new EmpMissileExecution(p, city.tile(), most));
    order(nation);
    order(third);
    // The second one of a volley still leaves.
    order(nation);
    executeTicks(game, 3);
    const flying = (p: Player) => p.units(UnitType.EmpMissile).length;
    expect(flying(nation)).toBe(2);
    expect(flying(third)).toBe(most > 1 ? 1 : 0);
  });
});

describe.each([Difficulty.Easy, Difficulty.Medium])("on %s", (difficulty) => {
  test("a person's last working city is left alone", async () => {
    await start(difficulty, PlayerType.Human);
    const last = build(them, UnitType.City, 115, 100);
    expect(attackUntilOneLeaves()).toHaveLength(0);
    const other = build(them, UnitType.City, 118, 60);
    expect(attackUntilOneLeaves()).toHaveLength(1);
    executeTicks(game, 40);
    // One of them is off: the other is the last one that works.
    expect([last, other].filter((c) => c.isDisabled())).toHaveLength(1);
    executeTicks(game, EMP_RELOAD_TICKS / 4);
    expect(attackUntilOneLeaves()).toHaveLength(0);
  });
});

describe.each([Difficulty.Medium, Difficulty.Hard, Difficulty.Impossible])(
  "careful nations, on %s",
  (difficulty) => {
    test("send two at a defence post, and the second gets through", async () => {
      await start(difficulty);
      const post = build(them, UnitType.DefensePost, 112, 100);
      const missiles = attackUntilOneLeaves();
      expect(missiles).toHaveLength(2);
      expect(missiles.every((m) => m.targetUnit() === post)).toBe(true);
      executeTicks(game, 40);
      expect(post.isDisabled()).toBe(true);
    });

    test("leave a post far from their land alone", async () => {
      await start(difficulty);
      build(them, UnitType.DefensePost, 160, 100);
      expect(attackUntilOneLeaves()).toHaveLength(0);
    });

    test("blind the launcher over a bomb's target, and the bomb then passes", async () => {
      await start(difficulty);
      const sam = build(them, UnitType.SAMLauncher, 115, 100);
      const silo = at(85, 100);
      const target = at(120, 100);
      const stopped = () =>
        isTrajectoryInterceptableBySam(game, nation, silo, target);
      expect(stopped()).toBe(true);
      expect(emp().openSkyOver(target, 1_000_000n)).toBeGreaterThan(0);
      executeTicks(game, 40);
      expect(sam.isDisabled()).toBe(true);
      expect(stopped()).toBe(false);
      // Not when it is back before the bomb lands.
      executeTicks(game, sam.disabledEnd() - game.ticks() - 2);
      expect(stopped()).toBe(true);
    });

    // It takes two past a launcher: counted one by one, a person's never fell on Medium.
    test("blind a person's launcher too, no more of them at once than the difficulty allows", async () => {
      await start(difficulty, PlayerType.Human);
      const sam = build(them, UnitType.SAMLauncher, 115, 60);
      const other = build(them, UnitType.SAMLauncher, 115, 140);
      // Enough buildings for two of them to be switched off at once.
      for (const y of [20, 40, 80, 100, 120, 180]) {
        build(them, UnitType.Farm, 180, y);
      }
      expect(emp().openSkyOver(sam.tile(), 0n)).toBeGreaterThan(0);
      executeTicks(game, 2);
      expect(nation.units(UnitType.EmpMissile)).toHaveLength(2);
      expect(empsInFlightAt(game, them)).toBe(1);
      const more = EMP_TUNING[difficulty].atPerson > 1;
      expect(emp().openSkyOver(other.tile(), 0n) > 0).toBe(more);
      executeTicks(game, 40);
      expect([sam, other].map((s) => s.isDisabled())).toEqual([true, more]);
    });

    test("find the one launcher within reach behind many that are not", async () => {
      await start(difficulty);
      for (const y of [10, 30, 100, 170, 190]) {
        build(them, UnitType.SAMLauncher, 195, y);
      }
      expect(emp().openSky(them, 0n)).toBe(false);
      const near = build(them, UnitType.SAMLauncher, 115, 100);
      expect(emp().openSky(them, 0n)).toBe(true);
      executeTicks(game, 40);
      expect(near.isDisabled()).toBe(true);
    });

    test("start no war with a third country whose launcher is in the way", async () => {
      await start(difficulty);
      build(them, UnitType.SAMLauncher, 115, 100);
      expect(emp().openSkyOver(at(95, 100), 0n)).toBe(0);
    });

    test("keep the gold of the bomb itself", async () => {
      await start(difficulty);
      build(them, UnitType.SAMLauncher, 115, 100);
      expect(emp().openSkyOver(at(120, 100), nation.gold())).toBe(0);
    });
  },
);

test("on Easy, no single missile is wasted on a launcher", async () => {
  await start(Difficulty.Easy);
  build(them, UnitType.SAMLauncher, 115, 100);
  expect(emp().openSky(them, 0n)).toBe(false);
});

describe.each(ALL)("a landing on %s", (difficulty) => {
  test("silences a battery over the beach while the boats cross", async () => {
    await start(difficulty);
    const gun = build(them, UnitType.CoastalBattery, 112, 100);
    nation.setLanding({ tile: at(105, 100), phase: "boats", until: 0 });
    const behavior = new NationStrikeBehavior(
      new PseudoRandom(3),
      game,
      nation,
      null,
      () => true,
      emp(),
    );
    for (let i = 0; i < 30 && !gun.isDisabled(); i++) {
      behavior.act();
      executeTicks(game, 10);
    }
    expect(gun.isDisabled()).toBe(true);
  });
});
