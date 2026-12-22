import { GameType, PlayerType } from "@sovnation/engine-api/game/GameTypes";
import { EventBus } from "@sovnation/shared/EventBus";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/client/Utils", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/client/Utils")>()),
  translateText: (key: string, params?: Record<string, string | number>) =>
    params ? `${key}:${JSON.stringify(params)}` : key,
}));

import "../../src/client/hud/layers/TutorialPanel";
import type { TutorialPanel } from "../../src/client/hud/layers/TutorialPanel";
import { PauseGameIntentEvent } from "../../src/client/Transport";
import type { UIState } from "../../src/client/UIState";
import type { UserSettings } from "../../src/client/UserSettings";
import type { GameView } from "../../src/client/view";

// Every unit is off and there are no nations, so the guide is the steps that
// always apply: spawn, attack_wilderness, attack_ratio, army_g, goal.
async function mount(startedFromScenario = false) {
  const me = { spawned: false };
  const player = {
    hasSpawned: () => me.spawned,
    isAlive: () => true,
    outgoingAttacks: () => [],
    units: () => [],
    gold: () => 0n,
    buildables: async () => [],
    nameLocation: () => ({ x: 10, y: 10 }),
  };
  const setTutorialDismissed = vi.fn();
  const panel = document.createElement("tutorial-panel") as TutorialPanel;
  panel.game = {
    config: () => ({
      isReplay: () => false,
      cityTroopIncrease: () => 150_000,
      gameConfig: () => ({}),
      isUnitDisabled: () => true,
      spawnImmunityDuration: () => 0,
    }),
    myPlayer: () => player,
    resumedFromSave: () => false,
    startedFromScenario: () => startedFromScenario,
    inSpawnPhase: () => false,
    ticks: () => 0,
    elapsedGameSeconds: () => 0,
    playerViews: () => [],
    markedPlayers: () => null,
    setOwnSpawnRing: vi.fn(),
    setMarkedPlayers: vi.fn(),
  } as unknown as GameView;
  panel.eventBus = new EventBus();
  panel.uiState = { attackRatio: 0.2 } as UIState;
  panel.userSettings = {
    tutorialDismissed: () => false,
    setTutorialDismissed,
    parsedUserKeybinds: () => ({}),
  } as unknown as UserSettings;
  document.body.appendChild(panel);

  // The panel renders once per game tick.
  const tick = async () => {
    panel.tick();
    await panel.updateComplete;
  };
  const button = (label: string) =>
    [...panel.querySelectorAll("button")].find(
      (b) =>
        b.getAttribute("aria-label") === label ||
        b.textContent?.trim() === label,
    );
  const progress = () => panel.querySelector('[role="progressbar"]');

  await tick();
  return { panel, me, setTutorialDismissed, tick, button, progress };
}

describe("TutorialPanel card", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("counts the steps with the step_counter translation", async () => {
    const { panel, progress } = await mount();
    const counter = 'tutorial.step_counter:{"current":1,"total":5}';
    expect(panel.textContent).toContain(counter);
    expect(progress()?.getAttribute("aria-valuetext")).toBe(counter);
  });

  it("keeps the same step total before and after the nations appear", async () => {
    const { panel, tick, progress } = await mount();
    // While starting places are chosen the nations hold no land yet.
    const nation = { type: () => PlayerType.Nation, isAlive: () => false };
    let choosing = true;
    const game = panel.game as unknown as Record<string, unknown>;
    game.inSpawnPhase = () => choosing;
    game.playerViews = () => [nation];
    await tick();
    // The five steps that always apply, plus the two about the nations.
    expect(progress()?.getAttribute("aria-valuemax")).toBe("7");

    choosing = false;
    nation.isAlive = () => true;
    await tick();
    expect(progress()?.getAttribute("aria-valuemax")).toBe("7");
  });

  it("fills the progress line as steps complete", async () => {
    const { me, tick, progress } = await mount();
    expect(progress()?.getAttribute("aria-valuemax")).toBe("5");
    expect(progress()?.getAttribute("aria-valuenow")).toBe("0");

    me.spawned = true;
    await tick();
    expect(progress()?.getAttribute("aria-valuenow")).toBe("1");
  });

  it("marks an informational step done on Got it and drops its actions", async () => {
    const { panel, tick, button } = await mount();
    // On to the goal, the last step.
    for (let i = 0; i < 4; i++) {
      button("tutorial.skip")!.click();
      await tick();
    }
    expect(panel.querySelector("[data-step-done]")).toBeNull();

    button("tutorial.got_it")!.click();
    await tick();
    expect(panel.querySelector("[data-step-done]")).not.toBeNull();
    expect(button("tutorial.got_it")).toBeUndefined();
    expect(button("tutorial.skip")).toBeUndefined();
  });

  it("renders one Skip and at most one primary action per step", async () => {
    const { panel, tick, button } = await mount();
    const count = (label: string) =>
      [...panel.querySelectorAll("button")].filter(
        (b) => b.textContent?.trim() === label,
      ).length;
    const actions = () => ({
      skip: count("tutorial.skip"),
      goTo: count("tutorial.go_to"),
      gotIt: count("tutorial.got_it"),
    });

    // spawn: nothing to point at or acknowledge.
    expect(actions()).toEqual({ skip: 1, goTo: 0, gotIt: 0 });
    button("tutorial.skip")!.click();
    await tick();
    // attack_wilderness: points at our own land.
    expect(actions()).toEqual({ skip: 1, goTo: 1, gotIt: 0 });
    for (let i = 0; i < 3; i++) {
      button("tutorial.skip")!.click();
      await tick();
    }
    // goal: informational.
    expect(actions()).toEqual({ skip: 1, goTo: 0, gotIt: 1 });
  });

  it("moves to the next step on Skip", async () => {
    const { panel, tick, button } = await mount();
    button("tutorial.skip")!.click();
    await tick();
    expect(panel.textContent).toContain(
      'tutorial.step_counter:{"current":2,"total":5}',
    );
  });

  it("the X closes it in one click, for good", async () => {
    const { setTutorialDismissed, tick, button, progress } = await mount();
    button("tutorial.close")!.click();
    expect(setTutorialDismissed).toHaveBeenCalledWith(true);
    // It slides away first, then is gone.
    await new Promise((r) => setTimeout(r, 300));
    await tick();
    expect(progress()).toBeNull();
  });

  it("shows the closing message and a full line once finished", async () => {
    const { panel, tick, button, progress } = await mount();
    for (let i = 0; i < 5; i++) {
      button("tutorial.skip")!.click();
      await tick();
    }
    expect(panel.textContent).toContain("tutorial.complete");
    expect(panel.textContent).not.toContain("tutorial.step_counter");
    expect(progress()?.getAttribute("aria-valuenow")).toBe("5");
    expect(button("tutorial.skip")).toBeUndefined();
  });
});

