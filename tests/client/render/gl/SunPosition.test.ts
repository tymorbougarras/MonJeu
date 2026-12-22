import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { describe, expect, it } from "vitest";
import { YEAR } from "../../../../src/client/render/gl/utils/Season";
import {
  cycleDeclination,
  isFullDay,
  lightAt,
  type SunState,
  SUMMER_DECLINATION,
  sunFor,
} from "../../../../src/client/render/gl/utils/SunPosition";

/** `day` of composite.frag.glsl at (u, v), 0..1 across and down the map. */
function day(sun: SunState & { mode: "sun" }, u: number, v: number): number {
  const lon = u * 2 * Math.PI - Math.PI;
  const lat = (0.5 - v) * Math.PI;
  const cosZ =
    Math.sin(lat) * Math.sin(sun.declination) +
    Math.cos(lat) * Math.cos(sun.declination) * Math.cos(lon - sun.longitude);
  return Math.min(1, Math.max(0, (cosZ + 0.32) / 0.24));
}

describe("isFullDay", () => {
  it("is true just where the light leaves the map as it is", () => {
    const random = new PseudoRandom(3);
    const between = (a: number, b: number) => a + (b - a) * random.next();
    let full = 0;
    for (let i = 0; i < 600; i++) {
      const sun = {
        mode: "sun",
        longitude: between(-Math.PI, Math.PI),
        declination: between(-SUMMER_DECLINATION, SUMMER_DECLINATION),
      } as const;
      const left = between(-0.1, 0.9);
      const top = between(-0.1, 0.9);
      const right = left + between(0.02, 0.5);
      const bottom = top + between(0.02, 0.6);
      const answer = isFullDay(sun, left, top, right, bottom);
      let darkest = 1;
      for (let a = 0; a <= 40; a++) {
        for (let b = 0; b <= 40; b++) {
          const u = left + ((right - left) * a) / 40;
          const v = top + ((bottom - top) * b) / 40;
          // Past the map's edge nothing is lit.
          if (u < 0 || u > 1 || v < 0 || v > 1) continue;
          darkest = Math.min(darkest, day(sun, u, v));
        }
      }
      if (answer) {
        full++;
        expect(darkest).toBeGreaterThan(0.9999);
      } else {
        // Never far from right either, or it would save nothing.
        expect(darkest).toBeLessThan(1.0001);
        if (darkest === 1) {
          expect(
            isFullDay(
              sun,
              left + 0.02,
              top + 0.02,
              right - 0.02,
              bottom - 0.02,
            ) ||
              right - left < 0.05 ||
              bottom - top < 0.05,
          ).toBe(true);
        }
      }
    }
    expect(full).toBeGreaterThan(50);
  });

  it("follows the modes that light the whole map the same", () => {
    expect(isFullDay({ mode: "off" }, 0, 0, 1, 1)).toBe(true);
    expect(isFullDay({ mode: "night" }, 0, 0, 1, 1)).toBe(false);
  });
});

describe("the sun of the game's own year", () => {
  /** Seconds of the game, at the first June and at the first January. */
  const JUNE = YEAR * 0.16;
  const JANUARY = YEAR * 0.69;

  it("is high in the north in June, a little in the south in winter", () => {
    expect(cycleDeclination(JUNE)).toBeCloseTo(SUMMER_DECLINATION, 2);
    expect(cycleDeclination(JANUARY)).toBeLessThan(0);
    expect(cycleDeclination(JANUARY)).toBeGreaterThan(-SUMMER_DECLINATION / 2);
  });

  it("gives the far north its nights in winter, and none in summer", () => {
    const north = (90.3 - 66) / 175.5;
    const darkest = (from: number) => {
      let least = 1;
      for (let s = 0; s < 480; s += 5) {
        const sun = sunFor("cycle", new Date(), from + s);
        least = Math.min(
          least,
          lightAt({ sun, ambient: 1, night: 0.42 }, 0.5, north),
        );
      }
      return least;
    };
    expect(darkest(JANUARY - 240)).toBe(0);
    expect(darkest(JUNE - 100)).toBeGreaterThan(0.7);
  });
});

describe("lightAt", () => {
  it("is the map's own light, in its five steps", () => {
    const random = new PseudoRandom(8);
    for (let i = 0; i < 200; i++) {
      const sun = {
        mode: "sun",
        longitude: (random.next() * 2 - 1) * Math.PI,
        declination: (random.next() * 2 - 1) * SUMMER_DECLINATION,
      } as const;
      const [u, v] = [random.next(), random.next()];
      const light = lightAt({ sun, ambient: 0.8, night: 0.4 }, u, v);
      expect(Math.abs(light - day(sun, u, v))).toBeLessThanOrEqual(0.1001);
      expect((light * 5) % 1).toBeCloseTo(0);
    }
  });

  it("without a sun, is that of the whole map", () => {
    const at = (ambient: number) =>
      lightAt({ sun: { mode: "off" }, ambient, night: 0.4 }, 0.3, 0.3);
    expect(at(1)).toBe(1);
    expect(at(0.7)).toBeCloseTo(0.5);
    expect(at(0.4)).toBe(0);
  });
});
