import {
  BuildableUnit,
  BuildMenus,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { describe, expect, it } from "vitest";
import en from "../../../../resources/lang/en.json";
import {
  type BuildItemDisplay,
  BuildMenu,
  flattenedBuildTable,
} from "../../../../src/client/hud/layers/BuildMenu";

const item = (unitType: BuildItemDisplay["unitType"]) =>
  flattenedBuildTable.find((i) => i.unitType === unitType)!;

function makeMenu(units: Partial<BuildableUnit>[] | null, uiState = {}) {
  const menu = new BuildMenu(
    { myPlayer: () => ({ totalUnitLevels: () => 3 }) } as any,
    { preventStacking: false, ...uiState } as any,
  );
  menu.playerBuildables = units as BuildableUnit[] | null;
  return menu;
}

describe("the wheel's build table", () => {
  it("holds everything the build bar sells, each with a name and a text", () => {
    const types = flattenedBuildTable.map((i) => i.unitType);
    expect([...types].sort()).toEqual([...BuildMenus.types].sort());
    for (const { key, description, icon } of flattenedBuildTable) {
      const unit = key.replace("unit_type.", "") as keyof typeof en.unit_type;
      expect(en.unit_type[unit]).toBeTruthy();
      expect(description).toBe(`build_menu.desc.${unit}`);
      expect(
        en.build_menu.desc[unit as keyof typeof en.build_menu.desc],
      ).toBeTruthy();
      expect(icon).toMatch(/\.svg$/);
    }
  });
});

describe("BuildMenu.cost", () => {
  const units = [
    { type: UnitType.City, canBuild: 4, canUpgrade: false, cost: 125n },
    { type: UnitType.Port, canBuild: false, canUpgrade: false, cost: 5n },
  ] as BuildableUnit[];

  it("returns the buildable's cost for a matching unit type", () => {
    const menu = makeMenu(units);
    expect(menu.cost(item(UnitType.Port))).toBe(5n);
    expect(menu.cost(item(UnitType.City))).toBe(125n);
  });

  it("falls back to 0 when the unit type is not buildable here", () => {
    expect(makeMenu(units).cost(item(UnitType.Factory))).toBe(0n);
  });

  it("falls back to 0 before the buildables have arrived", () => {
    expect(makeMenu(null).cost(item(UnitType.City))).toBe(0n);
  });
});

describe("BuildMenu.canBuildOrUpgrade", () => {
  it("counts an upgrade, unless the hold-to-build key is down", () => {
    const units = [
      { type: UnitType.City, canBuild: false, canUpgrade: 7, cost: 1n },
    ] as BuildableUnit[];
    expect(makeMenu(units).canBuildOrUpgrade(item(UnitType.City))).toBe(true);
    const holding = makeMenu(units, { preventStacking: true });
    expect(holding.canBuildOrUpgrade(item(UnitType.City))).toBe(false);
    // Tile 0 is a tile like any other.
    holding.playerBuildables![0].canBuild = 0;
    expect(holding.canBuildOrUpgrade(item(UnitType.City))).toBe(true);
  });

  it("is off before the buildables have arrived", () => {
    expect(makeMenu(null).canBuildOrUpgrade(item(UnitType.City))).toBe(false);
  });
});
