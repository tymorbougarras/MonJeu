import { describe, expect, it, vi } from "vitest";
import { RailroadPass } from "../../../../src/client/render/gl/passes/RailroadPass";
import type { GhostPreviewData } from "../../../../src/client/render/types";

function makePass() {
  const computePathOrientations = vi.fn((path: number[]) =>
    path.map((ref) => ({ ref, type: 0 })),
  );
  const pass = Object.create(RailroadPass.prototype) as RailroadPass;
  Object.assign(pass, {
    mapW: 100,
    mapH: 100,
    ghostTiles: new Map<number, number>(),
    ghostRailData: new Uint8Array(100 * 100),
    dirtyMinX: Infinity,
    dirtyMinY: Infinity,
    dirtyMaxX: -Infinity,
    dirtyMaxY: -Infinity,
    ghostOwnerID: 0,
    lastGhostRailPaths: null,
    lastOverlappingRailroads: null,
    computePathOrientations,
  });
  return { pass, computePathOrientations };
}

function preview(
  ghostRailPaths: number[][],
  overlappingRailroads: number[],
): GhostPreviewData {
  return {
    ghostType: "Factory",
    tileX: 10,
    tileY: 10,
    radiusTileX: 10,
    radiusTileY: 10,
    canBuild: true,
    canUpgrade: false,
    cost: 0,
    showCost: false,
    canAfford: true,
    ghostRailPaths,
    overlappingRailroads,
    ownerID: 1,
    upgradeTargetTile: null,
    rangeRadius: 0,
    rangeWarning: "none",
  };
}

describe("RailroadPass ghost preview caching", () => {
  it("skips orientation and diff work when the rail arrays are unchanged", () => {
    const { pass, computePathOrientations } = makePass();
    const paths = [[1, 2, 3]];
    const overlaps = [9];

    pass.updateGhostPreview(preview(paths, overlaps));
    expect(computePathOrientations).toHaveBeenCalledTimes(1);

    // The cursor loop creates a new outer object each frame but preserves the
    // worker result arrays while moving only the structure's screen position.
    pass.updateGhostPreview({
      ...preview(paths, overlaps),
      tileX: 10.25,
      tileY: 10.5,
    });
    expect(computePathOrientations).toHaveBeenCalledTimes(1);

    pass.updateGhostPreview(preview([[1, 2, 3]], overlaps));
    expect(computePathOrientations).toHaveBeenCalledTimes(2);
  });
});

function makeMockGl() {
  const createTexture = vi.fn(() => ({}) as WebGLTexture);
  const gl = new Proxy(
    {
      createTexture,
      createShader: () => ({}),
      createProgram: () => ({}),
      createBuffer: () => ({}),
      createVertexArray: () => ({}),
      getShaderParameter: () => true,
      getProgramParameter: () => true,
      getUniformLocation: () => ({}),
      getAttribLocation: () => 0,
    },
    {
      get(target, prop) {
        if (prop in target) {
          return target[prop as keyof typeof target];
        }
        return () => {};
      },
    },
  ) as unknown as WebGL2RenderingContext;
  return { gl, createTexture };
}

describe("RailroadPass squares", () => {
  function draw(pass: RailroadPass) {
    pass.draw(new Float32Array(9), 5);
  }
  const settings = {
    railroad: { railMinZoom: 1, railFadeRange: 0 },
  } as never;

  function live() {
    const { gl } = makeMockGl();
    const uploads: { y: number; rows: number }[] = [];
    const instances: number[] = [];
    Object.assign(gl, {
      texSubImage2D: (...a: number[]) =>
        a.length === 10 && uploads.push({ y: a[3], rows: a[5] }),
      drawArraysInstanced: (...a: number[]) => instances.push(a[3]),
    });
    const tex = {} as WebGLTexture;
    const pass = new RailroadPass(
      gl,
      128,
      128,
      tex,
      tex,
      tex,
      tex as never,
      settings,
    );
    return { pass, uploads, instances };
  }

  it("draws nothing without rails, then only where they are", () => {
    const { pass, uploads, instances } = live();
    const state = new Uint8Array(128 * 128);
    pass.uploadRailroadState(state, 0, 0);
    draw(pass);
    // An array it doesn't know: all of it goes up.
    expect(uploads).toEqual([{ y: 0, rows: 128 }]);
    expect(instances).toEqual([]);

    state[40 * 128 + 40] = 1;
    state[42 * 128 + 100] = 2;
    pass.uploadRailroadState(state, 40, 40);
    pass.uploadRailroadState(state, 42, 42);
    draw(pass);
    expect(uploads[1]).toEqual({ y: 40, rows: 3 });
    expect(instances).toEqual([2]);
    // Nothing new: drawn again, not uploaded again.
    draw(pass);
    expect(uploads).toHaveLength(2);
    expect(instances).toEqual([2, 2]);

    state.fill(0);
    pass.uploadRailroadState(state, 40, 42);
    draw(pass);
    expect(instances).toHaveLength(2);
  });

  it("covers a planned rail for as long as it is planned", () => {
    const { pass, instances } = live();
    pass.updateGhostPreview(preview([[5, 6, 7]], []));
    draw(pass);
    expect(instances).toEqual([1]);
    const state = new Uint8Array(128 * 128);
    pass.uploadRailroadState(state);
    draw(pass);
    expect(instances).toEqual([1, 1]);
    pass.updateGhostPreview(null);
    draw(pass);
    expect(instances).toHaveLength(2);
  });
});

describe("RailroadPass constructor", () => {
  it("handles Uint8Array terrain without a global WebGLTexture", () => {
    vi.stubGlobal("WebGLTexture", undefined);
    try {
      const { gl, createTexture } = makeMockGl();
      const dummyTex = {} as WebGLTexture;
      const pass = new RailroadPass(
        gl,
        4,
        4,
        dummyTex,
        dummyTex,
        dummyTex,
        new Uint8Array(16),
        {} as never,
      );
      expect(pass).toBeInstanceOf(RailroadPass);
      expect(createTexture).toHaveBeenCalledTimes(3);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("reuses a shared terrain texture without a global WebGLTexture", () => {
    vi.stubGlobal("WebGLTexture", undefined);
    try {
      const { gl, createTexture } = makeMockGl();
      const dummyTex = {} as WebGLTexture;
      const sharedTerrainTex = {} as WebGLTexture;
      const pass = new RailroadPass(
        gl,
        4,
        4,
        dummyTex,
        dummyTex,
        dummyTex,
        sharedTerrainTex,
        {} as never,
      );
      expect(pass).toBeInstanceOf(RailroadPass);
      expect(createTexture).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
