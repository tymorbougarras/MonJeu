import { describe, expect, it } from "vitest";
import { PALETTE_SIZE } from "../../src/client/render/gl/utils/PlayerPalette";
import { camouflage, writeGreyArmy } from "../../src/client/view/GreyArmy";

describe("the mercenaries' camouflage", () => {
  it("is the same everywhere, and near half stained", () => {
    const cloth = camouflage();
    expect(camouflage()).toEqual(cloth);
    const share = cloth.filter(Boolean).length / cloth.length;
    expect(share).toBeGreaterThan(0.38);
    expect(share).toBeLessThan(0.5);
  });

  it("is made of stains, not of dots, and meets at its edges", () => {
    const [w, h] = [61, 47];
    const cloth = camouflage(w, h);
    let same = 0;
    let across = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (cloth[y * w + x] === cloth[y * w + ((x + 1) % w)]) same++;
      }
      if (cloth[y * w] === cloth[y * w + w - 1]) across++;
    }
    expect(same / (w * h)).toBeGreaterThan(0.75);
    expect(across / h).toBeGreaterThan(0.6);
  });

  it("goes where the pattern of that player goes, and nowhere else", () => {
    const meta = new Float32Array(PALETTE_SIZE * 4);
    const data = new Uint8Array(PALETTE_SIZE * 1024);
    writeGreyArmy(meta, data, 109);
    expect([...meta.subarray(109 * 4, 110 * 4)]).toEqual([1, 61, 47, -1]);
    expect(meta.filter((v) => v !== 0)).toHaveLength(4);
    expect(data.subarray(0, 109 * 1024).every((b) => b === 0)).toBe(true);
    expect(data.subarray(109 * 1024, 110 * 1024).some((b) => b > 0)).toBe(true);
    expect(data.subarray(110 * 1024).every((b) => b === 0)).toBe(true);
  });
});
