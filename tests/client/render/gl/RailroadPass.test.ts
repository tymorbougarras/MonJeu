/**
 * What RailroadPass sends to the graphics card: the ribbons of the railroads
 * in view, built and planned, and only when any of it changed.
 */

import { describe, expect, it } from "vitest";
import {
  type LaidRail,
  laidRail,
} from "../../../../src/client/render/frame/RailroadCache";
import { RailroadPass } from "../../../../src/client/render/gl/passes/RailroadPass";
import {
  ACROSS,
  RIBBON_FLOATS,
  ribbon,
} from "../../../../src/client/render/gl/utils/RailRibbon";
import type { GhostPreviewData } from "../../../../src/client/render/types";

const W = 400;
const H = 400;
const at = (x: number, y: number) => y * W + x;
const row = (y: number, from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => at(from + i, y));
const column = (x: number, from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => at(x, from + i));

/** The pieces of a ribbon, read back. */
function pieces(data: Float32Array) {
  const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  const signed = new Int8Array(data.buffer, data.byteOffset, data.byteLength);
  return Array.from({ length: data.length / RIBBON_FLOATS }, (_, i) => {
    const f = i * RIBBON_FLOATS;
    const across = [...signed.slice(f * 4 + 20, f * 4 + 24)];
    return {
      from: [data[f], data[f + 1]],
      to: [data[f + 2], data[f + 3]],
      far: data[f + 4],
      across: across.map((v) => v / ACROSS),
      planned: bytes[f * 4 + 24],
      wet: bytes[f * 4 + 25],
    };
  });
}

describe("the ribbon of a railroad", () => {
  it("is one piece where it runs straight, to the ends of its tiles", () => {
    const [only, ...rest] = pieces(ribbon(laidRail(row(10, 20, 50), W)));
    expect(rest).toEqual([]);
    expect(only).toMatchObject({ from: [19.5, 10], to: [50.5, 10], far: -0.5 });
    expect(only.across).toEqual([0, 1, 0, 1]);
  });

  it("takes a corner in short pieces that meet", () => {
    const corner = [...row(10, 20, 60), ...column(60, 11, 50)];
    const parts = pieces(ribbon(laidRail(corner, W)));
    expect(parts.length).toBeGreaterThan(5);
    expect(parts.length).toBeLessThan(24);
    for (let i = 1; i < parts.length; i++) {
      const a = parts[i - 1];
      const b = parts[i];
      expect(b.from).toEqual(a.to);
      expect(b.across.slice(0, 2)).toEqual(a.across.slice(2));
      const long = Math.hypot(a.to[0] - a.from[0], a.to[1] - a.from[1]);
      expect(b.far - a.far).toBeCloseTo(long, 0);
      // No kink: each piece turns a little.
      const way = (p: typeof a) =>
        Math.atan2(p.to[1] - p.from[1], p.to[0] - p.from[0]);
      expect(Math.abs(way(b) - way(a))).toBeLessThan(0.35);
    }
  });

  it("is only what is laid so far, from both ends", () => {
    const rail = laidRail(row(10, 20, 50), W);
    rail.head = 6;
    rail.tail = 25;
    const parts = pieces(ribbon(rail));
    expect(parts.map((p) => [p.from[0], p.to[0]])).toEqual([
      [19.5, 25.5],
      [44.5, 50.5],
    ]);
  });

  it("is wider over water", () => {
    const wet = (tile: number) => tile % W >= 30 && tile % W <= 32;
    const parts = pieces(ribbon(laidRail(row(10, 20, 50), W, wet)));
    const over = parts.filter((p) => p.wet === 1);
    expect(Math.min(...over.map((p) => p.from[0]))).toBeLessThanOrEqual(29);
    expect(Math.max(...over.map((p) => p.to[0]))).toBeGreaterThanOrEqual(33);
    expect(parts.some((p) => p.wet === 0)).toBe(true);
  });

  it("is something even for a railroad of a single tile", () => {
    expect(pieces(ribbon(laidRail([at(5, 5)], W)))).toHaveLength(1);
  });
});

function makePass() {
  const uploads: number[] = [];
  const drawn: number[] = [];
  const gl = new Proxy(
    {
      createTexture: () => ({}),
      createShader: () => ({}),
      createProgram: () => ({}),
      createBuffer: () => ({}),
      createVertexArray: () => ({}),
      getShaderParameter: () => true,
      getProgramParameter: () => true,
      getUniformLocation: () => ({}),
      bufferSubData: (...a: number[]) => uploads.push(a[4]),
      drawArraysInstanced: (...a: number[]) => drawn.push(a[3]),
    },
    {
      get: (target, prop) =>
        prop in target ? target[prop as keyof typeof target] : () => {},
    },
  ) as unknown as WebGL2RenderingContext;
  const tex = {} as WebGLTexture;
  const settings = {
    railroad: { railMinZoom: 1, railFadeRange: 0, railDetailZoom: 9 },
  } as never;
  const pass = new RailroadPass(gl, W, H, tex, tex, tex, tex, settings);
  /** Looks at 40 x 40 tiles around a place. */
  const look = (x: number, y: number) => {
    const s = 1 / 20;
    const camera = [s, 0, 0, 0, -s, 0, -x * s, y * s, 1];
    pass.draw(Float32Array.from(camera), 5);
  };
  return { pass, look, uploads, drawn };
}

