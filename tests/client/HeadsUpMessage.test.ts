import { EventBus } from "@sovnation/shared/EventBus";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HeadsUpMessage } from "../../src/client/hud/layers/HeadsUpMessage";
import { AlternateViewEvent } from "../../src/client/InputHandler";
import type { GameView } from "../../src/client/view";

function dispatchPointer(
  target: EventTarget,
  type: "pointerdown" | "pointermove" | "pointerup" | "pointercancel",
  x: number,
  y: number,
): void {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(event, {
    pointerId: 1,
    button: 0,
    clientX: x,
    clientY: y,
  });
  target.dispatchEvent(event);
}

describe("HeadsUpMessage toast gestures", () => {
  let element: HeadsUpMessage;

  beforeEach(async () => {
    vi.stubGlobal("localStorage", {
      getItem: () => null,
      setItem: () => {},
    });
    if (!customElements.get("heads-up-message")) {
      customElements.define("heads-up-message", HeadsUpMessage);
    }
    element = document.createElement("heads-up-message") as HeadsUpMessage;
    document.body.appendChild(element);
    await element.updateComplete;
  });

  afterEach(() => {
    element.remove();
    vi.unstubAllGlobals();
  });

  async function showToast(): Promise<HTMLElement> {
    window.dispatchEvent(
      new CustomEvent("show-message", {
        detail: {
          message: "Connection failed",
          color: "red",
          duration: 60_000,
        },
      }),
    );
    await element.updateComplete;
    const toast = element.querySelector<HTMLElement>("[data-game-toast]");
    expect(toast).not.toBeNull();
    Object.defineProperty(toast, "setPointerCapture", { value: () => {} });
    return toast!;
  }

  it("follows a drag and snaps back below the dismissal threshold", async () => {
    const toast = await showToast();

    dispatchPointer(toast, "pointerdown", 10, 10);
    dispatchPointer(toast, "pointermove", 50, 30);
    await element.updateComplete;
    expect(
      element.querySelector<HTMLElement>("[data-game-toast-content]")?.style
        .transform,
    ).toBe("translate3d(40px, 20px, 0)");

    dispatchPointer(toast, "pointerup", 50, 30);
    await element.updateComplete;
    expect(element.querySelector("[data-game-toast]")).not.toBeNull();
    expect(
      element.querySelector<HTMLElement>("[data-game-toast-content]")?.style
        .transform,
    ).toBe("translate3d(0px, 0px, 0)");
  });

  it("dismisses the toast after dragging past the threshold", async () => {
    const toast = await showToast();

    dispatchPointer(toast, "pointerdown", 0, 0);
    dispatchPointer(toast, "pointermove", 80, 0);
    dispatchPointer(toast, "pointerup", 80, 0);
    await element.updateComplete;

    expect(element.querySelector("[data-game-toast]")).toBeNull();
  });

  it("uses the final pointer position when no move event arrives", async () => {
    const toast = await showToast();

    dispatchPointer(toast, "pointerdown", 0, 0);
    dispatchPointer(toast, "pointerup", 80, 0);
    await element.updateComplete;

    expect(element.querySelector("[data-game-toast]")).toBeNull();
  });

  it("restores the toast when the pointer gesture is cancelled", async () => {
    const toast = await showToast();

    dispatchPointer(toast, "pointerdown", 0, 0);
    dispatchPointer(toast, "pointermove", 100, 20);
    dispatchPointer(toast, "pointercancel", 100, 20);
    await element.updateComplete;

    expect(element.querySelector("[data-game-toast]")).not.toBeNull();
    expect(
      element.querySelector<HTMLElement>("[data-game-toast-content]")?.style
        .transform,
    ).toBe("translate3d(0px, 0px, 0)");
  });
});

