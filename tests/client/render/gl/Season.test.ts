import { describe, expect, it } from "vitest";
import { seasonAt, YEAR } from "../../../../src/client/render/gl/utils/Season";

describe("seasonAt", () => {
  it("begins in spring and goes round the year", () => {
    expect(seasonAt(0)).toBeGreaterThan(0.2);
    expect(seasonAt(0)).toBeLessThan(0.45);
    expect(seasonAt(YEAR / 4)).toBeCloseTo(seasonAt(0) + 0.25);
    expect(seasonAt(YEAR)).toBeCloseTo(seasonAt(0));
  });

  it("stays within the year", () => {
    for (let s = 0; s < 3 * YEAR; s += 37) {
      expect(seasonAt(s)).toBeGreaterThanOrEqual(0);
      expect(seasonAt(s)).toBeLessThan(1);
    }
  });
});
