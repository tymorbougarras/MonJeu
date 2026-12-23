import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import { YEAR_TICKS } from "@sovnation/engine-lib/game/Seasons";
import { WorldEventKind } from "@sovnation/engine-lib/game/WorldEvents";
import { describe, expect, test } from "vitest";
import { HereLog } from "../../../src/client/hud/here/HereLog";
import { fakeGame } from "./scene";

function book(events: object[] = []) {
  let now = 0;
  let paid: object[] = [];
  const game = Object.assign(fakeGame({ events }), {
    ticks: () => now,
    updatesSinceLastTick: () => ({ [GameUpdateType.BonusEvent]: paid }),
  });
  const log = new HereLog(game);
  return {
    log,
    tick(at: number, ...bonuses: [tile: number, who: string, gold: number][]) {
      now = at;
      paid = bonuses.map(([tile, player, gold]) => ({ tile, player, gold }));
      log.tick();
    },
  };
}

describe("what the card writes down", () => {
  test("a place's gold of the last five minutes, not in the first one", () => {
    const { log, tick } = book();
    expect(log.earned(5, "me")).toBeNull();
    tick(0, [5, "me", 100]);
    tick(200, [5, "me", 50], [6, "me", 9]);
    expect(log.earned(5, "me")).toBeNull();
    tick(600);
    expect(log.earned(5, "me")).toEqual({ gold: 150, minutes: 1 });
    expect(log.earned(7, "me")).toEqual({ gold: 0, minutes: 1 });
    tick(1300, [5, "me", 7]);
    expect(log.earned(5, "me")).toEqual({ gold: 157, minutes: 2 });
    // The first page is five minutes old.
    tick(3000);
    expect(log.earned(5, "me")).toEqual({ gold: 7, minutes: 4 });
    tick(9000);
    expect(log.earned(5, "me")!.gold).toBe(0);
  });

  test("nothing of what its last owner was paid", () => {
    const { log, tick } = book();
    tick(0, [5, "them", 100]);
    tick(700, [5, "me", 30]);
    expect(log.earned(5, "me")!.gold).toBe(30);
    expect(log.earned(5, "them")!.gold).toBe(0);
  });

  test("what ruined the harvests of the year", () => {
    const { log, tick } = book([
      { kind: WorldEventKind.Drought, startAt: 50, endAt: 90 },
      { kind: WorldEventKind.Heatwave, startAt: 50, endAt: 90 },
    ]);
    const kinds = () => [...log.ruins()].map((e) => e.kind);
    tick(10);
    expect(kinds()).toEqual([]);
    tick(60);
    expect(kinds()).toEqual([WorldEventKind.Drought]);
  });

  test("...and forgets it after twelve months", () => {
    const events = [{ kind: WorldEventKind.Drought, startAt: 50, endAt: 90 }];
    const { log, tick } = book(events);
    tick(60);
    events.length = 0;
    const later = 60 + YEAR_TICKS;
    // The event is over: only the book knows.
    (log as unknown as { game: { worldEvents: object } }).game.worldEvents = {
      all: () => [],
    };
    tick(later - 20);
    expect([...log.ruins()]).toHaveLength(1);
    tick(later);
    expect([...log.ruins()]).toHaveLength(0);
  });
});