const rails = (...paths: number[][]): Map<number, LaidRail> =>
  new Map(paths.map((path, i) => [i, laidRail(path, W)]));
const state = new Uint8Array(W * H);

function preview(
  ghostRailPaths: number[][],
  overlappingRailroads: number[] = [],
): GhostPreviewData {
  return {
    ownerID: 1,
    ghostRailPaths,
    overlappingRailroads,
  } as unknown as GhostPreviewData;
}

describe("RailroadPass", () => {
  it("draws nothing while there are no rails", () => {
    const { look, drawn, uploads } = makePass();
    look(100, 100);
    expect(drawn).toEqual([]);
    expect(uploads).toEqual([]);
  });

  it("only draws the railroads that are around", () => {
    const { pass, look, drawn } = makePass();
    pass.uploadRailroadState(
      state,
      rails(row(100, 80, 120), row(110, 80, 120), row(300, 80, 120)),
    );
    look(100, 100);
    expect(drawn).toEqual([2]);
    look(100, 300);
    expect(drawn).toEqual([2, 1]);
  });

  it("sends them once, however often they are drawn", () => {
    const { pass, look, uploads } = makePass();
    const map = rails(row(100, 80, 120));
    pass.uploadRailroadState(state, map);
    look(100, 100);
    look(100, 100);
    look(110, 104);
    expect(uploads).toHaveLength(1);
    // Another one is built.
    map.set(9, laidRail(row(90, 80, 120), W));
    pass.uploadRailroadState(state, map);
    look(110, 104);
    look(110, 104);
    expect(uploads).toEqual([RIBBON_FLOATS, 2 * RIBBON_FLOATS]);
  });

  it("follows a railroad as it is laid, and forgets one that is gone", () => {
    const { pass, look, drawn } = makePass();
    const map = rails(row(100, 80, 120));
    const rail = map.get(0)!;
    rail.head = 3;
    rail.tail = 38;
    pass.uploadRailroadState(state, map);
    look(100, 100);
    rail.head = rail.tail = 20;
    pass.uploadRailroadState(state, map);
    look(100, 100);
    map.clear();
    pass.uploadRailroadState(state, map);
    look(100, 100);
    // Two ends, then all of it, then no more.
    expect(drawn).toEqual([2, 1]);
  });

  it("makes the ribbons of a plan once, though it comes every picture", () => {
    const { pass, look, uploads, drawn } = makePass();
    const paths = [row(100, 80, 120)];
    pass.updateGhostPreview(preview(paths));
    look(100, 100);
    // The cursor loop creates a new outer object each frame but preserves the
    // worker result arrays while moving only the structure's screen position.
    pass.updateGhostPreview({ ...preview(paths), tileX: 10.25, tileY: 10.5 });
    look(100, 100);
    expect(uploads).toHaveLength(1);
    pass.updateGhostPreview(null);
    look(100, 100);
    expect(drawn).toEqual([1, 1]);
  });

  it("tells where the tracks are that a plan would join", () => {
    const { pass } = makePass();
    // The track cuts the corner: its line there is off the game's tiles.
    const corner = [...row(100, 60, 100), ...column(100, 101, 140)];
    pass.uploadRailroadState(state, rails(corner));
    pass.updateGhostPreview(preview([], [at(100, 100)]));
    const [x, y, far] = (pass as unknown as { joins: number[] }).joins;
    expect(Math.hypot(x - 100.5, y - 100.5)).toBeGreaterThan(1.5);
    expect(Math.hypot(x - 100.5, y - 100.5)).toBeLessThan(5);
    expect(far).toBeLessThan(3);
  });

  it("knows where tracks run", () => {
    const { pass } = makePass();
    const laid = new Uint8Array(W * H);
    laid[at(7, 8)] = 1;
    expect(pass.railAt(7, 8)).toBe(false);
    pass.uploadRailroadState(laid, new Map());
    expect(pass.railAt(7, 8)).toBe(true);
    // Two tracks lie a little beside the tile, but no farther.
    expect(pass.railAt(8, 8)).toBe(true);
    expect(pass.railAt(9, 8)).toBe(false);
    expect(pass.railAt(8, 9)).toBe(false);
  });
});
