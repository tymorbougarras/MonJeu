import {
  ALWAYS_SNOW,
  SEASON_STEP,
  seasonAt,
  YEAR_TICKS,
} from "@sovnation/engine-lib/game/Seasons";
import { seasonsAt } from "src/client/render/gl/utils/Season";
import { describe, expect, it } from "vitest";

describe("the seasons as they are drawn", () => {
  it("never show less ice or snow than there is", () => {
    for (let t = 0; t < 2 * YEAR_TICKS; t += 61.7) {
      const drawn = seasonsAt(t);
      const real = seasonAt(t);
      for (const half of [0, 1] as const) {
        expect(drawn.ice[half]).toBeGreaterThanOrEqual(real.ice[half]);
        expect(drawn.snow[half]).toBeGreaterThanOrEqual(real.snow[half]);
        // Nor much more: a step ahead when it comes, or behind when it goes.
        const near = [t - SEASON_STEP, t, t + SEASON_STEP].map(
          (at) => seasonAt(Math.max(0, at)).ice[half],
        );
        expect(drawn.ice[half]).toBeLessThanOrEqual(Math.max(...near));
      }
    }
  });

  it("come and go without a jump", () => {
    let last = seasonsAt(0);
    for (let t = 5; t < 2 * YEAR_TICKS; t += 5) {
      const now = seasonsAt(t);
      for (const half of [0, 1] as const) {
        expect(Math.abs(now.ice[half] - last.ice[half])).toBeLessThan(1);
        expect(Math.abs(now.snow[half] - last.snow[half])).toBeLessThan(1);
      }
      last = now;
    }
  });

  it("begin in spring, the north thawed", () => {
    const first = seasonsAt(0);
    expect(first.year).toBeCloseTo(0.31);
    expect(first.snow[0]).toBe(ALWAYS_SNOW);
  });

  it("stand still in a game without any", () => {
    const { year, snow, ice, forever } = seasonsAt(null);
    expect(year).toBe(0.4);
    expect(snow).toEqual([ALWAYS_SNOW, ALWAYS_SNOW]);
    expect(Math.max(...ice)).toBeLessThan(0);
    expect(forever).toBeLessThan(0);
  });
});