describe("TutorialPanel in a paused solo game", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  async function solo() {
    const mounted = await mount();
    const { panel } = mounted;
    const config = panel.game.config();
    (panel.game as unknown as Record<string, unknown>).config = () => ({
      ...config,
      gameConfig: () => ({ gameType: GameType.Singleplayer }),
    });
    panel.init();
    const pauses: boolean[] = [];
    panel.eventBus.on(PauseGameIntentEvent, (e) => pauses.push(e.paused));
    const note = () => panel.querySelector("[data-reading-pause]");
    return { ...mounted, pauses, note };
  }

  it("Skip shows the next step at once, without a tick", async () => {
    const { panel, button } = await solo();
    button("tutorial.skip")!.click();
    await panel.updateComplete;
    expect(panel.textContent).toContain("tutorial.step.attack_wilderness");
    button("tutorial.skip")!.click();
    await panel.updateComplete;
    expect(panel.textContent).toContain("tutorial.step.attack_ratio");
    // The city is off in this game: straight to the army.
    button("tutorial.skip")!.click();
    await panel.updateComplete;
    expect(panel.textContent).toContain("tutorial.step.army_g");
  });

  it("drops the pause note when the player resumes with P, for good", async () => {
    const { panel, tick, button, pauses, note } = await solo();
    for (let i = 0; i < 4; i++) button("tutorial.skip")!.click();
    await tick();
    expect(panel.textContent).toContain("tutorial.step.goal");
    expect(pauses).toEqual([true]);
    expect(note()).not.toBeNull();

    panel.eventBus.emit(new PauseGameIntentEvent(false));
    await panel.updateComplete;
    expect(note()).toBeNull();
    // The game goes on: the same step doesn't pause it again.
    await tick();
    expect(pauses).toEqual([true, false]);
    expect(note()).toBeNull();
    expect(panel.textContent).toContain("tutorial.step.goal");
  });

  it("still resumes a game it paused itself on Got it", async () => {
    const { tick, button, pauses, note } = await solo();
    for (let i = 0; i < 4; i++) button("tutorial.skip")!.click();
    await tick();
    button("tutorial.got_it")!.click();
    await tick();
    expect(pauses).toEqual([true, false]);
    expect(note()).toBeNull();
  });
});

describe("TutorialPanel spawn ring", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("rings the player's land while they're asked to attack", async () => {
    const { panel, tick, button } = await mount();
    // On to attack_wilderness, which points at the player's land.
    button("tutorial.skip")!.click();
    await tick();
    expect(panel.game.setOwnSpawnRing).toHaveBeenLastCalledWith(true);
  });

  it("draws no ring in a scenario, whose spawn tile marks nothing", async () => {
    const { panel, tick, button } = await mount(true);
    // On to attack_wilderness, which points at the player's land.
    button("tutorial.skip")!.click();
    await tick();
    expect(panel.game.setOwnSpawnRing).toHaveBeenLastCalledWith(false);
  });
});
