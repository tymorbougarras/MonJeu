import { afterEach, describe, expect, it, vi } from "vitest";
import {
  LOCAL_SAVES_CHANGED_EVENT,
  type LocalSavedGame,
  localSavedGames,
} from "../../src/client/LocalSavedGames";
import type { SovHome } from "../../src/client/sovnation/SovHome";
import type { UsernameInput } from "../../src/client/UsernameInput";
import "../../src/client/sovnation/SovHome";

const SAVE: LocalSavedGame = {
  id: "auto-1",
  name: "Terre",
  map: "World4000",
  tick: 4200,
  sizeBytes: 10,
  public: false,
  createdAt: new Date(0).toISOString(),
  auto: true,
};

describe("The homepage's launch buttons", () => {
  afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it("waits with a name no game can start under, and says why", async () => {
    vi.spyOn(localSavedGames, "list").mockResolvedValue([]);
    const home = document.createElement("sov-home") as SovHome;
    document.body.append(home);
    await home.updateComplete;
    const name = document.createElement("div") as unknown as UsernameInput;
    Object.assign(name, { canPlay: () => false, refuseLaunch: vi.fn() });
    const find = document.querySelector.bind(document);
    vi.spyOn(document, "querySelector").mockImplementation((what: string) =>
      what === "username-input" ? name : find(what),
    );
    const started = vi.fn();
    document.addEventListener("start-tutorial", started);
    const buttons = [
      ...home.querySelectorAll<HTMLButtonElement>(
        ".da-play, .da-home-sec, .da-home-tuto",
      ),
    ];
    for (const b of buttons) b.click();
    document.removeEventListener("start-tutorial", started);
    expect(buttons).toHaveLength(5);
    expect(name.refuseLaunch).toHaveBeenCalledTimes(5);
    expect(started).not.toHaveBeenCalled();
  });

  it("is no longer offered once its save is deleted or renamed", async () => {
    const list = vi.spyOn(localSavedGames, "list").mockResolvedValue([SAVE]);
    const home = document.createElement("sov-home") as SovHome;
    document.body.append(home);
    const offered = () => home.querySelector("[data-resume-game]") !== null;
    await vi.waitFor(() => expect(offered()).toBe(true));

    list.mockResolvedValue([{ ...SAVE, auto: false }]);
    window.dispatchEvent(new Event(LOCAL_SAVES_CHANGED_EVENT));
    await vi.waitFor(() => expect(offered()).toBe(false));
  });
});
