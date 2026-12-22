import { describe, expect, it } from "vitest";
import {
  isSnowy,
  seasonAt,
  winterAt,
  YEAR,
} from "../../../../src/client/render/gl/utils/Season";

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

describe("winter", () => {
  it("comes in turn to each side of the Earth", () => {
    expect(winterAt(0, 50)).toBeCloseTo(1);
    expect(winterAt(0, -50)).toBeCloseTo(0);
    expect(winterAt(0.5, 50)).toBeCloseTo(0);
    expect(winterAt(0.5, -50)).toBeCloseTo(1);
  });

  it("brings the snow down, and takes it back", () => {
    expect(isSnowy(0, 60)).toBe(true);
    expect(isSnowy(0.5, 60)).toBe(false);
    expect(isSnowy(0, 40)).toBe(false);
    expect(isSnowy(0.5, 80)).toBe(true);
  });
});
