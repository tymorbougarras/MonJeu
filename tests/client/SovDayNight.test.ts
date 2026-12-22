import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/client/Utils", () => ({
  translateText: (key: string) => key,
}));

import { setMapQualityChoice } from "../../src/client/MapQuality";
import "../../src/client/sovnation/SovDayNight";
import type { SovDayNight } from "../../src/client/sovnation/SovDayNight";

describe("the day and night picker", () => {
  let picker: SovDayNight;

  async function open(): Promise<void> {
    picker = document.createElement("sov-day-night") as SovDayNight;
    document.body.append(picker);
    await picker.updateComplete;
  }
  const line = () =>
    picker.querySelector(".sn-daynight-desc")!.textContent!.trim();

  afterEach(() => {
    picker.remove();
    localStorage.clear();
  });

  it("says what the choice does while the map has lights", async () => {
    await open();
    expect(line()).toBe("sovnation.day_night_cycle_desc");
  });

  it("says that a map in low quality has neither day nor night", async () => {
    setMapQualityChoice("low");
    await open();
    expect(line()).toBe("sovnation.day_night_no_lights");
    // Changed on the same screen: the line follows.
    setMapQualityChoice("medium");
    await picker.updateComplete;
    expect(line()).toBe("sovnation.day_night_cycle_desc");
  });

  it("says so when the automatic quality had to come down to low", async () => {
    localStorage.setItem("sovnation:map-quality-auto", "low");
    await open();
    expect(line()).toBe("sovnation.day_night_no_lights");
  });
});
