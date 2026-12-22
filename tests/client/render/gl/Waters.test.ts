import {
  DARK,
  GREEN,
  LAGOON,
  MUD,
  WATERS_SCALE,
  watersOf,
} from "src/client/render/gl/utils/Waters";
import { describe, expect, it } from "vitest";

const W = 4120;
const H = 2060;
const waters = watersOf(W, H);

/** How much of each colour there is at that place, 0..1. */
function at(lon: number, lat: number): number[] {
  const x = Math.floor((((lon + 169.6) / 362.7) * W) / WATERS_SCALE);
  const y = Math.floor((((90.3 - lat) / 175.5) * H) / WATERS_SCALE);
  const i = (y * waters.w + x) * 4;
  return [...waters.data.subarray(i, i + 4)].map((v) => v / 255);
}

describe("the colours of the seas", () => {
  it.each([
    ["the Bahamas", -77, 24.5],
    ["the Great Barrier Reef", 146.5, -17.5],
    ["the Maldives", 73.2, 4.5],
    ["Djerba", 11.1, 34.2],
    ["Polynesia", -150, -17],
  ])("%s: turquoise", (_, lon, lat) => {
    expect(at(lon, lat)[LAGOON]).toBeGreaterThan(0.9);
  });

  it.each([
    ["the mouth of the Yangtze", 122.4, 31.6],
    ["the mouth of the Amazon", -49, 1],
    ["the Rio de la Plata", -57, -35.2],
    ["the mouths of the Ganges", 90, 21.3],
  ])("%s: brown, and nothing clear about it", (_, lon, lat) => {
    const here = at(lon, lat);
    expect(here[MUD]).toBeGreaterThan(0.9);
    expect(here[LAGOON]).toBeLessThan(0.1);
  });

  it("knows the dark and the green seas", () => {
    expect(at(34.5, 43.2)[DARK]).toBeGreaterThan(0.9);
    expect(at(36.7, 46.1)[GREEN]).toBeGreaterThan(0.7);
  });

  it("leaves the open seas of the temperate zones alone", () => {
    expect(at(-35, 42)).toEqual([0, 0, 0, 0]);
    expect(at(-120, -45)).toEqual([0, 0, 0, 0]);
  });

  it("makes the tropics clearer, up to the edge of the map", () => {
    expect(at(-120, 5)[LAGOON]).toBeCloseTo(0.5, 1);
    expect(waters.data).toHaveLength(waters.w * waters.h * 4);
  });
});
