/**
 * What the land of the mercenaries wears: grey cloth with stains of dust, as
 * a camouflage does. It is drawn whoever's cosmetics are shown, so that nobody
 * takes it for a country or for land without an owner. The stains are paler
 * than the cloth: a darker patch of a colour is an army, here as elsewhere.
 */

import { colord } from "colord";
import { PALETTE_SIZE } from "../render/gl/utils/PlayerPalette";

/** The armies for hire carry no colours: iron and dust. */
export const MERCENARY_GREY = colord("#767b82");
export const MERCENARY_IRON = colord("#2e3237");

/** The camouflage repeats after that many tiles. */
const WIDE = 61;
const HIGH = 47;
/** Share of the cloth that is stained. */
const STAINED = 0.44;
/** In place of a pattern's scale: the shader paints cloth. */
const CLOTH = -1;

/** Stains a few tiles wide that meet at the edges, one a tile. */
export function camouflage(wide = WIDE, high = HIGH): boolean[] {
  let seed = 20261222;
  const dice = () => {
    seed = (Math.imul(seed, 48271) + 11) >>> 0;
    return seed / 0x100000000;
  };
  let soft = Array.from({ length: wide * high }, dice);
  for (let turn = 0; turn < 3; turn++) {
    soft = soft.map((_, i) => {
      const x = i % wide;
      const y = Math.floor(i / wide);
      let sum = 0;
      // Longer than they are high, as on cloth.
      for (let dy = -1; dy <= 1; dy++) {
        const row = ((y + dy + high) % high) * wide;
        for (let dx = -2; dx <= 2; dx++) {
          sum += soft[row + ((x + dx + wide) % wide)];
        }
      }
      return sum;
    });
  }
  const sorted = [...soft].sort((a, b) => b - a);
  const edge = sorted[Math.floor(soft.length * STAINED)];
  return soft.map((v) => v > edge);
}

let bytes: Uint8Array | null = null;

/** Writes it where a player's pattern goes (territory.frag). */
export function writeGreyArmy(
  meta: Float32Array,
  data: Uint8Array,
  smallID: number,
): void {
  if (bytes === null) {
    const drawn = new Uint8Array(Math.ceil((WIDE * HIGH) / 8));
    camouflage().forEach((on, i) => {
      if (on) drawn[i >> 3] |= 1 << (i & 7);
    });
    bytes = drawn;
  }
  meta.set([1, WIDE, HIGH, CLOTH], smallID * 4);
  data.set(bytes, smallID * (data.length / PALETTE_SIZE));
}
