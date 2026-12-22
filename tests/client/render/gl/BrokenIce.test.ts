import { BrokenIce, OPENINGS } from "src/client/render/gl/utils/BrokenIce";
import { beforeEach, describe, expect, it } from "vitest";

/** Tiles; half as many cells. */
const W = 40;
const H = 20;
const CELLS = W / 2;
const cell = (x: number, y: number) => y * CELLS + x;

/** What reaches the graphics card: textures made, and rectangles sent. */
function card() {
  const made: { w: number; h: number }[] = [];
  const sent: { x: number; y: number; w: number; h: number }[] = [];
  const texture = new Uint8Array(CELLS * (H / 2));
  let row = 0;
  const gl = new Proxy(
    {
      UNPACK_ROW_LENGTH: "row",
      createTexture: () => ({}),
      pixelStorei: (what: string, n: number) => {
        if (what === "row") row = n;
      },
      texImage2D: (...a: number[]) => made.push({ w: a[3], h: a[4] }),
      texSubImage2D: (...a: unknown[]) => {
        const [x, y, w, h] = a.slice(2, 6) as number[];
        const data = a[8] as Uint8Array;
        const from = a[9] as number;
        sent.push({ x, y, w, h });
        for (let j = 0; j < h; j++) {
          for (let i = 0; i < w; i++) {
            texture[(y + j) * CELLS + x + i] = data[from + j * row + i];
          }
        }
      },
    } as Record<string, unknown>,
    { get: (t, k: string) => t[k] ?? (/^[A-Z]/.test(k) ? 0 : () => {}) },
  ) as unknown as WebGL2RenderingContext;
  return { gl, made, sent, texture };
}

describe("the broken ice, as the sea's shader reads it", () => {
  let c: ReturnType<typeof card>;
  let ice: BrokenIce;
  beforeEach(() => {
    c = card();
    ice = new BrokenIce(c.gl, W, H);
  });

  it("costs nothing as long as no ice was broken", () => {
    ice.set(new Set());
    expect(ice.texture()).toBeNull();
    expect(c.made).toEqual([]);
  });

  it("sends the rectangle that changed, not the map", () => {
    ice.add([cell(3, 4), cell(5, 4), cell(4, 6)], null, 0);
    expect(c.made).toEqual([{ w: CELLS, h: H / 2 }]);
    expect(c.sent).toEqual([{ x: 3, y: 4, w: 3, h: 3 }]);
    const open = [...c.texture.keys()].filter((i) => c.texture[i] > 0);
    expect(open).toEqual([cell(3, 4), cell(5, 4), cell(4, 6)]);
  });

  it("keeps the channels already open inside a new rectangle", () => {
    ice.add([cell(4, 4)], null, 0);
    ice.add([cell(3, 3), cell(5, 5)], null, 0);
    expect(c.texture[cell(4, 4)]).toBeGreaterThan(0);
  });

  it("is whole again where it thawed", () => {
    ice.add([cell(1, 1), cell(2, 2)], null, 0);
    ice.set(new Set([cell(2, 2)]));
    expect(c.texture[cell(1, 1)]).toBe(0);
    expect(c.texture[cell(2, 2)]).toBeGreaterThan(0);
  });

  it("opens a bomb's hole from its middle, once the blast is there", () => {
    const hole = { x: 10, y: 10, quiet: 1, spread: 2 };
    const reach = ice.add([cell(5, 5), cell(8, 5)], hole, 1000);
    expect(reach).toBeCloseTo(Math.hypot(7, 1));
    const at = (ms: number) => [...ice.opening(ms).slice(0, 4)];
    const [x, y, far, last] = at(1500);
    expect([x, y, far]).toEqual([10, 10, 0]);
    expect(last).toBeGreaterThanOrEqual(reach);
    expect(at(3000)[2]).toBeCloseTo(last / 2);
    // Done: nothing hides it any more.
    expect(at(4001)).toEqual([0, 0, 0, 0]);
  });

  it("lets the oldest hole open at once when there are too many", () => {
    for (let i = 0; i <= OPENINGS; i++) {
      ice.add([cell(i, 1)], { x: i, y: 1, quiet: 0, spread: 5 }, 0);
    }
    const middles = [...ice.opening(100)].filter((_, i) => i % 4 === 0);
    expect(middles).toEqual([1, 2, 3, 4, 5, 6]);
  });
});
