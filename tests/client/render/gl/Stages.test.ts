import { describe, expect, it } from "vitest";
import atlas from "../../../../resources/atlases/place-atlas.json";
import {
  brokenOf,
  picture,
} from "../../../../src/client/render/gl/places/PlaceAtlas";
import {
  STAGE_LEVELS,
  stageOf,
} from "../../../../src/client/render/gl/places/Stages";
import { STYLES } from "../../../../src/client/render/gl/places/Styles";
import { housesOf, mixOf } from "../../../../src/client/render/gl/places/Town";
import { WORKS } from "../../../../src/client/render/gl/places/Works";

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

describe("what an enlarged building looks like", () => {
  const grows = [
    "Airport",
    "Port",
    "Missile Silo",
    "SAM Launcher",
    "Coastal Battery",
    "Farm",
  ];

  it.each(grows)("%s: another picture at each stage, everywhere", (type) => {
    for (const style of STYLES) {
      const names = [1, 2, 3, 5, 6, 9].map((l) => WORKS[type].main(l, style));
      expect(names[1]).toBe(names[0]);
      expect(names[3]).toBe(names[2]);
      expect(names[5]).toBe(names[4]);
      expect(new Set(names).size).toBe(3);
      // Each rises higher than the one before.
      const [a, b, c] = [names[0], names[2], names[4]].map(picture);
      expect(b.rise).toBeGreaterThan(a.rise);
      expect(c.rise).toBeGreaterThan(b.rise);
    }
  });

  it("no picture hides another of the same name", () => {
    const names = atlas.pictures.map((p) => p.name);
    expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
  });

  it("only a metropolis has a skyline, and war can break it", () => {
    expect(mixOf(2, 2).high).toBe(0);
    expect(mixOf(5, 12).high).toBe(0);
    expect(mixOf(6, 6).high).toBeGreaterThan(2);
    for (const { skyline } of STYLES) {
      expect(skyline.length).toBeGreaterThan(0);
      for (const name of skyline) {
        expect(brokenOf(picture(name))).toHaveLength(3);
      }
    }
  });

  it("a city gains houses with each level, most at a new stage", () => {
    const more = [2, 3, 4, 5, 6, 7].map(
      (l) => housesOf(l, l) - housesOf(l - 1, l - 1),
    );
    expect(Math.min(...more)).toBeGreaterThan(0);
    expect(more[1]).toBeGreaterThan(2 * more[0]);
    expect(more[4]).toBeGreaterThan(2 * more[3]);
  });
});
