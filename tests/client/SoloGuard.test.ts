import { GameType } from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import { EventBus } from "@sovnation/shared/EventBus";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/client/ClientEnv", async (importOriginal) => {
  const mod =
    await importOriginal<typeof import("../../src/client/ClientEnv")>();
  mod.ClientEnv.gitCommit = () => "DEV";
  return mod;
});

import {
  LEAVE_SAVE_AT_MOST_MS,
  leaveQuestionKey,
  leaveWarningArmed,
  saveBeforeLeaving,
} from "../../src/client/LeaveWarning";
import {
  AUTOSAVE_AT_MOST_MS,
  AUTOSAVE_EVERY_MS,
  SoloGuard,
} from "../../src/client/sovnation/SoloGuard";
import { KeepPlayingEvent } from "../../src/client/story/StoryEvents";
import { PauseGameIntentEvent } from "../../src/client/Transport";
import type { GameView } from "../../src/client/view/GameView";

const SNAPSHOT = new Uint8Array([1, 2, 3]);

describe("SoloGuard", () => {
  let state: {
    ticks: number;
    alive: boolean;
    spawnPhase: boolean;
    over: boolean;
    pause: boolean | null;
    gameMap: string;
  };
  let now: number;
  let hidden: boolean;
  let pauses: boolean[];
  let guard: SoloGuard;
  let eventBus: EventBus;
  const saves = { autosave: vi.fn(), remove: vi.fn() };
  /** How long the engine takes to write a save. */
  let saveTakes: number;

  function create() {
    const game = {
      config: () => ({
        gameConfig: () => ({
          gameType: GameType.Singleplayer,
          gameMap: state.gameMap,
        }),
        isReplay: () => false,
      }),
      ticks: () => state.ticks,
      gameOver: () => state.over,
      inSpawnPhase: () => state.spawnPhase,
      resumedFromSave: () => false,
      myPlayer: () => ({ hasSpawned: () => true, isAlive: () => state.alive }),
      updatesSinceLastTick: () => ({
        [GameUpdateType.GamePaused]:
          state.pause === null ? [] : [{ paused: state.pause }],
      }),
      worker: {
        snapshot: vi.fn(async () => {
          now += saveTakes;
          return SNAPSHOT;
        }),
      },
    } as unknown as GameView;
    eventBus = new EventBus();
    eventBus.on(PauseGameIntentEvent, (e) => pauses.push(e.paused));
    guard = new SoloGuard(game, eventBus, "game1", saves, () => now);
    guard.start();
  }

  /** One tick, `ms` later. */
  async function tick(ms = 100, pause: boolean | null = null) {
    now += ms;
    state.ticks += ms / 100;
    state.pause = pause;
    guard.update();
    for (let i = 0; i < 5; i++) await Promise.resolve();
  }

  function showTab(visible: boolean) {
    hidden = !visible;
    document.dispatchEvent(new Event("visibilitychange"));
  }

  beforeEach(() => {
    state = {
      ticks: 500,
      alive: true,
      spawnPhase: false,
      over: false,
      pause: null,
      gameMap: "World",
    };
    now = 0;
    saveTakes = 0;
    hidden = false;
    pauses = [];
    saves.autosave.mockReset().mockResolvedValue({ id: "game1" });
    saves.remove.mockReset().mockResolvedValue(true);
    vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
    create();
  });

  afterEach(() => {
    guard.stop();
    vi.restoreAllMocks();
  });

  it("saves the game every minute, under the same id", async () => {
    await tick();
    expect(saves.autosave).not.toHaveBeenCalled();
    await tick(AUTOSAVE_EVERY_MS);
    expect(saves.autosave).toHaveBeenCalledTimes(1);
    expect(saves.autosave.mock.calls[0].slice(0, 2)).toEqual([
      "game1",
      SNAPSHOT,
    ]);
    await tick(AUTOSAVE_EVERY_MS / 2);
    expect(saves.autosave).toHaveBeenCalledTimes(1);
    await tick(AUTOSAVE_EVERY_MS / 2);
    expect(saves.autosave).toHaveBeenCalledTimes(2);
  });

  it("saves less often where a save takes long", async () => {
    saveTakes = 300;
    await tick();
    await tick(AUTOSAVE_EVERY_MS);
    expect(saves.autosave).toHaveBeenCalledTimes(1);
    await tick(AUTOSAVE_EVERY_MS);
    expect(saves.autosave).toHaveBeenCalledTimes(1);
    await tick(2 * AUTOSAVE_EVERY_MS);
    expect(saves.autosave).toHaveBeenCalledTimes(2);

    // Never less than every five minutes, however slow the PC.
    saveTakes = 5000;
    await tick(AUTOSAVE_AT_MOST_MS);
    expect(saves.autosave).toHaveBeenCalledTimes(3);
    await tick(AUTOSAVE_AT_MOST_MS - 1000);
    expect(saves.autosave).toHaveBeenCalledTimes(3);
    await tick(1000);
    expect(saves.autosave).toHaveBeenCalledTimes(4);
  });

  it("saves at a pause, unless the game has hardly moved", async () => {
    await tick();
    await tick(1000, true);
    expect(saves.autosave).not.toHaveBeenCalled();
    await tick(100, false);
    await tick(20_000);
    await tick(100, true);
    expect(saves.autosave).toHaveBeenCalledTimes(1);
  });

  it("saves the game the player leaves, however fresh, and says so", async () => {
    expect(leaveQuestionKey()).toBe("help_modal.exit_confirmation");
    await tick();
    await tick(2000);
    expect(saves.autosave).not.toHaveBeenCalled();
    expect(leaveQuestionKey()).toBe("sovnation.leave_saved");
    await saveBeforeLeaving();
    expect(saves.autosave).toHaveBeenCalledTimes(1);
    expect(saves.autosave.mock.calls[0][2].tick).toBe(state.ticks);
    // Nothing new to keep.
    await saveBeforeLeaving();
    expect(saves.autosave).toHaveBeenCalledTimes(1);
  });

  it("never holds the player who leaves for long", async () => {
    await tick();
    await tick(2000);
    saves.autosave.mockReturnValue(new Promise(() => {}));
    vi.useFakeTimers();
    try {
      const left = vi.fn();
      void saveBeforeLeaving().then(left);
      await vi.advanceTimersByTimeAsync(LEAVE_SAVE_AT_MOST_MS - 1);
      expect(left).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(left).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("doesn't promise a save this browser refuses", async () => {
    saves.autosave.mockResolvedValue("request_failed");
    await tick();
    await tick(AUTOSAVE_EVERY_MS);
    await tick();
    expect(leaveQuestionKey()).toBe("help_modal.exit_confirmation");
  });

  it("warns before leaving while the game can still be lost", async () => {
    expect(leaveWarningArmed()).toBe(false);
    await tick();
    expect(leaveWarningArmed()).toBe(true);
    guard.stop();
    expect(leaveWarningArmed()).toBe(false);
  });

  it.each([
    ["the player is out", () => (state.alive = false)],
    ["the game is won", () => (state.over = true)],
  ])("has nothing left to keep once %s", async (_, end) => {
    await tick();
    end();
    await tick();
    expect(leaveWarningArmed()).toBe(false);
    expect(saves.remove).toHaveBeenCalledWith("game1");
    expect(leaveQuestionKey()).toBe("help_modal.exit_confirmation");
    await tick(AUTOSAVE_EVERY_MS);
    expect(saves.autosave).not.toHaveBeenCalled();
    expect(saves.remove).toHaveBeenCalledTimes(1);
  });

  it("keeps the game of a winner who plays on, until they are out", async () => {
    await tick();
    state.over = true;
    await tick();
    expect(saves.remove).toHaveBeenCalledTimes(1);
    // The end screen is up: nothing is written behind it.
    await tick(AUTOSAVE_EVERY_MS + 100);
    expect(saves.autosave).not.toHaveBeenCalled();

    eventBus.emit(new KeepPlayingEvent());
    await tick();
    expect(leaveWarningArmed()).toBe(true);
    expect(saves.autosave).not.toHaveBeenCalled();
    await tick(AUTOSAVE_EVERY_MS + 100);
    expect(saves.autosave).toHaveBeenCalledTimes(1);
    expect(saves.autosave.mock.calls[0][0]).toBe("game1");

    state.alive = false;
    await tick();
    expect(leaveWarningArmed()).toBe(false);
    expect(saves.remove).toHaveBeenCalledTimes(2);
  });

  it("warns, but saves nothing, in a game a save can't hold", async () => {
    guard.stop();
    state.gameMap = "Custom";
    create();
    await tick();
    await tick(AUTOSAVE_EVERY_MS);
    expect(leaveWarningArmed()).toBe(true);
    expect(saves.autosave).not.toHaveBeenCalled();
  });

  it("pauses in a hidden tab and goes on when it is back", async () => {
    await tick();
    showTab(false);
    expect(pauses).toEqual([true]);
    showTab(true);
    expect(pauses).toEqual([true, false]);
  });

  it("leaves a game the player had paused as it was", async () => {
    await tick(100, true);
    showTab(false);
    showTab(true);
    expect(pauses).toEqual([]);
  });

  it("doesn't pause the choice of a country", async () => {
    state.spawnPhase = true;
    showTab(false);
    expect(pauses).toEqual([]);
  });
});
