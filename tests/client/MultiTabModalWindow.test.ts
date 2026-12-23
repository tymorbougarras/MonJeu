import { GameType } from "@sovnation/engine-api/game/GameTypes";
import { GameEnv } from "@sovnation/shared/configuration/Env";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ClientEnv } from "../../src/client/ClientEnv";
import "../../src/client/hud/layers/MultiTabModal";
import type { MultiTabModal } from "../../src/client/hud/layers/MultiTabModal";

vi.mock("../../src/client/Utils", async (original) => ({
  ...(await original<typeof import("../../src/client/Utils")>()),
  translateText: (key: string) => key,
}));

const LOCK = "multi-tab-lock";

/** What another tab of the browser does: its mark, and the news of it. */
function otherTabPlays(): void {
  const newValue = JSON.stringify({ owner: "other", timestamp: Date.now() });
  localStorage.setItem(LOCK, newValue);
  window.dispatchEvent(new StorageEvent("storage", { key: LOCK, newValue }));
}
const owner = () => JSON.parse(localStorage.getItem(LOCK) ?? "{}").owner;
const question = () => document.querySelector(".da-ask:not([data-leaving])");

describe("a game open in two tabs", () => {
  let modal: MultiTabModal;
  let alive: boolean;
  let gameType: GameType;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(ClientEnv, "env").mockReturnValue(GameEnv.Prod);
    localStorage.clear();
    alive = true;
    gameType = GameType.Private;
    modal = document.createElement("multi-tab-modal") as MultiTabModal;
    modal.game = {
      inSpawnPhase: () => false,
      config: () => ({
        gameConfig: () => ({ gameType }),
        isReplay: () => false,
      }),
      myPlayer: () => ({ isAlive: () => alive }),
    } as never;
    document.body.append(modal);
  });

  afterEach(() => {
    modal.remove();
    document.body.replaceChildren();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("says so and nothing it can't know", async () => {
    modal.tick();
    otherTabPlays();
    await modal.updateComplete;
    const text = question()?.textContent;
    expect(text).toContain("multi_tab.title");
    expect(text).toContain("multi_tab.elsewhere");
    expect(text).toContain("multi_tab.play_here");
    expect(text).not.toMatch(/\d+\.\d+\.\d+/);
  });

  it("goes on here at the player's word: the other tab waits", async () => {
    modal.tick();
    const mine = owner();
    otherTabPlays();
    await modal.updateComplete;
    question()!.querySelector<HTMLElement>("[data-ask-confirm]")!.click();
    await modal.updateComplete;
    expect(question()).toBeNull();
    expect(owner()).toBe(mine);
    vi.advanceTimersByTime(5_000);
    await modal.updateComplete;
    expect(question()).toBeNull();
  });

  it("stays while the other tab plays, leaves by itself once it is closed", async () => {
    modal.tick();
    for (let i = 0; i < 20; i++) {
      otherTabPlays();
      vi.advanceTimersByTime(1_000);
    }
    await modal.updateComplete;
    expect(question()).not.toBeNull();
    localStorage.removeItem(LOCK);
    vi.advanceTimersByTime(1_000);
    await modal.updateComplete;
    expect(question()).toBeNull();
  });

  it("takes the game back from a tab that stopped answering", async () => {
    modal.tick();
    const mine = owner();
    otherTabPlays();
    vi.advanceTimersByTime(5_000);
    await modal.updateComplete;
    expect(question()).toBeNull();
    expect(owner()).toBe(mine);
  });

  it("keeps no tab waiting for a player who is out, nor in solo", async () => {
    modal.tick();
    expect(owner()).toBeDefined();
    alive = false;
    modal.tick();
    expect(owner()).toBeUndefined();
    otherTabPlays();
    await modal.updateComplete;
    expect(question()).toBeNull();

    localStorage.clear();
    alive = true;
    gameType = GameType.Singleplayer;
    modal.tick();
    expect(owner()).toBeUndefined();
  });
});
