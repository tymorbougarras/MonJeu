import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { ALL_SHORES } from "@sovnation/engine-lib/game/Continents";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ownLandInBlast } from "../../src/client/hud/Blast";
import { buildFact } from "../../src/client/hud/BuildFacts";
import {
  attackRefusal,
  buildRefusal,
  siloWait,
  truceSecondsLeft,
} from "../../src/client/hud/Refusal";
import {
  bestStart,
  homeStart,
  nationSpots,
  type StartMap,
} from "../../src/client/hud/StartPlaces";
import { isPlaceholderName } from "../../src/client/PlayerName";
import {
  nationOfFlag,
  playerNameOfNation,
} from "../../src/client/sovnation/NationNames";
import { COUNTRIES } from "../../src/client/sovnation/SovCountryPicker";
import type { GameView, PlayerView } from "../../src/client/view";

/** SovNation's small client rules, away from the elements that use them. */

afterEach(() => {
  document.documentElement.lang = "en";
  vi.restoreAllMocks();
});

describe("A player goes by the country they play as", () => {
  it("in the page's language", () => {
    document.documentElement.lang = "fr";
    expect(playerNameOfNation("tn")).toBe("Tunisie");
    document.documentElement.lang = "en";
    expect(playerNameOfNation("tn")).toBe("Tunisia");
  });

  it("shortened when it would not fit, and nothing without a country", () => {
    document.documentElement.lang = "fr";
    expect(playerNameOfNation("cd")).toBe("RD Congo");
    expect(playerNameOfNation(undefined)).toBeNull();
    expect(playerNameOfNation("no_such_flag")).toBeNull();
  });

  it("finds the country itself, not a region with the same flag", () => {
    expect(nationOfFlag("us")?.name).toBe("United States");
    expect(nationOfFlag("zz")).toBeNull();
  });

  it("offers each country once", () => {
    const codes = COUNTRIES.map((c) => c.code);
    expect(new Set(codes).size).toBe(codes.length);
    expect(COUNTRIES.find((c) => c.code === "us")?.name).toBe("United States");
  });

  it("only a name nobody typed is replaced", () => {
    expect(isPlaceholderName("AnonEmber1")).toBe(true);
    expect(isPlaceholderName("Tymor")).toBe(false);
  });
});

describe("Starting places", () => {
  /** 200 x 200 tiles of land, sea west of x = 40. */
  const map = (owned: (x: number, y: number) => boolean = () => false) =>
    ({
      width: () => 200,
      height: () => 200,
      ref: (x: number, y: number) => y * 200 + x,
      isLand: (ref: number) => ref % 200 >= 40,
      hasOwner: (ref: number) => owned(ref % 200, Math.floor(ref / 200)),
    }) as unknown as StartMap;
  const at = (ref: number | null) =>
    ref === null ? null : { x: ref % 200, y: Math.floor(ref / 200) };

  it("keeps away from the other nations", () => {
    const spot = at(
      bestStart(map(), { x: 100, y: 100 }, [{ x: 100, y: 100 }], 60),
    )!;
    expect(Math.hypot(spot.x - 100, spot.y - 100)).toBeGreaterThan(40);
  });

  it("never lands in the sea nor on taken ground", () => {
    expect(bestStart(map(), { x: 10, y: 100 }, [], 20)).toBeNull();
    expect(
      bestStart(
        map(() => true),
        { x: 100, y: 100 },
        [],
        60,
      ),
    ).toBeNull();
  });

  it("a country starts at home, or next to it when home is no good", () => {
    expect(at(homeStart(map(), { x: 100, y: 100 }))).toEqual({
      x: 100,
      y: 100,
    });
    expect(at(homeStart(map(), { x: 38, y: 100 }))!.x).toBeGreaterThan(40);
  });

  it("the country played is not counted among the neighbours", () => {
    expect(nationSpots("tn").length).toBe(nationSpots().length - 1);
  });
});

