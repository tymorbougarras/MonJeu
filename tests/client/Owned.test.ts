import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { hasLevels } from "@sovnation/engine-lib/game/Resources";
import { describe, expect, test } from "vitest";
import en from "../../resources/lang/en.json";
import fr from "../../resources/lang/fr.json";
import { BUILD_CATEGORIES } from "../../src/client/hud/BuildCategories";
import { ownedKinds } from "../../src/client/hud/here/Owned";
import { STUDY_ORDER } from "../../src/client/render/gl/study/StudyOrder";
import type { PlayerView } from "../../src/client/view";

const country = (owned: [UnitType, number, boolean?][]) =>
  ({
    units: (type: UnitType) =>
      owned
        .filter(([t]) => t === type)
        .map(([, level, gone]) => ({
          level: () => level,
          isActive: () => gone !== true,
        })),
  }) as unknown as PlayerView;

describe("all the buildings of a country, in the study view", () => {
  test("are counted at each of their stages, what an attack meets first", () => {
    const kinds = ownedKinds(
      country([
        ...([1, 2, 3, 5, 6, 9] as const).map((level): [UnitType, number] => [
          UnitType.City,
          level,
        ]),
        [UnitType.DefensePost, 1],
        [UnitType.MissileSilo, 3],
        [UnitType.Port, 1, true],
      ]),
    );
    expect(kinds.map(({ item, stages }) => [item.key, ...stages])).toEqual([
      ["missile_silo", 0, 1, 0],
      ["city", 2, 2, 2],
      ["defense_post", 1, 0, 0],
    ]);
  });

  test("have a name for each stage, in both languages", () => {
    const items = BUILD_CATEGORIES.flatMap((c) => c.items);
    const wanted = STUDY_ORDER.map((type) => [
      items.find((i) => i.type === type)?.key,
      hasLevels(type) ? ["1", "2", "3"] : ["1"],
    ]);
    for (const { owned } of [en, fr]) {
      const told = Object.entries(owned).map(([k, v]) => [k, Object.keys(v)]);
      expect(told.sort()).toEqual([...wanted].sort());
    }
  });
});
