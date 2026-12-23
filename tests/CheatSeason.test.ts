import type {
  CheatOrder,
  CheatRefusal,
  CheatRules,
} from "@sovnation/engine-api/Cheats";
import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import {
  HARVEST_GOLD,
  HARVEST_TICKS,
} from "@sovnation/engine-lib/game/Harvest";
import { riversOf } from "@sovnation/engine-lib/game/Rivers";
import { isFlooded, isIce } from "@sovnation/engine-lib/game/Seasons";
import {
  WATER_TURNS_TICKS,
  WORLD_EVENT_WARNING_TICKS,
  WorldEventKind,
} from "@sovnation/engine-lib/game/WorldEvents";
import { CheatOrderExecution } from "@sovnation/engine/execution/cheat/CheatOrderExecution";
import { FarmExecution } from "@sovnation/engine/execution/FarmExecution";
import { SeasonExecution } from "@sovnation/engine/execution/SeasonExecution";
import type { Game } from "@sovnation/engine/game/Game";
import { worldEvents } from "@sovnation/engine/game/WorldEventState";
import { type Moment, shiftToMoment } from "../src/client/cheats/Calendar";
import { executeTicks } from "./util/utils";
import { type CalendarConfig, setupSeasons, tileNear } from "./util/Winter";

/** SovNation: the test panel moves the calendar, on the real Earth. */
describe("the season chosen in the test panel", () => {
  let game: Game;

  beforeEach(async () => {
    game = await setupSeasons([
      new PlayerInfo("me", PlayerType.Human, "me_client", "me_id"),
    ]);
  });

  const order = (order: CheatOrder): CheatRefusal | null => {
    game.addExecution(
      new CheatOrderExecution(game.player("me_id"), order, "seasongame"),
    );
    for (let i = 0; i < 2; i++) {
      const [said] = game.executeNextTick()[GameUpdateType.Cheat];
      if (said !== undefined) return said.refusal;
    }
    throw new Error("no answer");
  };
  const turn = (rules: CheatRules) => {
    expect(order({ do: "rules", rules })).toBe(null);
    game.executeNextTick();
  };
  const isRiver = (t: number) => {
    const rivers = riversOf(game.map());
    return game.isWater(t) && rivers.isRiver(rivers.cellOf(t));
  };

  it("freezes the seas at once, and thaws them again", () => {
    const helsinki = tileNear(
      game,
      25,
      59.9,
      (t) => game.isWater(t) && game.magnitude(t) >= 2,
    );
    expect(game.isClosedWater(helsinki)).toBe(false);
    turn({ seasonShift: 5_800 });
    expect(game.isClosedWater(helsinki)).toBe(true);
    const season = game.config().seasonAt(game.ticks() - 1)!;
    let wrong = 0;
    for (let t = 0; t < game.width() * game.height(); t++) {
      if (game.isDrawnIsle(t)) continue;
      if (game.isClosedWater(t) !== isIce(game.map(), t, season)) wrong++;
    }
    expect(wrong).toBe(0);
    turn({});
    expect(game.isClosedWater(helsinki)).toBe(false);
  });

  it("brings the monsoons and the harvest when they are asked for", () => {
    // As a real game: only the panel turns the calendar.
    (game.config() as CalendarConfig).shift = 0;
    const me = game.player("me_id");
    const rivers = riversOf(game.map());
    const home = tileNear(game, 2, 47, (t) => game.isLand(t));
    const bank = (lon: number, lat: number) =>
      tileNear(
        game,
        lon,
        lat,
        (t) => game.isLand(t) && rivers.rank(rivers.cellOf(t)) === 1,
      );
    const ganges = bank(89.5, 24);
    const amazon = bank(-60, -3);
    const turnTo = (moment: Moment) =>
      turn({
        seasonShift: shiftToMoment(game.map(), moment, game.ticks(), home),
      });
    const flooded = () => {
      const season = game.config().seasonAt(game.ticks())!;
      return [ganges, amazon].map((t) => isFlooded(game.map(), t, season));
    };
    turnTo("monsoon");
    expect(flooded()).toEqual([true, false]);
    turnTo("amazon");
    expect(flooded()).toEqual([false, true]);

    me.conquer(home);
    const farm = me.buildUnit(UnitType.Farm, home, {});
    game.addExecution(new SeasonExecution(), new FarmExecution(farm));
    turnTo("harvest");
    const said: string[] = [];
    const before = me.gold();
    for (let i = 0; i < HARVEST_TICKS + 40; i++) {
      for (const m of game.executeNextTick()[GameUpdateType.DisplayEvent]) {
        said.push(m.message);
      }
    }
    expect(said.filter((m) => m === "events_display.harvest")).toHaveLength(1);
    expect(me.gold() - before).toBeGreaterThanOrEqual(BigInt(HARVEST_GOLD));
  });

  it("ends an event before its time, and lets the water go", () => {
    game.addExecution(new SeasonExecution());
    const river = tileNear(game, -91, 34.5, isRiver);
    const drought: CheatOrder = {
      ...{ do: "event", kind: WorldEventKind.Drought },
      tile: tileNear(game, -91, 34.5, (t) => game.isLand(t)),
    };
    expect(order(drought)).toBe(null);
    executeTicks(game, WORLD_EVENT_WARNING_TICKS + WATER_TURNS_TICKS + 5);
    expect(game.isClosedWater(river)).toBe(true);
    const [{ id }] = worldEvents(game);
    expect(order({ do: "event_end", event: id + 1 })).toBe("no_target");
    expect(order({ do: "event_end", event: id })).toBe(null);
    executeTicks(game, WATER_TURNS_TICKS + 5);
    expect(worldEvents(game)).toHaveLength(0);
    expect(game.isClosedWater(river)).toBe(false);
    // The same one can come again at once, and be called off as it is announced.
    expect(order(drought)).toBe(null);
    expect(order({ do: "event_end", event: worldEvents(game)[0].id })).toBe(
      null,
    );
    executeTicks(game, WORLD_EVENT_WARNING_TICKS + WATER_TURNS_TICKS + 5);
    expect(worldEvents(game)).toHaveLength(0);
    expect(game.isClosedWater(river)).toBe(false);
  });

  it("wants the land or the sea an event strikes within its reach", () => {
    const event = (kind: WorldEventKind, tile: number) =>
      order({ do: "event", kind, tile });
    const ocean = tileNear(game, -38, 40, (t) => game.isWater(t));
    const inland = tileNear(game, 25, 23, (t) => game.isLand(t));
    const coast = tileNear(game, -9, 39, (t) => game.isShore(t));
    expect(event(WorldEventKind.ForestFire, ocean)).toBe("needs_land");
    expect(event(WorldEventKind.SeaIce, inland)).toBe("needs_water");
    expect(worldEvents(game)).toHaveLength(0);
    // Both sides of a coast are within reach.
    expect(event(WorldEventKind.SeaIce, coast)).toBe(null);
    expect(event(WorldEventKind.ForestFire, coast)).toBe(null);
    const offshore = tileNear(game, -9.6, 39, (t) => game.isWater(t));
    expect(event(WorldEventKind.Drought, offshore)).toBe(null);
    expect(event(WorldEventKind.MarketCrash, ocean)).toBe(null);
    expect(worldEvents(game)).toHaveLength(4);
  });
});