describe("Why an order was refused", () => {
  const silo = (queue: number[], level = 1) => ({
    isUnderConstruction: () => false,
    missileTimerQueue: () => queue,
    level: () => level,
  });
  const me = (over: Record<string, unknown> = {}) =>
    ({
      gold: () => 1_000_000n,
      troops: () => 5000,
      units: () => [],
      isFriendly: () => false,
      isPlayer: () => true,
      peaceUntil: () => 0,
      continents: () => ALL_SHORES,
      ...over,
    }) as unknown as PlayerView;
  const game = (over: Record<string, unknown> = {}, elapsed = 600) =>
    ({
      ticks: () => 1000,
      inSpawnPhase: () => false,
      elapsedGameSeconds: () => elapsed,
      isLand: () => true,
      isImpassable: () => false,
      owner: () => ({ isPlayer: () => false }),
      hasOwner: () => false,
      x: () => 0,
      y: () => 0,
      isValidCoord: () => false, // no water around, so no ice either
      config: () => ({
        spawnImmunityDuration: () => 900,
        SiloCooldown: () => 300,
        nukeMagnitudes: () => ({ inner: 20, outer: 36 }),
        endgameOpensAtSeconds: () => 300,
        unitInfo: () => ({ constructionDuration: 100 }),
      }),
      ...over,
    }) as unknown as GameView;
  const unit = (type: UnitType, cost = 100n) =>
    ({ type, cost, canBuild: false }) as never;

  it("the truce, with what is left of it", () => {
    expect(truceSecondsLeft(game({}, 60))).toBe(30);
    const country = { isPlayer: () => true };
    const during = game({ owner: () => country }, 60);
    expect(attackRefusal(during, me(), 5)?.key).toBe("truce");
    expect(attackRefusal(game({ owner: () => country }), me(), 5)?.key).toBe(
      "out_of_reach",
    );
  });

  it("nothing to say about a click on my own land or the sea", () => {
    const mine = me();
    expect(attackRefusal(game({ owner: () => mine }), mine, 5)).toBeNull();
    expect(attackRefusal(game({ isLand: () => false }), mine, 5)).toBeNull();
  });

  it("a silo: missing, or reloading for so many seconds", () => {
    const bomb = unit(UnitType.AtomBomb);
    expect(buildRefusal(game(), me(), bomb, 5).key).toBe("no_silo");
    const loading = me({ units: () => [silo([900])] });
    expect(siloWait(game(), loading)).toBe(20);
    expect(buildRefusal(game(), loading, bomb, 5)).toEqual({
      key: "silo_reload",
      params: { seconds: 20 },
    });
    // A second level still holds a bomb
    expect(siloWait(game(), me({ units: () => [silo([900], 2)] }))).toBe(0);
  });

  it("a silo, a port or an airport on its way is not a missing one", () => {
    const started = (at: number) => ({
      isUnderConstruction: () => true,
      isConverting: () => false,
      secondsOff: () => 0,
      createdAt: () => at,
      isActive: () => true,
      type: () => UnitType.Airport,
    });
    const building = me({ units: () => [started(955), started(930)] });
    const told = (type: UnitType) =>
      buildRefusal(game(), building, unit(type), 5);
    for (const type of [UnitType.AtomBomb, UnitType.Warship, UnitType.Bomber]) {
      expect(told(type)).toMatchObject({
        key: "being_built",
        params: { seconds: 3 },
      });
    }
  });

  it("a unit of the end of the game: when it opens, whatever the gold", () => {
    const early = game({}, 299);
    const poor = me({ gold: () => 10n });
    for (const type of [UnitType.Airport, UnitType.MIRV, UnitType.Submarine]) {
      expect(buildRefusal(early, poor, unit(type), 5)).toMatchObject({
        key: "locked",
        params: { time: "5:00" },
      });
    }
    expect(buildRefusal(early, poor, unit(UnitType.City), 5).key).toBe("gold");
    expect(buildRefusal(game(), poor, unit(UnitType.Airport), 5).key).toBe(
      "gold",
    );
  });

  it("the gold, a coast, land that is not mine", () => {
    const poor = me({ gold: () => 10n });
    expect(buildRefusal(game(), poor, unit(UnitType.City), 5).key).toBe("gold");
    expect(buildRefusal(game(), me(), unit(UnitType.City), 5).key).toBe(
      "not_yours",
    );
    const mine = me();
    expect(
      buildRefusal(game({ owner: () => mine }), mine, unit(UnitType.Port), 5)
        .key,
    ).toBe("needs_coast");
  });

  it("the nuclear menu counts the reload down", () => {
    const seen: string[] = [];
    const selector = document.createElement("lang-selector");
    Object.assign(selector, {
      currentLang: "en",
      translations: {
        "build_fact.silo_wait": "wait {seconds}",
        "build_fact.atom_bomb": "blast {radius}",
        "build_fact.mirv": "one country",
      },
    });
    document.body.append(selector);
    const loading = me({ units: () => [silo([900])] });
    seen.push(buildFact(game(), loading, UnitType.AtomBomb, "atom_bomb"));
    seen.push(buildFact(game(), me(), UnitType.AtomBomb, "atom_bomb"));
    seen.push(buildFact(game(), loading, UnitType.MIRV, "mirv"));
    seen.push(buildFact(game(), me(), UnitType.MIRV, "mirv"));
    selector.remove();
    expect(seen).toEqual(["wait 20", "blast 36", "wait 20", "one country"]);
  });
});

describe("My own land under my bomb", () => {
  const view = (ownedFromX: number) =>
    ({
      myPlayer: () => ({
        smallID: () => 1,
        units: () => [{ tile: () => 50 * 100 + 52 }],
      }),
      x: (t: number) => t % 100,
      y: (t: number) => Math.floor(t / 100),
      ref: (x: number, y: number) => y * 100 + x,
      isValidCoord: (x: number, y: number) =>
        x >= 0 && y >= 0 && x < 100 && y < 100,
      ownerID: (t: number) => (t % 100 >= ownedFromX ? 1 : 2),
      euclideanDistSquared: (a: number, b: number) =>
        ((a % 100) - (b % 100)) ** 2 +
        (Math.floor(a / 100) - Math.floor(b / 100)) ** 2,
    }) as unknown as GameView;

  it("counts the tiles and the buildings the blast reaches", () => {
    const hit = ownLandInBlast(view(50), 50 * 100 + 50, 5);
    expect(hit.tiles).toBeGreaterThan(20);
    expect(hit.buildings).toBe(1);
  });

  it("is silent when nothing of mine is in it", () => {
    expect(ownLandInBlast(view(80), 50 * 100 + 50, 5)).toEqual({
      tiles: 0,
      buildings: 0,
    });
  });
});
