import { describe, expect, test } from "vitest";
import { pickFleet } from "../../src/client/hud/BuildCategories";

describe("pickFleet", () => {
  const at = (x: number) => ({ x });
  const distance = (ship: { x: number }) => Math.abs(ship.x - 10);

  test("sends the share asked, the closest to the target first", () => {
    const ships = [at(0), at(9), at(30), at(12)];
    expect(pickFleet(ships, 50, distance).map((s) => s.x)).toEqual([9, 12]);
    expect(pickFleet(ships, 100, distance)).toHaveLength(4);
  });

  test("sends at least one ship, and none without ships", () => {
    expect(pickFleet([at(3), at(4), at(5)], 25, distance)).toHaveLength(1);
    expect(pickFleet([], 100, distance)).toEqual([]);
  });
});
