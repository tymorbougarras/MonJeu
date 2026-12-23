import { GameType } from "@sovnation/engine-api/game/GameTypes";
import { EventBus } from "@sovnation/shared/EventBus";
import { describe, expect, it, vi } from "vitest";
import type { OfIcon } from "../../src/client/components/OfIcon";
import { gamePortal } from "../../src/client/GamePortal";
import "../../src/client/hud/layers/GameRightSidebar";
import type { GameRightSidebar } from "../../src/client/hud/layers/GameRightSidebar";
import {
  ReplayPanel,
  ShowReplayPanelEvent,
} from "../../src/client/hud/layers/ReplayPanel";
import { PauseGameIntentEvent } from "../../src/client/Transport";
import type { GameView } from "../../src/client/view";

type TestSidebar = GameRightSidebar & { updateComplete: Promise<unknown> };

async function mount(resumedFromSave: boolean) {
  const config = {
    gameConfig: () => ({ gameType: GameType.Singleplayer }),
    doomsdayClockConfig: () => ({ enabled: false }),
    overtimeConfig: () => ({ enabled: false, startMinutes: 0 }),
    isReplay: () => false,
    seasons: () => false,
    listed: false,
  };
  const el = document.createElement("game-right-sidebar") as TestSidebar;
  el.game = {
    config: () => config,
    inSpawnPhase: () => false,
    elapsedGameSeconds: () => 0,
    myPlayer: () => undefined,
    gameID: () => "test-game",
    resumedFromSave: () => resumedFromSave,
  } as unknown as GameView;
  el.eventBus = new EventBus();
  el.init();
  document.body.appendChild(el);
  await el.updateComplete;
  return el;
}

const pauseButton = (el: TestSidebar) =>
  el.renderRoot.querySelector<OfIcon>(
    'of-icon[name="play"], of-icon[name="pause"]',
  )!;

describe("GameRightSidebar on a resumed save", () => {
  it("shows Play, since LocalServer opens the game paused", async () => {
    vi.spyOn(gamePortal, "gameplayStart").mockImplementation(async () => {});
    const el = await mount(true);
    expect(pauseButton(el).name).toBe("play");

    const intents: boolean[] = [];
    el.eventBus.on(PauseGameIntentEvent, (e) => intents.push(e.paused));
    pauseButton(el).parentElement!.click();
    expect(intents).toEqual([false]);
  });

  it("shows Pause in a new game", async () => {
    const el = await mount(false);
    expect(pauseButton(el).name).toBe("pause");
  });
});

describe("the pause button", () => {
  it("answers at once and is not undone by a late echo of the game", async () => {
    const el = await mount(false);
    pauseButton(el).parentElement!.click();
    await el.updateComplete;
    expect(pauseButton(el).name).toBe("play");
    expect(pauseButton(el).parentElement!.classList).toContain("is-on");
    pauseButton(el).parentElement!.click();
    await el.updateComplete;
    expect(pauseButton(el).name).toBe("pause");
  });
});

describe("the speed panel", () => {
  it("closes on Escape, and one click opens it again", async () => {
    const el = await mount(false);
    const panel = new ReplayPanel();
    panel.eventBus = el.eventBus;
    panel.game = el.game;
    panel.init();
    document.body.appendChild(panel);
    const shown: boolean[] = [];
    el.eventBus.on(ShowReplayPanelEvent, (e) => shown.push(e.visible));
    const escape = () =>
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    const speed = el.renderRoot.querySelector<OfIcon>(
      'of-icon[name="speed"]',
    )!.parentElement!;

    speed.click();
    expect(panel.visible).toBe(true);
    escape();
    expect(panel.visible).toBe(false);
    escape();
    speed.click();
    expect(panel.visible).toBe(true);
    expect(shown).toEqual([true, false, true]);
    panel.remove();
  });
});
