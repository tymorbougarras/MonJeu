import { createTexture2D } from "../../../../src/client/render/gl/utils/GlUtils";

/** SovNation: what every pass uploads its small textures with. */
describe("a texture made from data", () => {
  it("is read row after row, whatever a pass left behind", () => {
    const TIGHT = 1;
    const calls: string[] = [];
    let alignment = 4;
    const gl = new Proxy(
      {
        createTexture: () => ({}),
        pixelStorei: (_: unknown, value: number) => {
          alignment = value;
        },
        texImage2D: (...args: unknown[]) => {
          const [width, height] = args.slice(3, 5) as number[];
          const row = Math.ceil(width / alignment) * alignment;
          const needs = row * (height - 1) + width;
          const { byteLength } = args[8] as Uint8Array;
          calls.push(byteLength >= needs ? "taken" : "refused");
        },
      } as Record<string, unknown>,
      { get: (made, name: string) => made[name] ?? (() => {}) },
    ) as unknown as WebGL2RenderingContext;
    createTexture2D(gl, {
      ...{ width: 22, height: 33, internalFormat: 0, format: 0, type: 0 },
      data: new Uint8Array(22 * 33),
    });
    expect(calls).toEqual(["taken"]);
    expect(alignment).toBe(TIGHT);
  });
});
