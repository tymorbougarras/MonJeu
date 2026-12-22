import { EventBus } from "@sovnation/shared/EventBus";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  ReplayPanel,
  ShowReplayPanelEvent,
} from "../../src/client/hud/layers/ReplayPanel";
import { SovObjective } from "../../src/client/hud/layers/SovObjective";
import { SovRanking } from "../../src/client/hud/layers/SovRanking";
import { UnitDisplay } from "../../src/client/hud/layers/UnitDisplay";
import { foldForOthers, PanelOpenedEvent } from "../../src/client/hud/OnePanel";
import { UIState } from "../../src/client/UIState";

describe("one panel open at a time", () => {
  let eventBus: EventBus;
  let speed: ReplayPanel;
  let goal: SovObjective;
  let ranking: SovRanking;

  beforeEach(() => {
    eventBus = new EventBus();
    speed = new ReplayPanel();
    goal = new SovObjective();
    ranking = new SovRanking();
    for (const panel of [speed, goal, ranking]) {
      panel.eventBus = eventBus;
      panel.init();
    }
  });

  afterEach(() => vi.restoreAllMocks());

  const open = () => ({
    speed: speed.visible,
    goal: goal["open"],
    ranking: ranking["open"],
  });

  test("a panel folds when another opens, never for itself", () => {
    const fold = vi.fn();
    foldForOthers(eventBus, "goal", fold);
    eventBus.emit(new PanelOpenedEvent("goal"));
    expect(fold).not.toHaveBeenCalled();
    eventBus.emit(new PanelOpenedEvent("speed"));
    expect(fold).toHaveBeenCalledTimes(1);
  });

  test("the speeds, the goal and the ranking take each other's place", () => {
    eventBus.emit(new ShowReplayPanelEvent(true, true));
    expect(open()).toEqual({ speed: true, goal: false, ranking: false });
    goal["toggle"]();
    expect(open()).toEqual({ speed: false, goal: true, ranking: false });
    ranking["setOpen"](true);
    eventBus.emit(new PanelOpenedEvent("ranking"));
    expect(open()).toEqual({ speed: false, goal: false, ranking: true });
    eventBus.emit(new ShowReplayPanelEvent(true, true));
    expect(open()).toEqual({ speed: true, goal: false, ranking: false });
  });

  test("closing a panel leaves the others alone", () => {
    eventBus.emit(new ShowReplayPanelEvent(true, true));
    eventBus.emit(new ShowReplayPanelEvent(false, true));
    goal["toggle"]();
    eventBus.emit(new ShowReplayPanelEvent(false, true));
    expect(open()).toEqual({ speed: false, goal: true, ranking: false });
  });

  test("the build list closes for another panel and puts its unit down", () => {
    const uiState = { buildCategory: 4, ghostStructure: null } as UIState;
    const bar = new UnitDisplay();
    bar.eventBus = eventBus;
    bar.uiState = uiState;
    const setGhostStructure = vi.fn();
    bar["inputHandler"] = { setGhostStructure } as never;
    bar["listenToPanels"]();
    eventBus.emit(new PanelOpenedEvent("operations"));
    expect(uiState.buildCategory).toBeNull();
    expect(setGhostStructure).toHaveBeenCalledWith(null);
    // And opening a list folds the rest.
    goal["toggle"]();
    bar["openCategory"](0);
    expect(uiState.buildCategory).toBe(0);
    expect(open().goal).toBe(false);
  });
});
