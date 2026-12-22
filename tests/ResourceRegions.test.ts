import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import {
  inArea,
  RESOURCES,
  type ResourceType,
} from "@sovnation/engine-lib/game/Resources";
import { readFileSync } from "fs";
import path from "path";

/**
 * The resource outlines against the real Earth: each one holds real land,
 * and the countries they are named after stand inside them.
 */
const W = 2060;
const H = 1030;
const land = (() => {
  const bin = readFileSync(
    path.join(__dirname, "../resources/maps/world4000/map4x.bin"),
  );
  return (x: number, y: number) => (bin[y * W + x] & 0x80) !== 0;
})();
const nations = new Map<string, [number, number]>(
  (
    JSON.parse(
      readFileSync(
        path.join(__dirname, "../resources/maps/world4000/manifest.json"),
        "utf8",
      ),
    ) as { nations: { name: string; coordinates: [number, number] }[] }
  ).nations.map((n) => [n.name, [n.coordinates[0] / 4, n.coordinates[1] / 4]]),
);

describe("resource outlines", () => {
  test("inArea is an even-odd polygon test", () => {
    const square = [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ] as const;
    expect(inArea(square, 5, 5)).toBe(true);
    expect(inArea(square, 11, 5)).toBe(false);
    expect(inArea(square, -1, -1)).toBe(false);
  });

  test("every region is mostly land, never open sea", () => {
    for (const info of Object.values(RESOURCES)) {
      for (const region of info.regions) {
        let inside = 0;
        let onLand = 0;
        // Map4x pixels are half a thumbnail pixel.
        const xs = region.area.map((p) => p[0] * 2);
        const ys = region.area.map((p) => p[1] * 2);
        const x1 = Math.min(W, Math.ceil(Math.max(...xs)) + 1);
        const y1 = Math.min(H, Math.ceil(Math.max(...ys)) + 1);
        for (
          let y = Math.max(0, Math.floor(Math.min(...ys)) - 1);
          y < y1;
          y++
        ) {
          for (
            let x = Math.max(0, Math.floor(Math.min(...xs)) - 1);
            x < x1;
            x++
          ) {
            if (!inArea(region.area, (x + 0.5) / 2, (y + 0.5) / 2)) continue;
            inside++;
            if (land(x, y)) onLand++;
          }
        }
        expect(inside, region.name).toBeGreaterThan(0);
        // Fisheries hug a coast; the others sit on land.
        expect(onLand / inside, region.name).toBeGreaterThan(
          info.coastal ? 0.2 : 0.25,
        );
      }
    }
  });

  test("the namesake countries stand in their regions", () => {
    const expectIn = (
      resource: ResourceType,
      region: string,
      nation: string,
    ) => {
      const r = RESOURCES[resource].regions.find((g) => g.name === region)!;
      const [x, y] = nations.get(nation)!;
      expect(inArea(r.area, x, y), `${nation} in ${region}`).toBe(true);
    };
    expectIn(UnitType.GrainFields, "france", "France");
    expectIn(UnitType.GrainFields, "argentina", "Argentina");
    expectIn(UnitType.OilWell, "texas", "Texas");
    expectIn(UnitType.OilWell, "venezuela", "Venezuela");
    expectIn(UnitType.OilWell, "nigeria", "Nigeria");
    expectIn(UnitType.GasField, "turkmenistan", "Turkmenistan");
    expectIn(UnitType.GasField, "algeria", "Algeria");
    expectIn(UnitType.UraniumMine, "kazakhstan", "Kazakhstan");
    expectIn(UnitType.UraniumMine, "niger", "Niger");
    expectIn(UnitType.Plantation, "brazil", "Brazil");
    expectIn(UnitType.Plantation, "southeast_asia", "Malaysia");
    expectIn(UnitType.Fishery, "japan", "Japan");
    expectIn(UnitType.Fishery, "peru", "Peru");
    expectIn(UnitType.Fishery, "norway", "Norway");
    expectIn(UnitType.RareEarthMine, "china", "China");
    expectIn(UnitType.RareEarthMine, "mongolia", "Mongolia");
    expectIn(UnitType.LumberCamp, "congo_basin", "DR Congo");
  });

  test("the gas reaches the south of Tunisia, not its north", () => {
    const { area } = RESOURCES[UnitType.GasField].regions.find(
      (r) => r.name === "algeria",
    )!;
    // The map's own latitudes and longitudes, in thumbnail pixels.
    const gasAt = (lat: number, lon: number) =>
      inArea(
        area,
        ((lon + 169.6) / 362.7) * 1030,
        ((90.3 - lat) / 175.5) * 515,
      );
    expect(gasAt(32.93, 10.45), "Tataouine").toBe(true);
    expect(gasAt(33.88, 10.1), "Gabes").toBe(true);
    expect(gasAt(33.5, 11.1), "Zarzis").toBe(true);
    expect(gasAt(33.92, 8.13), "Tozeur").toBe(true);
    // All of the Algerian field is still there.
    expect(gasAt(33.37, 6.85), "El Oued").toBe(true);
    expect(gasAt(32.93, 3.27), "Hassi R'Mel").toBe(true);
    expect(gasAt(34.74, 10.5), "Sfax").toBe(false);
    expect(gasAt(36.8, 10.18), "Tunis").toBe(false);
    expect(gasAt(35.82, 10.6), "Sousse").toBe(false);
    expect(gasAt(36.45, 10.73), "Nabeul").toBe(false);
  });
});
