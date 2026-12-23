import { Structures, UnitType } from "@sovnation/engine-api/game/GameTypes";
import { hasLevels } from "@sovnation/engine-lib/game/Resources";
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { BUILD_CATEGORIES } from "../../src/client/hud/BuildCategories";
import {
  nextStage,
  stageName,
  stageOf,
} from "../../src/client/hud/BuildingGrowth";

describe("a building that grows", () => {
  test("changes its name at the third step and at the sixth", () => {
    expect([1, 2, 3, 5, 6, 40].map(stageOf)).toEqual([1, 1, 2, 2, 3, 3]);
    expect(stageName(UnitType.City, 2)).toBe("unit_type.city");
    expect(stageName(UnitType.City, 3)).toBe("building_stage.city.2");
    expect(stageName(UnitType.City, 9)).toBe("building_stage.city.3");
    expect(stageName(UnitType.DefensePost, 9)).toBe("unit_type.defense_post");
  });

  test("says what it becomes next, and how far that is", () => {
    expect(nextStage(UnitType.City, 1)).toEqual({
      name: "building_stage.city.2",
      steps: 2,
    });
    expect(nextStage(UnitType.City, 5)?.steps).toBe(1);
    expect(nextStage(UnitType.City, 6)).toBeNull();
    expect(nextStage(UnitType.DefensePost, 1)).toBeNull();
  });

  test.each(["en", "fr"])("every one has its names and its gain (%s)", (l) => {
    const words = JSON.parse(
      readFileSync(`resources/lang/${l}.json`, "utf8"),
    ) as Record<string, Record<string, Record<string, string> | string>>;
    for (const { type, key } of BUILD_CATEGORIES.flatMap((c) => c.items)) {
      if (!Structures.has(type) || !hasLevels(type)) continue;
      expect(Object.keys(words.building_stage[key]), key).toEqual(["2", "3"]);
      expect(words.building_gain[key], key).toBeTruthy();
    }
  });
});
