import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type CheatArrival,
  hasCheatArrival,
  liftCurtain,
  restartFrom,
  takeCheatArrival,
} from "../../../src/client/cheats/CheatRestart";
import { cheatStore } from "../../../src/client/cheats/CheatStore";

const SNAPSHOT = new Uint8Array([1, 2, 3]);
const ARRIVAL: CheatArrival = {
  curtain: "Retour à la minute 12",
  welcome: "Te revoilà.",
  camera: { x: 100, y: 200, scale: 1.5 },
  speed: 1,
  paused: true,
  tab: "time",
  autosaveID: "auto",
};
const CURTAIN = "data-cheat-curtain";

describe("leaving a game for another state of it", () => {
  let next: Uint8Array | undefined;
  const reload = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    next = undefined;
    reload.mockClear();
    sessionStorage.clear();
    vi.spyOn(cheatStore, "keepNext").mockImplementation(async (s) => {
      next = s;
    });
    vi.spyOn(cheatStore, "takeNext").mockImplementation(async () => {
      const s = next;
      next = undefined;
      return s;
    });
    Object.defineProperty(window, "location", {
      value: { pathname: "/", reload },
      writable: true,
      configurable: true,
    });
  });
  afterEach(() => {
    liftCurtain();
    vi.runAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("loads the page again behind a curtain, once it is down", async () => {
    const gone = restartFrom(SNAPSHOT, ARRIVAL, "data:image/jpeg,x");
    expect(document.documentElement.getAttribute(CURTAIN)).toBe(
      ARRIVAL.curtain,
    );
    await vi.advanceTimersByTimeAsync(100);
    expect(reload).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    await gone;
    expect(reload).toHaveBeenCalledOnce();
    expect(hasCheatArrival()).toBe(true);
  });

  it("the next page gets the game and the place, once", async () => {
    const gone = restartFrom(SNAPSHOT, ARRIVAL, null);
    await vi.runAllTimersAsync();
    await gone;
    expect(await takeCheatArrival()).toEqual({
      snapshot: SNAPSHOT,
      arrival: ARRIVAL,
    });
    // A reload after that is an ordinary one.
    expect(hasCheatArrival()).toBe(false);
    await expect(takeCheatArrival()).rejects.toThrow("no game to go on with");
  });

  it("stays in the game when it can't be kept", async () => {
    vi.mocked(cheatStore.keepNext).mockRejectedValue(new Error("no room"));
    const gone = restartFrom(SNAPSHOT, ARRIVAL, null);
    const failed = expect(gone).rejects.toThrow("no room");
    await vi.runAllTimersAsync();
    await failed;
    expect(reload).not.toHaveBeenCalled();
    expect(hasCheatArrival()).toBe(false);
    expect(document.documentElement.hasAttribute(CURTAIN)).toBe(false);
  });
});
