import { afterEach, describe, expect, it, vi } from "vitest";
import {
  LOCAL_SAVES_CHANGED_EVENT,
  type LocalSavedGame,
  localSavedGames,
} from "../../src/client/LocalSavedGames";
import type { SovHome } from "../../src/client/sovnation/SovHome";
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

describe("The homepage's unfinished game", () => {
  afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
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
