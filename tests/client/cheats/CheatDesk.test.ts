import type { CheatRules } from "@sovnation/engine-api/Cheats";
import { Difficulty } from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CheatDesk, tidy } from "../../../src/client/cheats/CheatDesk";
import * as restart from "../../../src/client/cheats/CheatRestart";
import * as gameSave from "../../../src/client/GameSave";
import { makePlace, type Place } from "./cheatPlace";

let place: Place;
let desk: CheatDesk;
beforeEach(() => {
  place = makePlace();
  desk = new CheatDesk(place);
});
afterEach(() => {
  desk.dispose();
  vi.restoreAllMocks();
});

/** The engine answers the orders sent, on its next tick. */
function answer(...refusals: (string | null)[]): void {
  const sent = place.sent.slice(-refusals.length);
  place.next((gu) => {
    gu.updates[GameUpdateType.Cheat] = sent.map((o, i) => ({
      type: GameUpdateType.Cheat,
      order: o.do,
      refusal: refusals[i] as never,
    }));
  });
  desk.tick();
}

describe("the switches", () => {
  it("are the same for the engine and for the screen's own rules", () => {
    desk.setPower("gold", "me");
    desk.setPower("instant", "all");
    const rules: CheatRules = { gold: "me", instant: "all" };
    expect(place.sent.slice(-1)[0]).toEqual({ do: "rules", rules });
    expect(desk.game.config().cheats()).toEqual(rules);
    desk.setPower("gold", null);
    expect(desk.cheats).toEqual({ instant: "all" });
  });

  it("leave nothing behind once all are off", () => {
    desk.setPower("gold", "me");
    desk.setPower("gold", null);
    expect(desk.game.config().cheats()).toBeUndefined();
    expect(place.sent.slice(-1)[0]).toEqual({ do: "rules", rules: {} });
  });

  it("are listed, each with its way off", () => {
    desk.setPower("invincible", "me");
    desk.setRules({ ...desk.cheats, lawless: true, aggro: "nobody" });
    desk.setFrozen(["france"]);
    expect(desk.active().map((a) => a.id)).toEqual([
      "invincible",
      "lawless",
      "frozen",
      "aggro",
    ]);
    for (const a of desk.active()) a.off();
    expect(desk.active()).toEqual([]);
    expect(desk.cheats).toEqual({});
  });

  it("all go at once, the first panel's included", () => {
    desk.setPower("unlock", "all");
    desk.reset();
    expect(place.sent.slice(-1)[0]).toEqual({
      do: "rules",
      rules: {},
      reset: true,
    });
    expect(desk.cheats).toEqual({});
    expect(desk.game.config().cheats()).toBeUndefined();
  });

  it("of a game resumed are there again", () => {
    const other = new CheatDesk(makePlace({ cheats: { gold: "all" } }));
    expect(other.cheats).toEqual({ gold: "all" });
    other.dispose();
  });

  it("keep only what is on", () => {
    expect(tidy({ gold: undefined, lawless: false, frozen: [] })).toEqual({});
    expect(tidy({ aggro: "nobody", finaleMinute: 0 })).toEqual({
      aggro: "nobody",
      finaleMinute: 0,
    });
  });
});

describe("the ice", () => {
  it("takes one country, then lets it go", () => {
    desk.toggleFrozen("france");
    expect(desk.isFrozen("france")).toBe(true);
    expect(desk.isFrozen("japan")).toBe(false);
    desk.toggleFrozen("france");
    expect(desk.cheats).toEqual({});
  });

  it("lets one out of a frozen world, the others stay", () => {
    desk.setFrozen("all");
    desk.toggleFrozen("france");
    expect(desk.cheats.frozen).toEqual(["japan", "tribe"]);
  });
});

