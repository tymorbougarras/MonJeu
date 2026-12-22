import { describe, expect, it, vi } from "vitest";
import {
  InfluenceBoard,
  isClose,
  isConcern,
} from "../../../../src/client/render/gl/influence/InfluenceBoard";
import { Under } from "../../../../src/client/render/gl/passes/StructureRings";
import type { InfluenceVisual } from "../../../../src/client/render/types";

const W = 120;
const H = 80;

/** Country 7 holds the square (40..79, 20..59), country 3 everything else. */
const ownerAt = (x: number, y: number) =>
  x >= 40 && x < 80 && y >= 20 && y < 60 ? 7 : 3;

function visual(over: Partial<InfluenceVisual> = {}): InfluenceVisual {
  return {
    id: 1,
    kind: "cyberattack",
    target: 7,
    startTick: 100,
    endTick: 350,
    endedTick: null,
    broken: false,
    tile: 40 * W + 60,
    tiles: null,
    other: 0,
    progress: 0,
    pot: 0,
    yours: false,
    ...over,
  };
}

function board(list: InfluenceVisual[], me = 0) {
  const texSubImage2D = vi.fn();
  const gl = new Proxy({ texSubImage2D } as Record<string, unknown>, {
    get: (own, key) => own[key as string] ?? (() => ({})),
  }) as unknown as WebGL2RenderingContext;
  const b = new InfluenceBoard(gl, {
    mapW: W,
    mapH: H,
    ownerAt,
    me: () => me,
  });
  b.set(list);
  return { b, texSubImage2D };
}

describe("InfluenceBoard", () => {
  it("shows an influence from its start to a few seconds after its end", () => {
    const { b } = board([visual()]);
    expect(b.shown("cyberattack", 9.9)).toHaveLength(0);
    expect(b.shown("cyberattack", 10)).toHaveLength(1);
    expect(b.shown("embargo", 20)).toHaveLength(0);
    expect(b.shown("cyberattack", 38)).toHaveLength(1);
    expect(b.shown("cyberattack", 40)).toHaveLength(0);
  });

  it("ends early when the game says it is over", () => {
    const { b } = board([visual()]);
    b.set([visual({ endedTick: 200 })]);
    expect(b.shown("cyberattack", 23)).toHaveLength(1);
    expect(b.shown("cyberattack", 25)).toHaveLength(0);
  });

  it("finds the land of the country, and follows it when it grows", () => {
    const { b } = board([visual()]);
    const [{ area, reach }] = b.all;
    expect(area).toEqual({ minX: 36, minY: 16, maxX: 80, maxY: 60 });
    expect(reach).toBeCloseTo(Math.hypot(20, 20));
    b.tileTaken(95, 30, 7);
    b.tileTaken(119, 79, 3);
    expect(b.all[0].area).toMatchObject({ maxX: 96, maxY: 60 });
  });

  it("knows whether the country touches the player's", () => {
    expect(board([visual()]).b.all[0].near).toBe(false);
    expect(board([visual()], 3).b.all[0].near).toBe(true);
    const { b } = board([visual({ target: 5, tile: null })], 7);
    expect(b.all[0].near).toBe(false);
    b.tileTaken(82, 30, 5);
    expect(b.all[0].near).toBe(true);
    expect(isClose({ visual: visual(), near: false }, 9)).toBe(false);
    expect(isClose({ visual: visual(), near: true }, 9)).toBe(true);
  });

  it("puts the lights out from the capital outward, for that country only", () => {
    const { b } = board([visual()]);
    expect(b.darkness(5)).toBeNull();
    const soon = b.darkness(10.3)!;
    expect(soon(7, 60, 40)).toBe(true);
    expect(soon(7, 41, 21)).toBe(false);
    const later = b.darkness(15)!;
    expect(later(7, 41, 21)).toBe(true);
    expect(later(3, 60, 40)).toBe(false);
  });

  it("knows which countries are off as a whole", () => {
    const { b } = board([
      visual(),
      visual({ id: 2, kind: "bounty", target: 3 }),
    ]);
    expect(b.under(7, 9)).toBe(Under.Nothing);
    expect(b.under(7, 20)).toBe(Under.NoPower);
    expect(b.under(7, 40)).toBe(Under.Nothing);
    expect(b.under(3, 20)).toBe(Under.Nothing);
    b.set([visual({ kind: "embargo", id: 5 })]);
    expect(b.under(7, 20)).toBe(Under.Embargo);
  });

  it("sends its texture only when something changed", () => {
    const { b, texSubImage2D } = board([visual()]);
    b.use(() => null, 5, 12);
    b.use(() => null, 5, 13);
    expect(texSubImage2D).toHaveBeenCalledTimes(1);
    b.set([visual({ progress: 0.5 })]);
    b.use(() => null, 5, 14);
    expect(texSubImage2D).toHaveBeenCalledTimes(2);
  });

  it("knows what is the player's business", () => {
    expect(isConcern(visual(), 7)).toBe(true);
    expect(isConcern(visual({ other: 4 }), 4)).toBe(true);
    expect(isConcern(visual({ yours: true }), 9)).toBe(true);
    expect(isConcern(visual(), 9)).toBe(false);
    expect(isConcern(visual({ target: 0 }), 0)).toBe(false);
  });
});
