import type { CheatOrder } from "@sovnation/engine-api/Cheats";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CheatDesk } from "../../../src/client/cheats/CheatDesk";
import {
  forgetPreset,
  keepPreset,
  MAX_OWN_PRESETS,
  nearestNation,
  ownPresets,
  type PresetName,
  runOwnPreset,
  runPreset,
} from "../../../src/client/cheats/Presets";
import { READY_GAMES } from "../../../src/client/cheats/ReadyGames";
import { readAmount } from "../../../src/client/cheats/ui/parts";
import { SendCheatOrderEvent } from "../../../src/client/Transport";
import { makePlace, type Place } from "./cheatPlace";

let place: Place;
let desk: CheatDesk;
/** Wide enough for two fleets to face each other. */
const WIDTH = 240;
beforeEach(() => {
  localStorage.clear();
  place = makePlace({}, WIDTH);
  desk = new CheatDesk(place);
  // The engine does everything it is told, on its next tick.
  place.eventBus.on(SendCheatOrderEvent, ({ order }) =>
    setTimeout(() => {
      place.next((gu) => {
        gu.updates[GameUpdateType.Cheat] = [
          { type: GameUpdateType.Cheat, order: order.do, refusal: null },
        ];
      });
      desk.tick();
    }),
  );
});
afterEach(() => desk.dispose());

async function orders(name: PresetName): Promise<CheatOrder[]> {
  await runPreset(name, desk);
  return place.sent.filter((o) => o.do !== "rules");
}

describe("one-click settings", () => {
  it("the navy: two fleets face to face, at war", async () => {
    const sent = await orders("navy");
    const fleets = sent.filter((o) => o.do === "place");
    const at = (player: string) => {
      const tiles = fleets
        .filter((o) => o.player === player)
        .map((o) => o.tile);
      expect(tiles).toHaveLength(3);
      expect(new Set(tiles).size).toBe(1);
      expect(desk.game.isWater(tiles[0])).toBe(true);
      return desk.game.x(tiles[0]);
    };
    expect(at("france") - at("me")).toBeGreaterThanOrEqual(60);
    expect(sent).toContainEqual({
      do: "pact",
      a: "me",
      b: "france",
      pact: "war",
    });
    expect(desk.cheats).toMatchObject({ gold: "me", ready: "me" });
    expect(desk.cheats.lawless).toBe(true);
    expect(desk.note!.tone).toBe("good");
  });

  it("the bombs: a large silo at home, no truce", async () => {
    expect(await orders("bombs")).toEqual([
      expect.objectContaining({
        do: "place",
        player: "me",
        unit: UnitType.MissileSilo,
        level: 5,
      }),
    ]);
    expect(desk.cheats).toMatchObject({ unlock: "me", noTruce: true });
  });

  it("peace: the nearest nation at war, then asking for peace", async () => {
    expect(await orders("peace")).toEqual([
      { do: "pact", a: "france", b: "me", pact: "war" },
      { do: "pact", a: "france", b: "me", pact: "offer" },
    ]);
  });

  it("count nations only, not tribes, as neighbours", () => {
    expect(nearestNation(desk.me()!, desk)!.id()).toBe("france");
  });
});

describe("the player's own settings", () => {
  it("come back as they were kept", () => {
    desk.setRules({ gold: "all", aggro: "nobody" });
    desk.eyes.set(["submarines"]);
    keepPreset("  Mes tests  ", desk);
    desk.reset();
    desk.eyes.set([]);
    const [mine] = ownPresets();
    expect(mine.name).toBe("Mes tests");
    runOwnPreset(mine, desk);
    expect(desk.cheats).toEqual({ gold: "all", aggro: "nobody" });
    expect(desk.eyes.list()).toEqual(["submarines"]);
    forgetPreset(mine.id);
    expect(ownPresets()).toEqual([]);
  });

  it("leave out what belongs to one game only", () => {
    desk.setRules({
      gold: "me",
      frozen: ["france"],
      finaleMinute: 12,
      caps: [{ player: "me", troops: 5e6 }],
    });
    keepPreset("a", desk);
    runOwnPreset(ownPresets()[0], desk);
    // An army given in this game stays given.
    expect(desk.cheats).toEqual({
      gold: "me",
      caps: [{ player: "me", troops: 5e6 }],
    });
  });

  it("are a dozen at most, and survive a broken storage", () => {
    for (let i = 0; i < MAX_OWN_PRESETS + 3; i++) keepPreset(`n${i}`, desk);
    expect(ownPresets()).toHaveLength(MAX_OWN_PRESETS);
    expect(ownPresets()[0].name).toBe("n3");
    localStorage.setItem("sov-cheat-presets", "{oops");
    expect(ownPresets()).toEqual([]);
  });
});

it.each([
  ["250", 250],
  ["1 500", 1500],
  ["2,5M", 2_500_000],
  ["2.5 m", 2_500_000],
  ["10k", 10_000],
  ["", null],
  ["beaucoup", null],
  ["1.2.3", null],
  ["-4", null],
])("reads the amount %j", (text, amount) => {
  expect(readAmount(text)).toBe(amount);
});

it("has a ready game for each part of a game, in order", () => {
  const minutes = READY_GAMES.map((g) => g.minute);
  expect(minutes).toEqual([...minutes].sort((a, b) => a - b));
  expect(new Set(READY_GAMES.map((g) => g.key)).size).toBe(4);
});
