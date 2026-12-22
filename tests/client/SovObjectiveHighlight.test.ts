import { GameMode, PlayerType } from "@sovnation/engine-api/game/GameTypes";
import { EventBus } from "@sovnation/shared/EventBus";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/client/Utils", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/client/Utils")>()),
  translateText: (key: string) => key,
}));

import "../../src/client/hud/layers/SovObjective";
import type { SovObjective } from "../../src/client/hud/layers/SovObjective";
import { TutorialHighlightEvent } from "../../src/client/hud/Tutorial";
import type { GameView } from "../../src/client/view";

describe("the goal, pointed at by the guide", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("lights up on the step that says it is here, and only then", async () => {
    const me = {
      id: () => "me",
      type: () => PlayerType.Human,
      isAlive: () => true,
      numTilesOwned: () => 5,
      displayName: () => "Me",
    };
    const goal = document.createElement("sov-objective") as SovObjective;
    goal.game = {
      config: () => ({
        overtimeConfig: () => ({ enabled: false }),
        percentageTilesOwnedToWin: () => 60,
        winLeadTenths: () => 0,
        gameConfig: () => ({ gameMode: GameMode.FFA }),
      }),
      numLandTiles: () => 100,
      numTilesWithFallout: () => 0,
      inSpawnPhase: () => false,
      gameOver: () => false,
      elapsedGameSeconds: () => 60,
      playerViews: () => [me],
      myPlayer: () => me,
    } as unknown as GameView;
    goal.eventBus = new EventBus();
    document.body.append(goal);
    goal.init();
    goal.tick();
    await goal.updateComplete;
    const lit = () => goal.querySelector(".sov-goal-btn.tutorial-highlight");
    expect(lit()).toBeNull();

    goal.eventBus.emit(new TutorialHighlightEvent("goal"));
    await goal.updateComplete;
    expect(lit()).not.toBeNull();

    goal.eventBus.emit(new TutorialHighlightEvent(null));
    await goal.updateComplete;
    expect(lit()).toBeNull();
  });
});
