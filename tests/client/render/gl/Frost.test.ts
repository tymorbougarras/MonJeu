import { climateOf } from "@sovnation/engine-lib/game/Seasons";
import { Frost, SPREADS, TAKES } from "src/client/render/gl/utils/Frost";
import { beforeEach, describe, expect, it } from "vitest";

/** Tiles; half as many cells. */
const W = 80;
const H = 40;
const CELLS = W / 2;
const cell = (x: number, y: number) => y * CELLS + x;

/** The texture as the shaders read it, and what was sent of it. */
function card() {
  const formats: number[] = [];
  const sent: { w: number; h: number }[] = [];
  let texture = new Uint8Array(0);
  let row = 0;
  const gl = new Proxy(
    {
      R8: 1,
      RG8: 2,
      UNPACK_ROW_LENGTH: "row",
      createTexture: () => ({}),
      pixelStorei: (what: string, n: number) => {
        if (what === "row") row = n;
      },
      texImage2D: (...a: unknown[]) => {
        formats.push(a[2] as number);
        texture = Uint8Array.from(a[8] as Uint8Array);
      },
      texSubImage2D: (...a: unknown[]) => {
        const [x, y, w, h] = a.slice(2, 6) as number[];
        const data = a[8] as Uint8Array;
        const from = a[9] as number;
        sent.push({ w, h });
        for (let j = 0; j < h; j++) {
          for (let i = 0; i < w * 2; i++) {
            texture[((y + j) * CELLS + x) * 2 + i] =
              data[from + j * row * 2 + i];
          }
        }
      },
    } as Record<string, unknown>,
    { get: (t, k: string) => t[k] ?? (/^[A-Z]/.test(k) ? 0 : () => {}) },
  ) as unknown as WebGL2RenderingContext;
  const cold = (c: number) => texture[c * 2 + 1];
  return { gl, formats, sent, cold, frost: (c: number) => texture[c * 2] };
}

describe("the ice of a cold wave", () => {
  /** A strait of five cells between two banks. */
  const strait = [10, 11, 12, 13, 14].map((x) => cell(x, 9));
  const banks = (x: number) => x < 20 || x >= 30;
  let c: ReturnType<typeof card>;
  let frost: Frost;
  beforeEach(() => {
    c = card();
    frost = new Frost(c.gl, W, H, banks);
  });

  it("is ice where the winter reaches, or a cold wave has taken", () => {
    const { frost: needs, equator } = climateOf({
      width: () => W,
      height: () => H,
    });
    const [x, y] = [24, 18];
    const level = needs[cell(x / 2, y / 2)];
    const [here, there] = [level, level - 1];
    const winter = y / 2 < equator ? [here, there] : [there, here];
    expect(frost.isIce(x, y, winter)).toBe(true);
    expect(frost.isIce(x, y, [there, there])).toBe(false);
    frost.setCold(new Set(strait), 100);
    expect(frost.isIce(x, y, [there, there])).toBe(false);
    frost.update(100 + SPREADS + TAKES);
    expect(frost.isIce(x, y, [there, there])).toBe(true);
  });

  it("costs nothing before the first one", () => {
    frost.setCold(new Set(), 0);
    frost.update(1);
    expect(c.formats).toEqual([1]);
    expect(c.sent).toEqual([]);
  });

  it("takes from the banks to the middle, and leaves the frost alone", () => {
    frost.setCold(new Set(strait), 100);
    frost.update(100 + SPREADS / 2);
    const half = strait.map(c.cold);
    expect(half[0]).toBeGreaterThan(half[1]);
    expect(half[1]).toBeGreaterThan(half[2]);
    expect(half[4]).toBe(half[0]);
    frost.update(100 + SPREADS + TAKES);
    expect(strait.map(c.cold)).toEqual([255, 255, 255, 255, 255]);
    const before = climateOf({ width: () => W, height: () => H }).frost;
    for (const i of strait) expect(c.frost(i)).toBe(before[i]);
  });

  it("tells the water around that ice is near, not that it is there", () => {
    frost.setCold(new Set(strait), 0);
    frost.update(10);
    expect(c.cold(cell(12, 5))).toBe(1);
    expect(c.cold(cell(12, 19))).toBe(0);
  });

  it("sends only what moves, and nothing once it is over", () => {
    frost.setCold(new Set(strait), 0);
    c.sent.length = 0;
    frost.update(SPREADS);
    expect(c.sent).toEqual([{ w: 5, h: 1 }]);
    frost.update(10);
    c.sent.length = 0;
    frost.update(11);
    expect(c.sent).toEqual([]);
  });

  it("opens from the middle, down to nothing", () => {
    frost.setCold(new Set(strait), 0);
    frost.update(10);
    frost.setCold(new Set(), 20);
    frost.update(20 + SPREADS / 2);
    const half = strait.map(c.cold);
    expect(half[2]).toBeLessThan(half[1]);
    expect(half[1]).toBeLessThan(half[0]);
    frost.update(40);
    expect(strait.map(c.cold)).toEqual([0, 0, 0, 0, 0]);
    expect(c.cold(cell(12, 5))).toBe(0);
  });
});
