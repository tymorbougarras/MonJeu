import { colord } from "colord";
import manifest from "resources/maps/world4000/manifest.json";
import { seaGap, snowsAt } from "../scripts/sovnation/sea_gap";
import defaultTheme from "../src/client/render/gl/default-theme.json";
import { ASSIGNED_TONES } from "../src/client/theme/SovToneAssignments";
import {
  FLAG_TONES,
  flagTones,
  SOFT_PAIRS,
} from "../src/client/theme/SovTones";

// A country's colour lies over the painted ground: what was a frank blue came
// out as the teal of the coast, and France read as a gulf.
describe("no country looks like the sea", () => {
  const home = new Map(
    (manifest.nations as { flag?: string; coordinates: number[] }[]).map(
      (n) => [n.flag, n.coordinates[1]] as const,
    ),
  );

  test("a blue or a teal of the coast is refused, a royal blue is not", () => {
    expect(seaGap(colord("#1c94c5"))).toBeLessThan(0.6); // France, before
    expect(seaGap(colord("#007181"))).toBeLessThan(0.6); // Sweden, before
    expect(seaGap(colord("#605dc4"))).toBeGreaterThanOrEqual(1);
    expect(seaGap(colord("#b84a4a"))).toBeGreaterThan(2);
  });

  test("every country of the Earth map", () => {
    const wet = Object.keys(FLAG_TONES).filter((flag) => {
      const tones = flagTones(`/flags/${flag}.svg`)!;
      const y = home.get(flag);
      const snows = y === undefined || snowsAt(y, manifest.map.height);
      return seaGap(tones.primary, snows) < 1;
    });
    expect(wet).toEqual([]);
    expect(Object.keys(ASSIGNED_TONES).length).toBeGreaterThan(100);
  });

  test("the colours handed to a player who picked none, and the teams'", () => {
    const wet = SOFT_PAIRS.map((pair) => pair.primary)
      .concat(Object.values(defaultTheme.teamColors).map((c) => colord(c)))
      .filter((c) => seaGap(c) < 1)
      .map((c) => c.toHex());
    expect(wet).toEqual([]);
  });
});
