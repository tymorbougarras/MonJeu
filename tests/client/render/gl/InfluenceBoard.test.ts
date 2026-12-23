import { describe, expect, it, vi } from "vitest";
import {
  type Lands,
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

/** A map as the board is told it, a tile or a row at a time. */
function owned(at: Lands["ownerAt"]): Pick<Lands, "ownerAt" | "ownersAlong"> {
  return {
    ownerAt: at,
    ownersAlong: (y, stride, into) => {
      for (let i = 0; i * stride < W; i++) into[i] = at(i * stride, y);
    },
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
    ...owned(ownerAt),
    me: () => me,
  });
  b.set(list);
  return { b, texSubImage2D };
}

describe("InfluenceBoard", () => {
  it("leaves alone the textures of whoever draws", () => {
    // Its own went to unit 0 the first time after a change: the pictures of
    // the buildings, which read the tiles there, were not drawn that frame.
    const units: number[] = [];
    const own = {
      TEXTURE0: 100,
      activeTexture: (unit: number) => units.push(unit - 100),
    } as Record<string, unknown>;
    const gl = new Proxy(own, {
      get: (_, key) => own[key as string] ?? (() => ({})),
    }) as unknown as WebGL2RenderingContext;
    const b = new InfluenceBoard(gl, {
      mapW: W,
      mapH: H,
      ...owned(ownerAt),
      me: () => 0,
    });
    units.length = 0;
    b.set([visual()]);
    b.use(() => null, 7, 12);
    expect(units).toEqual([7]);
  });

  it("shows an influence from its start to a few seconds after its end", () => {
    const { b } = board([visual()]);
    expect(b.shown("cyberattack", 9.9)).toHaveLength(0);
    expect(b.shown("cyberattack", 10)).toHaveLength(1);
    expect(b.shown("embargo", 20)).toHaveLength(0);
    expect(b.shown("cyberattack", 36)).toHaveLength(1);
    expect(b.shown("cyberattack", 38)).toHaveLength(0);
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

  it("gives the lights back when the buildings work again", () => {
    // The game: 300 ticks after the wave got there, and the wave takes 20.
    const { b } = board([visual({ endTick: 100 + 20 + 300 })]);
    const dark = (seconds: number, x: number, y: number) =>
      b.darkness(seconds)?.(7, x, y) ?? false;
    expect(dark(39.9, 60, 40)).toBe(true);
    expect(dark(40.4, 60, 40)).toBe(false);
    expect(dark(41.7, 40, 20)).toBe(true);
    expect(dark(42.4, 40, 20)).toBe(false);
  });

  it("finds the land again once the map is there", () => {
    // A saved game, or a new context: the influences come before the tiles.
    let loaded = false;
    const gl = new Proxy({} as Record<string, unknown>, {
      get: () => () => ({}),
    }) as unknown as WebGL2RenderingContext;
    const b = new InfluenceBoard(gl, {
      mapW: W,
      mapH: H,
      ...owned((x, y) => (loaded ? ownerAt(x, y) : 0)),
      me: () => 3,
    });
    b.set([visual()]);
    loaded = true;
    b.measureAgain();
    const [{ area, reach, near, from }] = b.all;
    expect(area).toEqual({ minX: 36, minY: 16, maxX: 80, maxY: 60 });
    expect(reach).toBeCloseTo(Math.hypot(20, 20));
    expect(near).toBe(true);
    expect(from).toBe(10);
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
    const embargo = visual({ kind: "embargo", id: 5 });
    b.set([embargo]);
    expect(b.under(7, 20)).toBe(Under.Embargo);
    b.set([embargo, visual({ kind: "mobilization", id: 6 })]);
    expect(b.under(7, 20)).toBe(Under.Embargo | Under.Levy);
  });

  it("puts out the towns of a country that calls its people up", () => {
    const { b } = board([visual({ kind: "mobilization" })]);
    expect(b.darkness(5)).toBeNull();
    const dark = b.darkness(12)!;
    expect(dark(7, 60, 40, true)).toBe(true);
    expect(dark(7, 60, 40)).toBe(false);
    expect(dark(3, 60, 40, true)).toBe(false);
  });

  it("keeps the land a guerrilla rose on, whatever comes back of it", () => {
    const tiles = [4000, 4001, 4002, 4003];
    const { b } = board([visual({ kind: "guerrilla", tiles })]);
    const { rising } = b.all[0];
    expect(rising?.hideouts.length).toBeGreaterThan(0);
    b.set([visual({ kind: "guerrilla", tiles: null, progress: 0.4 })]);
    expect(b.all[0].rising).toBe(rising);
    b.set([visual({ kind: "guerrilla", tiles: [4000], endedTick: 300 })]);
    expect(b.all[0].rising).toBe(rising);
  });

  it("takes a guerrilla off the land it was chased from", () => {
    const tiles: number[] = [];
    for (let y = 20; y < 60; y++) {
      for (let x = 40; x < 80; x++) tiles.push(y * W + x);
    }
    const { b } = board([visual({ kind: "guerrilla", tiles })]);
    const before = b.all[0].rising!;
    const left = tiles.filter((t) => t % W < 60);
    b.set([visual({ kind: "guerrilla", tiles: left })]);
    const after = b.all[0].rising!;
    expect(after.area).toEqual(before.area);
    expect(after.order[5]).toBe(before.order[5]);
    expect(after.order[25]).toBe(0);
    expect(after.hideouts.map((h) => h.lost === true)).toEqual(
      before.hideouts.map((h) => h.x >= 60),
    );
    // The same list again changes nothing: the picture isn't sent again.
    b.set([visual({ kind: "guerrilla", tiles: left, progress: 0.5 })]);
    expect(b.all[0].rising).toBe(after);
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
