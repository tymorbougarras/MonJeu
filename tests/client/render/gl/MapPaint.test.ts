import { describe, expect, it, vi } from "vitest";
import { MapPaint } from "../../../../src/client/render/gl/passes/MapPaint";

const W = 400;
const H = 300;

/** A context where everything works and nothing is drawn: only where the
 *  scissor lies at each draw, and on a picture how wide, is written down. */
function paper() {
  const draws: { wide: number; x: number; y: number; w: number; h: number }[] =
    [];
  let at = [0, 0, 0, 0];
  let wide = 0;
  const own: Record<string, unknown> = {
    viewport: (_x: number, _y: number, w: number) => (wide = w),
    scissor: (...r: number[]) => (at = r),
    drawArrays: () =>
      draws.push({ wide, x: at[0], y: at[1], w: at[2], h: at[3] }),
    getShaderParameter: () => true,
    getProgramParameter: () => true,
  };
  const gl = new Proxy(own, {
    get: (o, k: string) =>
      (o[k] ??= /^[A-Z0-9_]+$/.test(k) ? 1 : vi.fn(() => ({}))),
  }) as unknown as WebGL2RenderingContext;
  return { gl, draws };
}

function painted() {
  const { gl, draws } = paper();
  const paint = new MapPaint(gl, {} as WebGLTexture, W, H);
  paint.flush();
  const all = draws.splice(0);
  return { paint, draws, all };
}

describe("MapPaint", () => {
  it("works out the relief at half the size, then paints the whole map", () => {
    const { all, paint, draws } = painted();
    expect(new Set(all.map((d) => d.wide))).toEqual(new Set([W / 2, W]));
    expect(all[all.length - 1].wide).toBe(W);
    paint.flush();
    expect(draws).toEqual([]);
  });

  it("paints again whatever a change of the land may hide or shade", () => {
    const { paint, draws } = painted();
    paint.paint([{ x: 200, y: 150, w: 1, h: 1 }]);
    paint.flush();
    const [last] = draws.filter((d) => d.wide === W);
    // A mountain is seen 16 tiles to the north, its shadow falls 13 further on.
    expect(last.y).toBeLessThanOrEqual(150 - 16 - 8);
    expect(last.x + last.w).toBeGreaterThan(200 + 13 + 8);
    expect(last.w).toBeLessThan(80);
    expect(draws.filter((d) => d.wide === W / 2)).toHaveLength(2);
  });

  it("leaves the relief alone where a bomb only burns the ground", () => {
    const { paint, draws } = painted();
    paint.blast([150 * W + 200]);
    paint.flush();
    expect(draws.map((d) => d.wide)).toEqual([W]);
  });
});
