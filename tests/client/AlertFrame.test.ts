import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import { EventBus } from "@sovnation/shared/EventBus";
import { LASTS } from "../../src/client/hud/danger/DangerArt";
import { DangerEvent } from "../../src/client/hud/danger/DangerWatch";
// Side-effect import: the @customElement decorator registers <alert-frame>.
import type { AlertFrame } from "../../src/client/hud/layers/AlertFrame";
import "../../src/client/hud/layers/AlertFrame";
import type { TransformHandler } from "../../src/client/TransformHandler";
import { UserSettings } from "../../src/client/UserSettings";
import type { GameView } from "../../src/client/view";

describe("alert-frame", () => {
  let frame: AlertFrame;
  let heard: DangerEvent[];
  // The updates the next tick reads.
  let updates: Partial<Record<GameUpdateType, unknown[]>>;

  const me = {
    isAlive: () => true,
    troops: () => 1000,
    outgoingAttacks: () => [],
    incomingAttacks: () => [],
  };
  const them = {
    isPlayer: () => true,
    nameLocation: () => undefined,
    territoryColor: () => ({ toRgb: () => ({ r: 10, g: 20, b: 30 }) }),
  };
  const shown = () => frame.querySelector<HTMLElement>(".danger-frame");
  const betrayed = () => {
    updates = {
      [GameUpdateType.BrokeAlliance]: [{ traitorID: 2, betrayedID: 1 }],
    };
    frame.tick();
    updates = {};
  };

  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"],
    });
    localStorage.clear();
    updates = {};
    heard = [];
    frame = document.createElement("alert-frame") as AlertFrame;
    frame.eventBus = new EventBus();
    frame.eventBus.on(DangerEvent, (e) => heard.push(e));
    frame.game = {
      ticks: () => 100,
      myPlayer: () => me,
      playerBySmallID: (id: number) => (id === 1 ? me : them),
      updatesSinceLastTick: () => updates,
    } as unknown as GameView;
    document.body.appendChild(frame);
  });

  afterEach(() => {
    frame.remove();
    vi.useRealTimers();
    localStorage.clear();
    new UserSettings().removeCached("settings.alertFrame");
  });

  it("shows on a betrayal and goes when its time is over", () => {
    expect(shown()).toBeNull();
    betrayed();
    expect(shown()).not.toBeNull();

    vi.advanceTimersByTime(LASTS.betrayal * 1000 - 100);
    expect(shown()).not.toBeNull();
    vi.advanceTimersByTime(200);
    expect(shown()).toBeNull();
    // Nothing runs while nothing threatens.
    expect(vi.getTimerCount()).toBe(0);
  });

  it("lets clicks through to the map", () => {
    betrayed();
    expect(shown()!.style.pointerEvents).toBe("none");
  });

  it("stays hidden when the alert frame setting is off", () => {
    new UserSettings().toggleAlertFrame();
    betrayed();
    expect(shown()).toBeNull();
  });

  it("tells what the danger is at once, drawn or not", () => {
    new UserSettings().toggleAlertFrame();
    betrayed();
    expect(heard.map((e) => e.threat.kind)).toEqual(["betrayal"]);
    expect(heard[0].threat.by).toBe(them);
  });

  it("says which side it lights", () => {
    const { innerWidth: w, innerHeight: h } = window;
    const at = { x: 0, y: 0 };
    (them as { nameLocation: () => unknown }).nameLocation = () => at;
    Object.assign(frame.game, {
      isValidCoord: () => true,
      ref: () => 5,
      x: () => at.x,
      y: () => at.y,
    });
    frame.transformHandler = {
      worldToScreenCoordinates: () => at,
    } as unknown as TransformHandler;
    for (const [x, y] of [
      [-w, h / 2],
      [w * 3, h / 2],
      [w / 2, h * 4],
      [w, 0],
    ]) {
      Object.assign(at, { x, y });
      betrayed();
    }
    expect(heard.map((e) => e.side)).toEqual([-1, 1, 0, 1]);
    them.nameLocation = () => undefined;
  });

  it("stops with the game", () => {
    betrayed();
    frame.dispose();
    expect(shown()).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });
});