describe("HeadsUpMessage spawn message", () => {
  const spawningGame = (tutorial: boolean) => ({
    updatesSinceLastTick: () => null,
    ticks: () => 0,
    inSpawnPhase: () => true,
    isSpawnImmunityActive: () => false,
    isCatchingUp: () => false,
    elapsedGameSeconds: () => 0,
    config: () => ({
      numSpawnPhaseTurns: () => 100,
      hasExtendedSpawnImmunity: () => false,
      isReplay: () => false,
      isIntentionalSpectator: () => false,
      isRandomSpawn: () => false,
      overtimeConfig: () => ({ enabled: false, startMinutes: 0 }),
      gameConfig: () => ({ tutorial }),
    }),
  });

  it.each([
    [false, true],
    [true, false],
  ])("in the tutorial: %s, shows it: %s", async (tutorial, shown) => {
    const element = new HeadsUpMessage();
    element.game = spawningGame(tutorial) as never;
    element.tick();
    document.body.appendChild(element);
    await element.updateComplete;
    expect(element.textContent?.includes("heads_up_message.choose_spawn")).toBe(
      shown,
    );
    element.remove();
  });

  it("leaves catch-up warnings to the health icons instead of showing a banner", async () => {
    const element = new HeadsUpMessage();
    element.game = {
      ...spawningGame(false),
      inSpawnPhase: () => false,
      isCatchingUp: () => true,
    } as never;
    for (let tick = 0; tick < 20; tick++) element.tick();
    document.body.appendChild(element);
    await element.updateComplete;
    expect(element.textContent).not.toContain("heads_up_message.catching_up");
    expect(element.querySelector(".fixed")).toBeNull();
    element.remove();
  });
});

describe("HeadsUpMessage truce", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", {
      getItem: () => null,
      setItem: () => {},
    });
    if (!customElements.get("heads-up-message")) {
      customElements.define("heads-up-message", HeadsUpMessage);
    }
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("says the truce and its end, however late the spawn phase closed", async () => {
    const state = { ticks: 505, start: 500, immune: true };
    const element = document.createElement(
      "heads-up-message",
    ) as HeadsUpMessage;
    element.game = {
      ticks: () => state.ticks,
      inSpawnPhase: () => false,
      isSpawnImmunityActive: () => state.immune,
      elapsedGameSeconds: () => state.ticks / 10,
      ticksSinceStart: () => state.ticks - state.start,
      updatesSinceLastTick: () => null,
      config: () => ({
        // Planned at 300 turns, but a solo game left it at tick 500.
        numSpawnPhaseTurns: () => 300,
        hasExtendedSpawnImmunity: () => true,
        spawnImmunityDuration: () => 1800,
        overtimeConfig: () => ({ enabled: false, startMinutes: 40 }),
        isRandomSpawn: () => false,
        isReplay: () => false,
        isIntentionalSpectator: () => false,
        gameConfig: () => ({ gameType: "Singleplayer", tutorial: false }),
      }),
    } as unknown as HeadsUpMessage["game"];
    document.body.appendChild(element);
    await element.updateComplete;

    element.tick();
    await element.updateComplete;
    expect(element.textContent).toContain(
      "heads_up_message.pvp_immunity_active",
    );
    expect(element.textContent).not.toContain("heads_up_message.truce_over");

    // The engine lifts the truce at tick 2300 (spawn at 500 + 1800).
    state.ticks = 2301;
    state.immune = false;
    element.tick();
    await element.updateComplete;
    expect(element.textContent).toContain("heads_up_message.truce_over");

    state.ticks = 2301 + 81;
    element.tick();
    await element.updateComplete;
    expect(element.textContent).not.toContain("heads_up_message.truce_over");
    element.remove();
  });
});

describe("the banner of the study view", () => {
  it("says how to leave it for as long as it is open", async () => {
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} });
    const element = document.createElement(
      "heads-up-message",
    ) as HeadsUpMessage;
    element.eventBus = new EventBus();
    const no = () => false;
    element.game = {
      inSpawnPhase: no,
      config: () => ({
        ...{ isReplay: no, isIntentionalSpectator: no, isRandomSpawn: no },
      }),
    } as unknown as GameView;
    document.body.appendChild(element);
    element.init();
    const banner = () =>
      element.querySelector<HTMLElement>('.sov-banner[data-kind="study"]');
    element.eventBus.emit(new AlternateViewEvent(true));
    await element.updateComplete;
    expect(banner()?.textContent).toContain("heads_up_message.study_view");
    element.eventBus.emit(new AlternateViewEvent(false));
    await element.updateComplete;
    expect(banner()).toBeNull();
    element.remove();
    vi.unstubAllGlobals();
  });
});
