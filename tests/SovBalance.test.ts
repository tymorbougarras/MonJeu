import {
  Difficulty,
  PlayerType,
  TerrainType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { PlayerLike } from "@sovnation/engine-api/game/ReadViews";
import { GameConfig } from "@sovnation/engine-api/Schemas";
import { WIN_LEAD_TENTHS } from "@sovnation/engine-lib/configuration/Config";
import {
  POWER_LOSS_MULT,
  TRADE_SHIP_CAP,
  WORK_GOLD_BASE,
} from "@sovnation/engine-lib/game/Balance";
import {
  AttackLogicInput,
  EngineConfig,
} from "@sovnation/engine/configuration/EngineConfig";
import { biggestKingdom } from "@sovnation/engine/execution/WinCheckExecution";
import { Player } from "@sovnation/engine/game/Game";
import { describe, expect, it } from "vitest";

/** SovNation's balance pass of 21 Dec 2026: what each rule must keep doing. */

const engine = (config: Partial<GameConfig> = {}) =>
  new EngineConfig(config as GameConfig, false);

const country = (tiles: number, type = PlayerType.Human) =>
  ({
    type: () => type,
    numTilesOwned: () => tiles,
    units: () => [],
    isLobbyCreator: () => false,
    levied: () => null,
    id: () => "a_country",
  }) as unknown as PlayerLike;

describe("Income follows the land", () => {
  const gold = (tiles: number, type?: PlayerType) =>
    Number(engine().goldAdditionRate(country(tiles, type)));

  it("pays the base to a country without land, more to a bigger one", () => {
    expect(gold(0)).toBe(WORK_GOLD_BASE);
    expect(gold(20_000)).toBeGreaterThan(gold(5_000));
    expect(gold(200_000)).toBeGreaterThan(gold(20_000));
  });

  it("pays less and less per tile, so size does not decide the game", () => {
    const gain = (tiles: number) => (gold(tiles) - WORK_GOLD_BASE) / tiles;
    expect(gain(200_000)).toBeLessThan(gain(20_000));
    expect(gold(200_000)).toBeLessThan(gold(20_000) * 5);
  });

  it("pays nations like people, tribes a flat half", () => {
    expect(gold(20_000, PlayerType.Nation)).toBe(gold(20_000));
    expect(gold(20_000, PlayerType.Bot)).toBe(50);
  });
});

describe("Farms", () => {
  it("each level adds a little less than the one before", () => {
    const bonus = (n: number) => engine().farmRegenBonus(n);
    expect(bonus(0)).toBe(0);
    expect(bonus(1)).toBeCloseTo(0.15);
    expect(bonus(2) - bonus(1)).toBeLessThan(bonus(1));
    expect(bonus(50)).toBeLessThanOrEqual(1);
  });
});

describe("Trade ships", () => {
  it("wait in port once the seas are full", () => {
    expect(engine().tradeShipsFull(TRADE_SHIP_CAP - 1)).toBe(false);
    expect(engine().tradeShipsFull(TRADE_SHIP_CAP)).toBe(true);
  });
});

describe("The lead a win takes", () => {
  const solo = {
    winThresholdTenths: 250,
    overtime: { enabled: true, startMinutes: 50 },
  } as Partial<GameConfig>;

  it("is asked for under half of the land, until the finale", () => {
    expect(engine(solo).winLeadTenths(10 * 60)).toBe(WIN_LEAD_TENTHS);
    expect(engine(solo).winLeadTenths(50 * 60)).toBe(0);
  });

  it("is not asked for in games won with most of the land", () => {
    expect(engine({ winThresholdTenths: 600 }).winLeadTenths(0)).toBe(0);
    expect(engine().winLeadTenths(0)).toBe(0);
  });

  it("is measured against the next kingdom", () => {
    const player = (tiles: number) =>
      ({
        type: () => PlayerType.Nation,
        numTilesOwned: () => tiles,
        alliances: () => [],
      }) as unknown as Player;
    for (const order of [
      [30, 20, 5],
      [5, 20, 30],
      [20, 30, 5],
    ]) {
      const best = biggestKingdom(order.map(player));
      expect(best?.tiles).toBe(30);
      expect(best?.next).toBe(20);
    }
  });
});

describe("Bombs", () => {
  it("an atom bomb is harder on the troops it hits than a hydrogen bomb", () => {
    const deaths = (type: UnitType.AtomBomb | UnitType.HydrogenBomb) =>
      engine().nukeDeathFactor(type, 100_000, 10_000, 200_000);
    expect(deaths(UnitType.AtomBomb)).toBe(30);
    expect(deaths(UnitType.HydrogenBomb)).toBe(15);
  });

  it("a hydrogen bomb covers more land than an atom bomb", () => {
    const config = engine();
    expect(config.nukeMagnitudes(UnitType.HydrogenBomb).outer).toBeGreaterThan(
      config.nukeMagnitudes(UnitType.AtomBomb).outer,
    );
  });
});

describe("Starting gold", () => {
  const start = (difficulty: Difficulty, playerType: PlayerType) =>
    engine({ difficulty, humanStartingGold: 125_000 }).startingGold({
      playerType,
    } as never);

  it("is the same for people and nations, but on Easy", () => {
    expect(start(Difficulty.Medium, PlayerType.Nation)).toBe(125_000n);
    expect(start(Difficulty.Easy, PlayerType.Nation)).toBe(0n);
    expect(start(Difficulty.Easy, PlayerType.Human)).toBe(125_000n);
  });
});

describe("A great power's army", () => {
  const fight = (elite: boolean, defender: PlayerType) =>
    engine({ difficulty: Difficulty.Medium }).attackLogic({
      terrain: TerrainType.Plains,
      attackTroops: 100_000,
      attacker: { type: PlayerType.Nation, numTiles: 20_000, elite },
      defender: {
        type: defender,
        numTiles: 10_000,
        troops: 100_000,
        isTraitor: false,
        isDisconnectedTeammate: false,
      },
      defenderHasDefensePost: false,
      falloutRatio: null,
      borderSize: 10,
    } satisfies AttackLogicInput);

  it("loses less and goes faster against another nation", () => {
    const plain = fight(false, PlayerType.Nation);
    const elite = fight(true, PlayerType.Nation);
    expect(elite.attackerTroopLoss).toBeCloseTo(
      plain.attackerTroopLoss * POWER_LOSS_MULT[Difficulty.Medium],
    );
    expect(elite.tickFraction).toBeLessThan(plain.tickFraction);
  });

  it("fights people on equal terms", () => {
    expect(fight(true, PlayerType.Human)).toEqual(
      fight(false, PlayerType.Human),
    );
  });
});
