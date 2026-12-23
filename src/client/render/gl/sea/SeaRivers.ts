/**
 * What there is in the rivers and along the shores of the lakes, for the plan
 * (SeaPlan.ts). The map draws a river one to three tiles wide: all of it is
 * small, and the tiles next to the banks are left to what grows on them.
 */

import type { Dice } from "../places/Dice";
import { seaPicture, seaPictures } from "./SeaAtlas";
import { DUGOUTS, LILIES, mostOf, RAPIDS, SALMON } from "./SeaRegions";
import { Kin, lying, type SeaThing, Way } from "./SeaThing";
import type { SeaWaters } from "./SeaWaters";

/** The banks of a river that runs down from hills are this high. */
const HILLS = 11;
/** Salmon climb from the end of August to the middle of November. */
const RUN = [0.66, 0.88] as const;

/**
 * `banks`: tiles of water next to land in that square, of rivers or not.
 */
export function layRivers(
  waters: SeaWaters,
  banks: readonly (readonly [number, number])[],
  chance: Dice,
  into: SeaThing[],
): void {
  // So many to a stretch of river, whatever its width.
  const most = Math.min(6, Math.ceil(banks.length / 14));
  const lain: [number, number][] = [];
  for (let k = 0; k < most * 3 && lain.length < most; k++) {
    const [i, j] = chance.pick(banks);
    const x = i + 0.5;
    const y = j + 0.5;
    if (lain.some(([a, b]) => Math.hypot(a - x, b - y) < 7)) continue;
    if (!waters.fresh(x, y)) continue;
    lain.push([x, y]);
    layOne(waters, x, y, chance, into);
  }
}

function layOne(
  waters: SeaWaters,
  x: number,
  y: number,
  chance: Dice,
  into: SeaThing[],
): void {
  const lon = waters.lon(x);
  const lat = waters.lat(y);
  const put = (
    kind: string,
    name: string,
    kin: Kin,
    near: number,
    more: Partial<SeaThing> = {},
  ): boolean => {
    const picture = chance.pick(seaPictures(kind));
    // A river is hardly wider than what drifts on it: the shader leaves the
    // banks as they are.
    const [w, h] = [picture.w * 0.34, picture.h * 0.34];
    if (!waters.fits(x, y, w, h, 0)) return false;
    into.push({
      ...lying(picture, x, y, 0, name, kin, near, chance.next()),
      ...more,
    });
    return true;
  };
  const salmon = mostOf(SALMON, lon, lat);
  const wild = mostOf(RAPIDS, lon, lat);
  const steep = waters.hills(x, y) > HILLS ? 0.4 : 0;
  if (chance.next() < Math.max(wild * 0.8, steep)) {
    if (!put("rapids", "rapids", Kin.Thing, 4)) return;
    if (chance.next() < salmon) {
      // They leap where the water is white.
      const every = 3.4 + 3 * chance.next();
      for (let k = 0; k < 2; k++) {
        const fish = lying(
          seaPicture("leap"),
          x + k * 0.7 - 0.3,
          y - 0.5 + k * 0.4,
          0,
          "salmon",
          Kin.Beast,
          4.4,
          chance.next(),
        );
        into.push({
          ...fish,
          way: Way.Marks,
          every,
          start: every * (0.2 + 0.5 * k),
          when: RUN,
        });
      }
    }
    return;
  }
  const what = chance.next();
  const cold = Math.abs(lat) > 58;
  if (what < 0.2 && !cold && chance.next() < mostOf(DUGOUTS, lon, lat)) {
    // It lies across or along: people fish.
    const way = { phase: chance.next() * 6.2832 };
    if (put("dugout", "dugout", Kin.Work, 4.4, way)) return;
  }
  if (what < 0.52 && !cold) {
    let kind = "lily";
    for (const { of, spots } of LILIES) {
      if (chance.next() < mostOf(spots, lon, lat) * 0.6) kind = of;
    }
    // On a lake there is room for the large ones.
    const { w, h } = seaPictures(kind)[0];
    const size = waters.fits(x, y, w, h, 0)
      ? kind
      : waters.fits(x, y, 12, 8, 0)
        ? "lilybit"
        : "lilytiny";
    put(size, kind, Kin.Plant, 3.6);
    return;
  }
  if (what < 0.68) {
    put("stick", "driftwood", Kin.Thing, 4.2);
    return;
  }
  if (what < 0.76 && waters.off(x, y) > 0) {
    const swims = { way: Way.Roams, rx: 1.2, ry: 0.7, pace: 0.22, side: 0 };
    if (put("ducks", "ducks", Kin.Beast, 4.4, swims)) return;
  }
  // Still water, and a fish that rises now and then.
  const every = 7 + 9 * chance.next();
  put("rise", "fish", Kin.Beast, 4.6, {
    way: Way.Marks,
    every,
    start: every * chance.next(),
  });
}
