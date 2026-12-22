import { maps } from "@sovnation/engine-api/game/GameTypes";
import { render } from "lit";
import { afterEach, describe, expect, it, vi } from "vitest";
import fr from "../../resources/lang/fr.json";
import { renderMapDetails } from "../../src/client/components/map/MapDetails";

const STATS = {
  width: 4000,
  height: 2000,
  landPercent: 30,
  nations: 108,
  players: 60,
};

function statsShown(): string {
  const container = document.createElement("div");
  render(renderMapDetails(maps[0], STATS), container);
  return container.querySelector("[data-map-stats]")!.textContent;
}

describe('The map\'s "?" bubble', () => {
  afterEach(() => vi.unstubAllGlobals());

  it("counts players only where people play together", () => {
    expect(statsShown()).toContain("map_component.stat_players");
    vi.stubGlobal("__SOV_SOLO_ONLY__", true);
    expect(statsShown()).not.toContain("map_component.stat_players");
    expect(statsShown()).toContain("map_component.stat_nations");
  });

  it("speaks French", () => {
    const own: Record<string, string> = fr.map_component;
    for (const key of ["info", "stat_nations", "stat_land"]) {
      expect(own[key]).toBeTruthy();
    }
  });
});
