import { beforeEach, describe, expect, it } from "vitest";
import {
  BuildingSites,
  type City,
} from "../../../../src/client/render/gl/countries/BuildingSites";
import {
  BRIGHTEST,
  type Country,
  DIMMEST,
  Fortunes,
} from "../../../../src/client/render/gl/countries/Fortunes";
import { CountriesPass } from "../../../../src/client/render/gl/passes/CountriesPass";
import type { Scar } from "../../../../src/client/render/gl/traces/WarScars";
import type { UnitState } from "../../../../src/client/render/types";

const W = 800;
const H = 400;
const scar = (x: number, y: number, worn: number, a = 1, b = 2) =>
  ({ x, y, worn, sides: [a, b] }) as unknown as Scar;

describe("Fortunes", () => {
  let fortunes: Fortunes;
  /** Gold a minute and land of the countries 1, 2, 3... for some minutes. */
  const live = (
    incomes: number[],
    minutes = 3,
    { tiles = () => 10_000, scars = [] as Scar[], from = 0 } = {} as {
      tiles?: (owner: number, minute: number) => number;
      scars?: Scar[];
      from?: number;
    },
  ) => {
    for (let t = from; t <= from + minutes * 600; t += 50) {
      const world: Country[] = incomes.map((gold, i) => ({
        smallID: i + 1,
        isAlive: true,
        tilesOwned: tiles(i + 1, t / 600),
        goldEarned: (gold * t) / 600,
      }));
      fortunes.tick(t, world, scars);
    }
  };

  beforeEach(() => {
    fortunes = new Fortunes(W, H, 256);
  });

  it("makes the rich shine, never beyond the limit", () => {
    live([100, 100, 100, 100, 300, 5000]);
    expect(fortunes.at(5, 5, 1)).toBeCloseTo(1, 1);
    expect(fortunes.rich(1)).toBe(0);
    expect(fortunes.at(5, 5, 5)).toBeGreaterThan(1.02);
    expect(fortunes.at(5, 5, 6)).toBeCloseTo(BRIGHTEST, 1);
    expect(fortunes.rich(6)).toBe(1);
  });

  it("blacks towns out behind a front, never quite, and only there", () => {
    live([100, 100, 100], 3, { scars: [scar(400, 200, 1)] });
    expect(fortunes.at(404, 204, 1)).toBeLessThan(0.35);
    expect(fortunes.at(404, 204, 1)).toBeGreaterThanOrEqual(DIMMEST);
    expect(fortunes.at(396, 204, 1)).toBeLessThan(0.35);
    expect(fortunes.at(430, 204, 1)).toBeGreaterThan(0.7);
    // Peace: the lights come back.
    live([100, 100, 100], 1, { from: 1850 });
    expect(fortunes.at(404, 204, 1)).toBeCloseTo(1, 1);
  });

  it("dims a country whose fronts are all torn, not a great one with one", () => {
    const line = Array.from({ length: 12 }, (_, i) => scar(i * 8, 0, 0.8));
    live([100, 100, 100], 1, {
      scars: line,
      tiles: (owner) => (owner === 1 ? 4_000 : 1_000_000),
    });
    expect(fortunes.at(700, 300, 1)).toBeLessThan(0.75);
    expect(fortunes.at(700, 300, 2)).toBeGreaterThan(0.95);
    expect(fortunes.at(700, 300, 3)).toBeCloseTo(1, 1);
  });

  it("puts out half the lights of a ruined country, for some minutes", () => {
    const tiles = (owner: number, minute: number) =>
      owner === 1 && minute > 2 ? 3_000 : 10_000;
    live([100, 100, 100], 3, { tiles });
    expect(fortunes.at(5, 5, 1)).toBeLessThan(0.65);
    live([100, 100, 100], 12, { tiles, from: 1850 });
    expect(fortunes.at(5, 5, 1)).toBeGreaterThan(0.95);
  });

  it("knows at once who is rich in a game taken up again", () => {
    const world = [100, 100, 100, 2000].map((gold, i) => ({
      smallID: i + 1,
      isAlive: true,
      tilesOwned: 100,
      goldEarned: gold * 50,
    }));
    fortunes.tick(30_000, world, []);
    expect(fortunes.rich(4)).toBe(1);
  });

  it("forgets everything when the game goes back in time", () => {
    live([100, 100, 100, 5000], 3, { scars: [scar(400, 200, 1)] });
    fortunes.tick(10, [], []);
    expect(fortunes.at(404, 204, 1)).toBeCloseTo(1, 1);
    expect(fortunes.rich(4)).toBe(0);
  });
});

