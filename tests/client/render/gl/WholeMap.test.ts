import { GPURenderer } from "../../../../src/client/render/gl/Renderer";

describe("the picture of the whole map (film, front page)", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "ImageData",
      class {
        data: Uint8ClampedArray;
        constructor(w: number, h: number) {
          this.data = new Uint8ClampedArray(w * h * 4);
        }
      },
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  // While a film covers the map, the game may go on: what it changes waits
  // in the passes, and sending it binds the canvas in the end.
  it("holds all that is drawn, though the game changed meanwhile", () => {
    let bound: unknown = null;
    let waits = true;
    const drawnOn: unknown[] = [];
    const gl = new Proxy({} as Record<string, unknown>, {
      get: (_, name) => {
        if (name === "FRAMEBUFFER") return "FRAMEBUFFER";
        if (name === "createFramebuffer") return () => "picture";
        if (name === "bindFramebuffer") {
          return (_target: unknown, fbo: unknown) => (bound = fbo);
        }
        if (name === "readPixels") return () => drawnOn.push(bound);
        return () => ({});
      },
    });
    const send = () => {
      if (waits) bound = null;
      waits = false;
    };
    const renderer = {
      gl,
      mapW: 8,
      mapH: 4,
      skinZoom: null,
      terrainPass: { prepare: () => {} },
      uploadTextures: send,
      computeTextures: () => {},
      drawBaseLayer: () => {
        drawnOn.push(bound);
        send();
      },
      renderLand: () => drawnOn.push(bound),
    };

    GPURenderer.prototype.wholeMap.call(
      renderer as unknown as GPURenderer,
      8,
      4,
      "countries",
    );

    expect(drawnOn).toEqual(["picture", "picture", "picture"]);
  });
});