describe("an order", () => {
  it("says it is done once the engine has done it", async () => {
    const done = desk.order({ do: "end", how: "win" }, "Gagné !");
    expect(desk.note).toBeNull();
    answer(null);
    expect(await done).toBeNull();
    expect(desk.note).toMatchObject({ text: "Gagné !", tone: "good" });
  });

  it("says why when the engine refuses", async () => {
    const done = desk.order({ do: "end", how: "win" }, "Gagné !");
    answer("spawning");
    expect(await done).toBe("spawning");
    expect(desk.note!.tone).toBe("bad");
    expect(desk.note!.text).not.toBe("Gagné !");
  });

  it("of war ends the truce that opens the game", () => {
    expect(desk.game.isSpawnImmunityActive()).toBe(true);
    const attack = {
      do: "attack",
      player: "france",
      attack: "attack",
      tile: 1,
      share: 0.5,
      count: 1,
    } as const;
    void desk.order(attack, null);
    expect(place.sent).toEqual([
      { do: "rules", rules: { noTruce: true } },
      attack,
    ]);
    expect(desk.game.isSpawnImmunityActive()).toBe(false);
  });

  it("raises what a country may hold before giving it more", () => {
    const me = desk.me()!;
    const most = desk.game.config().maxTroops(me);
    desk.setTroops(me, most * 3);
    expect(desk.cheats.caps).toEqual([{ player: "me", troops: most * 3 }]);
    expect(desk.game.config().maxTroops(me)).toBe(most * 3);
    expect(place.sent.slice(-1)[0]).toEqual({
      do: "troops",
      player: "me",
      amount: most * 3,
      exact: true,
    });
    // It is no switch: nothing to show in the list.
    expect(desk.active()).toEqual([]);
  });

  it("changes the difficulty on both sides", () => {
    desk.setDifficulty(Difficulty.Hard);
    expect(place.sent.slice(-1)[0]).toEqual({
      do: "difficulty",
      difficulty: Difficulty.Hard,
    });
    expect(desk.game.config().gameConfig().difficulty).toBe(Difficulty.Hard);
  });
});

describe("going to another state of the game", () => {
  const SNAPSHOT = new Uint8Array([1]);
  beforeEach(() => {
    vi.spyOn(gameSave, "takeGameSave").mockResolvedValue({
      snapshot: SNAPSHOT,
    } as never);
  });

  it("takes the camera, the speed and the switches of the eyes along", async () => {
    const left = vi.spyOn(restart, "restartFrom").mockResolvedValue();
    desk.eyes.set(["submarines"]);
    await desk.restart(SNAPSHOT, { curtain: "a", welcome: null, tab: "time" });
    expect(left).toHaveBeenCalledWith(
      SNAPSHOT,
      {
        curtain: "a",
        welcome: null,
        tab: "time",
        camera: { x: 20, y: 20, scale: 1 },
        speed: 1,
        paused: false,
        autosaveID: "auto",
        eyes: ["submarines"],
      },
      null,
    );
    expect(desk.busy).toBe(true);
  });

  it("stays, and says so, when it can't", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(restart, "restartFrom").mockRejectedValue(new Error("full"));
    await desk.restart(SNAPSHOT, { curtain: "a", welcome: null });
    expect(desk.busy).toBe(false);
    expect(desk.note!.tone).toBe("bad");
  });

  it("plays another country once the engine has moved the player", async () => {
    const left = vi.spyOn(restart, "restartFrom").mockResolvedValue();
    const moving = desk.playAs(desk.player("france")!);
    expect(place.sent.slice(-1)[0]).toMatchObject({
      do: "play_as",
      player: "france",
    });
    expect(left).not.toHaveBeenCalled();
    answer(null);
    await moving;
    expect(left).toHaveBeenCalledOnce();
    expect(left.mock.calls[0][1]).toMatchObject({ camera: null, tab: "me" });
  });

  it("goes nowhere when the engine refuses", async () => {
    const left = vi.spyOn(restart, "restartFrom").mockResolvedValue();
    const moving = desk.playAs(desk.player("france")!);
    answer("dead");
    await moving;
    expect(left).not.toHaveBeenCalled();
  });
});
