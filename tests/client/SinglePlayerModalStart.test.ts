import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { SOLO_FINALE_MINUTE } from "@sovnation/shared/SovRules";
import { render } from "lit";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../src/client/Cosmetics", () => ({
  getPlayerCosmetics: vi.fn(async () => ({})),
}));

vi.mock("../../src/client/CrazyGamesSDK", () => ({
  crazyGamesSDK: {
    isOnCrazyGames: vi.fn(() => false),
    requestMidgameAd: vi.fn(async () => {}),
  },
}));

vi.mock("../../src/client/TerrainMapFileLoader", () => ({
  terrainMapFileLoader: { getMapData: vi.fn() },
}));

// Side-effect import so the custom element registers (a type-only import
// would be elided and createElement would return an inert element).
import "../../src/client/SinglePlayerModal";
import { terrainMapFileLoader } from "../../src/client/TerrainMapFileLoader";

function createModal(): any {
  return document.createElement("single-player-modal") as any;
}

describe("SinglePlayerModal start", () => {
  it("carries the selected team count and validated disabled units into the join-lobby config", async () => {
    const modal = createModal();
    const events: any[] = [];
    modal.addEventListener("join-lobby", (e: Event) =>
      events.push((e as CustomEvent).detail),
    );

    // Selection arrives via the game-config-settings child event.
    modal.handleConfigTeamCountSelected(
      new CustomEvent("team-count-selected", { detail: { count: 4 } }),
    );
    // One real unit and one junk entry: the start path must keep only
    // values that are actual UnitTypes.
    modal.disabledUnits = [UnitType.Warship, "Bogus"];

    await modal.startGame();

    expect(events).toHaveLength(1);
    expect(events[0].source).toBe("singleplayer");
    const config = events[0].gameStartInfo.config;
    expect(config.playerTeams).toBe(4);
    expect(config.disabledUnits).toEqual([UnitType.Warship]);
  });

  /** Starts, and gives the config the game gets. */
  async function startedConfig(modal: any): Promise<any> {
    let config: any;
    modal.addEventListener("join-lobby", (e: Event) => {
      config = (e as CustomEvent).detail.gameStartInfo.config;
    });
    await modal.startGame();
    return config;
  }

  describe("nations", () => {
    const manifest = (load: () => Promise<unknown>) =>
      vi
        .mocked(terrainMapFileLoader.getMapData)
        .mockReturnValue({ manifest: load } as any);

    it("waits for the map's countries when Start is pressed before they are known", async () => {
      let arrive!: (m: unknown) => void;
      manifest(() => new Promise((resolve) => (arrive = resolve)));
      const modal = createModal();
      const started = startedConfig(modal);
      await vi.waitFor(() => expect(arrive).toBeDefined());
      arrive({ nations: Array(108).fill({}) });
      expect((await started).nations).toBe("default");
    });

    it("keeps the map's countries when their list can't be read", async () => {
      manifest(() => Promise.reject(new Error("offline")));
      expect((await startedConfig(createModal())).nations).toBe("default");
    });

    it("still starts without any when the player asked for none", async () => {
      const modal = createModal();
      modal.defaultNationCount = 108;
      modal.nations = 0;
      expect((await startedConfig(modal)).nations).toBe("disabled");
    });
  });

  describe("a ticked option with an empty or impossible number", () => {
    /** The typed text, as the field gives it once the player leaves it. */
    const entry = (typed: string) => {
      const target = Object.assign(document.createElement("input"), {
        value: typed,
      });
      return { target } as unknown as Event & { target: HTMLInputElement };
    };

    it("keeps the gold it showed before, on screen and in the game", async () => {
      const modal = createModal();
      modal.handleStartingGoldToggle(true, 5);
      const gold = entry("2000");
      modal.handleStartingGoldValueChanges(gold);
      expect(gold.target.value).toBe("5");

      modal.handleGoldMultiplierToggle(true, 3);
      const multiplier = entry("");
      modal.handleGoldMultiplierValueChanges(multiplier);
      expect(multiplier.target.value).toBe("3");

      const config = await startedConfig(modal);
      expect(config.startingGold).toBe(5_000_000);
      expect(config.goldMultiplier).toBe(3);
    });

    it("keeps the overtime minute, and shows it again", async () => {
      const modal = createModal();
      modal.handleOvertimeToggle(true, 40);
      const minutes = entry("");
      modal.handleOvertimeMinutesInput(minutes);
      // Still typing: the field stays empty.
      expect(minutes.target.value).toBe("");
      modal.handleOvertimeMinutesChange(minutes);
      expect(minutes.target.value).toBe("40");
      expect((await startedConfig(modal)).overtime.startMinutes).toBe(40);
    });
  });

  it("ticks overtime back at its own default minute", () => {
    const container = document.createElement("div");
    render(createModal().renderBody(), container);
    const settings = container.querySelector("game-config-settings") as any;
    const cards = document.createElement("div");
    render(settings.settings.options.inputCards, cards);
    const overtime = [...cards.querySelectorAll("toggle-input-card")].find(
      (card: any) => card.labelKey === "game_settings.overtime",
    ) as any;
    expect(overtime.defaultInputValue).toBe(SOLO_FINALE_MINUTE);
  });
});
