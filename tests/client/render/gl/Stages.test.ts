import { describe, expect, it } from "vitest";
import {
  STAGE_LEVELS,
  stageOf,
} from "../../../../src/client/render/gl/places/Stages";

describe("stageOf", () => {
  it("changes at levels 1, 3 and 6 only", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 40].map(stageOf)).toEqual([
      1, 1, 2, 2, 2, 3, 3, 3,
    ]);
    expect(STAGE_LEVELS.map(stageOf)).toEqual([1, 2, 3]);
  });

  it("takes a building with no level yet for a new one", () => {
    expect(stageOf(0)).toBe(1);
  });
});
