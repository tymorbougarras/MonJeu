import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MapQualityControl,
  mapQualityChoice,
  setMapQualityChoice,
} from "../../src/client/MapQuality";
import type { MapDrawQuality } from "../../src/client/render/gl/MapRenderer";

describe("MapQualityControl", () => {
  let now = 0;
  let control: MapQualityControl;
  const shown: MapDrawQuality[] = [];
  const view = { setQuality: (q: MapDrawQuality) => void shown.push(q) };

  beforeEach(() => {
    localStorage.clear();
    shown.length = 0;
    now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    control = new MapQualityControl(view);
  });
  afterEach(() => {
    control.stop();
    vi.restoreAllMocks();
  });

  const crawl = (seconds: number) => {
    for (const end = now + seconds * 1000; now < end; now += 100) {
      control.frame(now);
    }
  };

  it("draws at full quality until told otherwise", () => {
    expect(mapQualityChoice()).toBe("auto");
    expect(control.current).toBe("high");
    expect(shown).toEqual([{ scale: 1, lights: true, effects: "full" }]);
  });

  it("lowers by itself, and the next game starts there", () => {
    crawl(12);
    expect(control.current).toBe("low");
    expect(shown[shown.length - 1].lights).toBe(false);
    control.stop();
    control = new MapQualityControl(view);
    expect(control.current).toBe("low");
  });

  it("follows the setting at once and then leaves it alone", () => {
    setMapQualityChoice("medium");
    expect(control.current).toBe("medium");
    crawl(60);
    expect(control.current).toBe("medium");
    setMapQualityChoice("auto");
    expect(control.current).toBe("high");
  });

  it("says whether it can still lighten the map", () => {
    expect(control.canLighten(now)).toBe(true);
    crawl(12);
    expect(control.canLighten(now)).toBe(false);
    setMapQualityChoice("high");
    expect(control.canLighten(now)).toBe(false);
  });
});
