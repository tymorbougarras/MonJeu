import {
  type BuildableUnit,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { EventBus } from "@sovnation/shared/EventBus";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GrowthTipController } from "../../../src/client/controllers/GrowthTipController";
import { GoToPositionEvent } from "../../../src/client/TransformHandler";
import { SendUpgradeStructureIntentEvent } from "../../../src/client/Transport";
import type { UIState } from "../../../src/client/UIState";
import type { ToastAction } from "../../../src/client/Utils";

describe("GrowthTipController", () => {
  let gold: bigint;
  let seconds: number;
  let cities: number;
  let ui: UIState;
  let eventBus: EventBus;
  let said: { message: string; action: ToastAction }[];
  const heard = (e: Event) => said.push((e as CustomEvent).detail);

  const city = (id: number) => ({
    id: () => id,
    type: () => UnitType.City,
    level: () => 1,
    tile: () => id,
    isUnderConstruction: () => false,
    markedForDeletion: () => false,
  });

  function newGame() {
    const me = {
      isAlive: () => true,
      gold: () => gold,
      units: () => Array.from({ length: cities }, (_, i) => city(i + 1)),
      buildables: async () =>
        [
          { type: UnitType.City, cost: 100n, upgradeCosts: [100n] },
        ] as unknown as BuildableUnit[],
    };
    const controller = new GrowthTipController(
      {
        x: (t: number) => t,
        y: () => 7,
        myPlayer: () => me,
        elapsedGameSeconds: () => seconds,
        config: () => ({ gameConfig: () => ({}) }),
      } as never,
      eventBus,
      ui,
    );
    controller.init();
    return controller;
  }

  const passes = async (controller: GrowthTipController) => {
    for (let i = 0; i < 4; i++) {
      controller.tick();
      await vi.advanceTimersByTimeAsync(2000);
    }
  };

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    gold = 500n;
    seconds = 300;
    cities = 2;
    said = [];
    ui = {
      attackRatio: 0.2,
      ghostStructure: null,
      rocketDirectionUp: false,
      upgradeMultiplier: 1,
    };
    eventBus = new EventBus();
    window.addEventListener("show-message", heard);
  });

  afterEach(() => {
    window.removeEventListener("show-message", heard);
    vi.useRealTimers();
  });

  it("says it once a game, and shows the city", async () => {
    const seen: GoToPositionEvent[] = [];
    eventBus.on(GoToPositionEvent, (e) => seen.push(e));
    const controller = newGame();
    await passes(controller);
    await passes(controller);
    expect(said).toHaveLength(1);
    said[0].action.run();
    expect(seen).toEqual([new GoToPositionEvent(1, 7)]);
    await passes(newGame());
    expect(said).toHaveLength(2);
  });

  it("waits for the time, two cities, the gold and free hands", async () => {
    const controller = newGame();
    seconds = 100;
    await passes(controller);
    seconds = 300;
    cities = 1;
    await passes(controller);
    cities = 2;
    gold = 50n;
    await passes(controller);
    gold = 500n;
    ui.ghostStructure = UnitType.Port;
    await passes(controller);
    expect(said).toHaveLength(0);
    ui.ghostStructure = null;
    await passes(controller);
    expect(said).toHaveLength(1);
  });

  it("never tells who has already enlarged a building, nor the next game", async () => {
    const controller = newGame();
    eventBus.emit(new SendUpgradeStructureIntentEvent(1, UnitType.City, 1));
    await passes(controller);
    await passes(newGame());
    expect(said).toHaveLength(0);
  });
});
