import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { describe, expect, it } from "vitest";
import {
  isFullDay,
  type SunState,
  SUMMER_DECLINATION,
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
