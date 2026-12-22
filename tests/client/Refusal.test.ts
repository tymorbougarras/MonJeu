import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  AIRLIFT_RANGE,
  AIRLIFT_TROOPS_PER_LEVEL,
  isAirBase,
} from "@sovnation/engine-lib/game/Airlift";
import type { Game, Player } from "@sovnation/engine/game/Game";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { planAirlift } from "../../src/client/hud/Refusal";
import type { GameView, PlayerView } from "../../src/client/view";
import { setup } from "../util/Setup";

/** The real engine objects, with the one read of the client's own view. */
describe("planAirlift", () => {
  let game: Game;
  let me: Player;
  let them: Player;
  const plan = (x: number, y: number, troops: number) =>
    planAirlift(
      game as unknown as GameView,
      Object.assign(me, {
        peaceUntil: (other: PlayerView) =>
          game.wars().peaceUntil(me, other as unknown as Player),
      }) as unknown as PlayerView,
      game.ref(x, y),
      troops,
    );

  beforeEach(async () => {
    game = await setup("big_plains", { instantBuild: true }, [
      new PlayerInfo("me", PlayerType.Human, null, "me_id"),
      new PlayerInfo("them", PlayerType.Human, null, "them_id"),
    ]);
    me = game.player("me_id");
    them = game.player("them_id");
    for (let x = 10; x < 40; x++) me.conquer(game.ref(x, 20));
    for (let x = 100; x < 140; x++) them.conquer(game.ref(x, 20));
    me.addTroops(1_000_000);
  });

  test("no plane leaves without an airport", () => {
    expect(plan(110, 20, 50_000)).toEqual({
      key: "airlift_no_base",
      buy: UnitType.Airport,
    });
  });

  test("a plane takes what it can carry, and says so when that is all", () => {
    me.buildUnit(UnitType.Airport, game.ref(20, 20), {});
    expect(plan(110, 20, 50_000)).toEqual({ troops: 50_000, full: false });
    expect(plan(110, 20, AIRLIFT_TROOPS_PER_LEVEL + 1)).toEqual({
      troops: AIRLIFT_TROOPS_PER_LEVEL,
      full: true,
    });
  });

  test("it refuses a place out of reach, an ally's, and a share of nothing", () => {
    const airport = me.buildUnit(UnitType.Airport, game.ref(20, 20), {});
    vi.spyOn(game, "euclideanDistSquared").mockReturnValue(
      (AIRLIFT_RANGE + 1) ** 2,
    );
    expect(plan(110, 20, 50_000)).toEqual({
      key: "airlift_far",
      params: { range: AIRLIFT_RANGE },
    });
    vi.restoreAllMocks();
    expect(plan(110, 20, 5)).toEqual({ key: "no_troops" });
    vi.spyOn(me, "isFriendly").mockImplementation((p) => p === them);
    expect(plan(110, 20, 50_000)).toEqual({ key: "ally" });
    expect(airport.isActive()).toBe(true);
  });

  test("it refuses the land of a country at peace, and says for how long", () => {
    me.buildUnit(UnitType.Airport, game.ref(20, 20), {});
    game.wars().sign(me, them, game.ticks(), game.ticks() + 1230);
    expect(plan(110, 20, 50_000)).toEqual({
      key: "at_peace",
      params: { time: "2:03" },
    });
  });

  test("next to a carrier under repair, it says so rather than too far", () => {
    const carrier = me.buildUnit(UnitType.AircraftCarrier, game.ref(20, 20), {
      patrolTile: game.ref(20, 20),
    });
    expect(plan(110, 20, 50_000)).toEqual({ troops: 50_000, full: false });
    // A carrier only loses so much of its hull at once.
    for (let i = 0; i < 900 && isAirBase(carrier); i++) {
      carrier.modifyHealth(-1000);
      game.executeNextTick();
    }
    expect(plan(110, 20, 50_000)).toEqual({ key: "airlift_carrier_repair" });
  });

  test("it refuses a country's land during the truce, not free land", () => {
    me.buildUnit(UnitType.Airport, game.ref(20, 20), {});
    vi.spyOn(game, "isSpawnImmunityActive").mockReturnValue(true);
    expect(plan(110, 20, 50_000)).toHaveProperty("key");
    expect(plan(60, 60, 50_000)).toEqual({ troops: 50_000, full: false });
  });
});