describe("BuildingSites", () => {
  let built: (x: number, y: number, w: number, h: number) => boolean;
  let ownerAt: (x: number, y: number) => number;
  let sites: BuildingSites;
  const city = (id: number, owner = 1, level = 3): City => ({
    id,
    x: 100 + id * 40,
    y: 100,
    owner,
    level,
  });

  beforeEach(() => {
    built = () => false;
    ownerAt = () => 1;
    sites = new BuildingSites({
      ownerAt: (x, y) => ownerAt(x, y),
      built: (x, y, w, h) => built(x, y, w, h),
    });
  });

  it("puts one crane beside each great city of a rich country only", () => {
    const cities = [city(1), city(2), city(3, 1, 1), city(4, 2)];
    sites.look(cities, (owner) => (owner === 1 ? 1 : 0.1), 0);
    expect([...sites.sites.keys()].sort()).toEqual([1, 2]);
    for (const [id, { x, y }] of sites.sites) {
      expect(Math.hypot(x - city(id).x, y - city(id).y)).toBeLessThan(15);
      expect(
        Math.abs(x - city(id).x) + Math.abs(y - city(id).y),
      ).toBeGreaterThan(8);
    }
    expect(sites.look(cities, () => 1, 5)).toBe(false);
  });

  it("never touches a border, nor what is built", () => {
    ownerAt = (x) => (x < 141 ? 1 : 2);
    built = (x) => x < 135;
    sites.look([city(1)], () => 1, 0);
    expect(sites.sites.size).toBe(0);
    built = () => false;
    sites.look([city(1)], () => 1, 0);
    expect(sites.sites.get(1)!.x).toBeLessThan(140 - 4);
  });

  it("goes when the town wants the ground, the money is gone or it falls", () => {
    const { size } = sites.sites;
    const one = [city(1)];
    const again = () => {
      built = () => false;
      sites.look(one, () => 1, 0);
      expect(sites.sites.size).toBe(size + 1);
    };
    again();
    built = () => true;
    sites.look(one, () => 1, 5);
    expect(sites.sites.size).toBe(size);
    again();
    sites.look(one, () => 0.1, 5);
    expect(sites.sites.size).toBe(size);
    again();
    sites.look([city(1, 2)], (o) => (o === 1 ? 1 : 0), 5);
    expect(sites.sites.size).toBe(size);
  });

  it("stays rare: eight in a country at most", () => {
    const cities = Array.from({ length: 30 }, (_, i) => city(i));
    for (let i = 0; i < 20; i++) sites.look(cities, () => 1, i);
    expect(sites.sites.size).toBe(8);
  });
});

/** A context that draws nothing and counts what it is asked. */
function fakeGl() {
  const calls: Record<string, number> = {};
  const gl = new Proxy({} as Record<string, unknown>, {
    get(_, name: string) {
      if (name === name.toUpperCase()) return name;
      return () => {
        calls[name] = (calls[name] ?? 0) + 1;
        return /^get.*Parameter$/.test(name) ? true : {};
      };
    },
  });
  return { gl: gl as unknown as WebGL2RenderingContext, calls };
}

describe("CountriesPass", () => {
  const DAY = { sun: { mode: "off" }, ambient: 1, night: 0.42 } as const;
  const camera = new Float32Array(9);
  const world = [100, 100, 100, 9000].map((gold, i) => ({
    smallID: i + 1,
    isAlive: true,
    tilesOwned: 5000,
    goldEarned: gold * 100,
  }));
  const units = new Map([
    [
      7,
      {
        id: 7,
        unitType: "City",
        isActive: true,
        underConstruction: false,
        ownerID: 4,
        level: 5,
        pos: 200 * W + 400,
      } as UnitState,
    ],
  ]);
  let gl: ReturnType<typeof fakeGl>;
  let pass: CountriesPass;
  const drawn = () => gl.calls.drawArraysInstanced ?? 0;

  beforeEach(() => {
    gl = fakeGl();
    pass = new CountriesPass(
      gl.gl,
      W,
      H,
      () => 4,
      () => false,
    );
  });

  it("draws the cranes from close and tells how bright a place is", () => {
    pass.tick(100, world, [], units);
    pass.draw(camera, 1.5, 10, DAY);
    expect(drawn()).toBe(0);
    pass.draw(camera, 3, 10, DAY);
    expect(drawn()).toBe(1);
    expect(pass.brightness(400, 200, 4)).toBeCloseTo(BRIGHTEST, 1);
    expect(pass.brightness(400, 200, 1)).toBeCloseTo(1, 1);
  });

  it("does nothing at all on a small PC", () => {
    const { texSubImage2D } = gl.calls;
    pass.setLevel("least");
    pass.tick(100, world, [], units);
    pass.draw(camera, 3, 10, DAY);
    expect(drawn()).toBe(0);
    expect(gl.calls.texSubImage2D).toBe(texSubImage2D);
  });

  it("gives everything back", () => {
    pass.dispose();
    for (const what of ["Program", "Texture", "Buffer", "VertexArray"]) {
      expect(gl.calls[`delete${what}`]).toBe(gl.calls[`create${what}`]);
    }
  });
});
