import {
  GameType,
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import type { PlayerLike } from "@sovnation/engine-api/game/ReadViews";
import {
  CONQUEST_GOLD_SHARE_PERMILLE,
  doublingThenSteps,
  ENDGAME_UNITS,
  endgameOpensAtSeconds,
} from "@sovnation/engine-lib/game/Balance";
import { spawnImmunityBlocksAttack } from "@sovnation/engine-lib/game/SpawnImmunity";
import {
  CHEAT_GOLD,
  CHEAT_TROOPS,
  CheatExecution,
} from "@sovnation/engine/execution/CheatExecution";
import { Game, Player } from "@sovnation/engine/game/Game";
import { setup } from "./util/Setup";
import { TestConfig } from "./util/TestConfig";

/** SovNation balance overhaul: prices, phases, start protection, cheats. */

describe("doublingThenSteps", () => {
  it("doubles up to the cap, then climbs by a step with no ceiling", () => {
    const price = (n: number) =>
      doublingThenSteps(n, 125_000, 1_000_000, 500_000);
    expect([0, 1, 2, 3, 4, 5, 10].map(price)).toEqual([
      125_000, 250_000, 500_000, 1_000_000, 1_500_000, 2_000_000, 4_500_000,
    ]);
  });

  it("keeps the cap when the base is already there", () => {
    expect(doublingThenSteps(0, 1_000_000, 1_000_000, 500_000)).toBe(1_000_000);
    expect(doublingThenSteps(2, 1_000_000, 1_000_000, 500_000)).toBe(2_000_000);
  });
});

describe("endgameOpensAtSeconds", () => {
  const withMine = (active: boolean) =>
    ({
      units: (type: UnitType) =>
        type === UnitType.UraniumMine
          ? [{ isActive: () => active, isUnderConstruction: () => false }]
          : [],
    }) as unknown as PlayerLike;

  it("opens at minute 30, minute 20 with a working uranium mine", () => {
    expect(endgameOpensAtSeconds(withMine(false), null)).toBe(30 * 60);
    expect(endgameOpensAtSeconds(withMine(true), null)).toBe(20 * 60);
    // Nobody crosses an ocean without a carrier: it opens sooner.
    const carrier = UnitType.AircraftCarrier;
    expect(endgameOpensAtSeconds(withMine(false), carrier)).toBe(20 * 60);
    expect(endgameOpensAtSeconds(withMine(true), carrier)).toBe(20 * 60);
  });

  it("never opens later because of uranium", () => {
    expect(endgameOpensAtSeconds(withMine(true), null, 10, 20)).toBe(10 * 60);
  });
});

describe("in a game", () => {
  let game: Game;
  let me: Player;
  let config: TestConfig;

  async function start(gameType: GameType = GameType.Singleplayer) {
    game = await setup("plains", { gameType }, [
      new PlayerInfo("me", PlayerType.Human, null, "me_id"),
    ]);
    me = game.player("me_id");
    config = game.config() as TestConfig;
    for (let x = 10; x < 40; x++) {
      for (let y = 10; y < 40; y++) me.conquer(game.ref(x, y));
    }
  }

  it("locks the endgame units until the endgame minute", async () => {
    await start();
    me.addGold(100_000_000n);
    config.setEndgameMinute(30);
    expect(me.canBuild(UnitType.MissileSilo, game.ref(20, 20))).toBe(false);
    expect(me.canBuild(UnitType.City, game.ref(20, 20))).not.toBe(false);
    for (const type of ENDGAME_UNITS) {
      // The carrier opens at minute 20.
      const early = type === UnitType.AircraftCarrier ? 19 : 29;
      expect(config.isEndgameLocked(type, me, early * 60)).toBe(true);
      expect(config.isEndgameLocked(type, me, 30 * 60)).toBe(false);
    }
    expect(config.isEndgameLocked(UnitType.City, me, 0)).toBe(false);

    config.setEndgameMinute(0);
    expect(me.canBuild(UnitType.MissileSilo, game.ref(20, 20))).not.toBe(false);
  });

  it("prices keep climbing past the old 1M cap", async () => {
    await start();
    const city = game.config().unitInfo(UnitType.City).cost;
    expect(city(game, me, 0)).toBe(125_000n);
    expect(city(game, me, 3)).toBe(1_000_000n);
    expect(city(game, me, 4)).toBe(1_500_000n);
    const silo = game.config().unitInfo(UnitType.MissileSilo).cost;
    expect(silo(game, me, 0)).toBe(2_000_000n);
    expect(silo(game, me, 1)).toBe(3_000_000n);
    const sam = game.config().unitInfo(UnitType.SAMLauncher).cost(game, me, 0);
    const atom = game.config().unitInfo(UnitType.AtomBomb).cost(game, me, 0);
    expect(sam).toBeLessThanOrEqual(atom);
  });

  it("a second and a third ship cost little more than the first", async () => {
    await start();
    const price = (type: UnitType, owned: number) =>
      Number(game.config().unitInfo(type).cost(game, me, owned));
    const fleet = [0, 1, 2, 9].map((n) => price(UnitType.Warship, n));
    expect(fleet).toEqual([250_000, 350_000, 450_000, 1_000_000]);
    const subs = [0, 1, 2, 9].map((n) => price(UnitType.Submarine, n));
    expect(subs).toEqual([2_000_000, 3_000_000, 4_000_000, 5_000_000]);
    const carriers = [0, 1, 9].map((n) => price(UnitType.AircraftCarrier, n));
    expect(carriers).toEqual([4_000_000, 6_000_000, 10_000_000]);
  });

  it("conquest takes 30% of the loser's gold", async () => {
    await start();
    me.addGold(1_000_000n);
    expect(CONQUEST_GOLD_SHARE_PERMILLE).toBe(300n);
    expect(game.config().conquerGoldAmount(me)).toBe(300_000n);
  });

  it("the unlock cheat opens the endgame for the solo human", async () => {
    await start();
    me.addGold(100_000_000n);
    config.setEndgameMinute(30);
    expect(me.canBuild(UnitType.MissileSilo, game.ref(20, 20))).toBe(false);
    game.addExecution(new CheatExecution(me, "unlock"));
    game.executeNextTick();
    expect(me.canBuild(UnitType.MissileSilo, game.ref(20, 20))).not.toBe(false);
  });

  it("the gold and troops cheats pay out in solo", async () => {
    await start();
    const gold = me.gold();
    const troops = me.troops();
    game.addExecution(new CheatExecution(me, "gold"));
    game.addExecution(new CheatExecution(me, "troops"));
    game.executeNextTick();
    expect(me.gold() - gold).toBeGreaterThanOrEqual(CHEAT_GOLD);
    expect(me.troops() - troops).toBeGreaterThanOrEqual(CHEAT_TROOPS);
    expect(game.config().maxTroops(me)).toBeGreaterThan(100_000_000);
  });

  it("cheats do nothing outside a solo game", async () => {
    await start(GameType.Private);
    config.setEndgameMinute(30);
    const gold = me.gold();
    game.addExecution(new CheatExecution(me, "gold"));
    game.addExecution(new CheatExecution(me, "unlock"));
    game.executeNextTick();
    expect(me.gold() - gold).toBeLessThan(CHEAT_GOLD);
    expect(game.config().gameConfig().hostCheats?.unlockEndgame).toBeFalsy();
  });

  it("the start protection holds against AI attackers too", async () => {
    game = await setup(
      "plains",
      {},
      [
        new PlayerInfo("me", PlayerType.Human, null, "me_id"),
        new PlayerInfo("ai", PlayerType.Nation, null, "ai_id"),
      ],
      undefined,
      undefined,
      false,
    );
    config = game.config() as TestConfig;
    config.setSpawnImmunityDuration(100);
    game.endSpawnPhase();
    me = game.player("me_id");
    const ai = game.player("ai_id");
    expect(spawnImmunityBlocksAttack(ai, me, game)).toBe(true);
    for (let i = 0; i < 101; i++) game.executeNextTick();
    expect(spawnImmunityBlocksAttack(ai, me, game)).toBe(false);
  });
});
