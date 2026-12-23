import { GameMapImpl } from "@sovnation/engine-lib/game/GameMapImpl";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { expect, test } from "vitest";

test("a save lists every tile with fallout or a defence, in map order", () => {
  const random = new PseudoRandom(9);
  for (let round = 0; round < 60; round++) {
    const w = random.nextInt(1, 40);
    const h = random.nextInt(1, 12);
    const map = new GameMapImpl(w, h, new Uint8Array(w * h).fill(0x80), w * h);
    const rare = random.nextInt(2, 40);
    const fallout: number[] = [];
    const defense: number[] = [];
    for (let tile = 0; tile < w * h; tile++) {
      if (random.nextInt(0, 3) === 0) map.setOwnerID(tile, 0xfff);
      else if (random.nextInt(0, rare) === 0) {
        map.setFallout(tile, true);
        fallout.push(tile);
      }
      if (random.nextInt(0, rare) === 0) {
        map.setDefenseBonus(tile, true);
        defense.push(tile);
      }
    }
    const saved = map.snapshot();
    expect([...saved.fallout]).toEqual(fallout);
    expect([...saved.defense]).toEqual(defense);
  }
});
