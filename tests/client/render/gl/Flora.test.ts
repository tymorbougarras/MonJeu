import { afterEach, describe, expect, it, vi } from "vitest";
import worldInfo from "../../../../resources/atlases/nature-world.json";
import en from "../../../../resources/lang/en.json";
import fr from "../../../../resources/lang/fr.json";
import { BIOMES } from "../../../../src/client/render/gl/nature/Biomes";
import {
  Flora,
  type NatureWorld,
} from "../../../../src/client/render/gl/nature/Flora";
import {
  CHUNK_H,
  CHUNK_W,
  footOf,
  layoutTable,
  PLOTS,
} from "../../../../src/client/render/gl/nature/Lattice";
import { natureAt } from "../../../../src/client/render/gl/nature/NatureAt";
import {
  plant,
  plantOf,
  type PlantName,
} from "../../../../src/client/render/gl/nature/NatureAtlas";
import { PX } from "../../../../src/client/render/gl/places/PlaceAtlas";
import {
  type Claim,
  Claims,
  Held,
} from "../../../../src/client/render/gl/places/Plan";
import { Ravages } from "../../../../src/client/render/gl/places/Ravages";

const W = CHUNK_W * 8;
const H = CHUNK_H * 8;
const ALL = { minX: 0, minY: 0, maxX: W - 1, maxY: H - 1 };

/** A square of land, the same all over; the sea is east of `shore`. */
function world(name: string, woods = 1, shore = W) {
  const lands = ["ice", name];
  const data = new Uint8Array([1, woods * 255, 200, 255]);
  const known: NatureWorld = { wide: 1, tall: 1, data, lands };
  const claims = new Claims();
  const ravages = new Ravages(W, H);
  const land = {
    isLand: (x: number, y: number) => x >= 0 && y >= 0 && x < shore && y < H,
    taken: () => false,
  };
  const flora = new Flora({ land, claims, ravages }, known, W, H);
  claims.onChange = (r) => flora.changed(r);
  const work = () => flora.work(ALL, Infinity);
  const at = (clock: number) => {
    ravages.tick(clock * 10, []);
    flora.tick(clock);
    return work();
  };
  return { flora, claims, ravages, work, at };
}

/** How many of each stand, in tiles where `where` is true. */
function count(
  flora: Flora,
  where: (x: number, y: number) => boolean = () => true,
): Map<PlantName, number> {
  const out = new Map<PlantName, number>();
  for (const w of [0, 1] as const) {
    const down = w === 0 ? 0 : flora.rows;
    const rows = w === 0 ? flora.rows : flora.height - flora.rows;
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < flora.cols; i++) {
        const n = flora.plots[(down + j) * flora.cols + i];
        if (n === 0) continue;
        const [x, y] = footOf(i, j, w);
        if (!where(x / PX, y / PX)) continue;
        const { name } = plantOf(n - 1)![0];
        out.set(name, (out.get(name) ?? 0) + 1);
      }
    }
  }
  return out;
}
const sum = (m: Map<PlantName, number>, ...names: PlantName[]) =>
  names.reduce((n, name) => n + (m.get(name) ?? 0), 0);
const near = (x: number, y: number, far: number) => (a: number, b: number) =>
  Math.hypot(a - x, b - y) < far;

describe("the lattice", () => {
  it("leaves no crown out: every pixel knows all that may cover it", () => {
    const { most } = layoutTable();
    expect(most).toBeLessThanOrEqual(16);
    expect(PLOTS[0] * 9).toBe(CHUNK_W * PX);
    expect(PLOTS[1] * 27).toBe(CHUNK_W * PX);
  });
});

describe("the time it takes", () => {
  afterEach(() => vi.useRealTimers());

  it("is made up for when a chunk out of view takes more than was given", () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    // A slow machine: what is there takes 4 ms a chunk to look up.
    const { flora, claims } = world("taiga");
    const hits = claims.hits.bind(claims);
    claims.hits = (r) => {
      vi.advanceTimersByTime(4);
      return hits(r);
    };
    const nowhere = { minX: 0, minY: 0, maxX: -1, maxY: -1 };
    flora.work(nowhere, Infinity, 0.5);
    const from = performance.now();
    for (let frame = 0; frame < 160; frame++) {
      flora.work(nowhere, performance.now() + 6, 0.5);
    }
    const took = performance.now() - from;
    expect(took).toBeGreaterThan(60);
    expect(took).toBeLessThan(90);
  });
});

describe("the lands", () => {
  it("only name plants there are, and are all known by the map", () => {
    for (const { giants, wood, edge, open, shore, lone } of Object.values(
      BIOMES,
    )) {
      for (const mix of [giants, wood, edge, open, shore, lone]) {
        for (const name of Object.keys(mix ?? {})) {
          if (name !== "") expect(plant(name as PlantName)).toBeDefined();
        }
      }
    }
    for (const land of worldInfo.lands) expect(BIOMES).toHaveProperty(land);
  });

  it("grow what is theirs, the same each time", () => {
    const a = world("taiga");
    const b = world("taiga");
    a.work();
    b.work();
    expect(a.flora.plots).toEqual(b.flora.plots);
    const trees = count(a.flora);
    expect(sum(trees, "spruce")).toBeGreaterThan(200);
    expect(sum(trees, "palm", "jungle", "saguaro")).toBe(0);
    const palms = world("oasis");
    palms.work();
    expect(sum(count(palms.flora), "palm")).toBeGreaterThan(100);
  });

  it("stop at the sea", () => {
    const { flora, work } = world("broadleaf", 1, W / 2);
    work();
    expect(
      sum(
        count(flora, (x) => x >= W / 2),
        "oak",
        "beech",
      ),
    ).toBe(0);
    expect(natureAt(flora, W - 4, 10)).toBeNull();
    expect(flora.landAt(3, 3)).toBe("broadleaf");
  });
});

describe("people", () => {
  it("take the ground they build on, and trees come back when they leave", () => {
    const { flora, claims, at } = world("broadleaf");
    at(1);
    const spot = near(60, 60, 6);
    const before = [...count(flora, spot).values()].length;
    expect(before).toBeGreaterThan(0);
    const box = { x: 50 * PX, y: 50 * PX, w: 20 * PX, h: 20 * PX };
    const claim = { ...box, held: Held.Core } as Claim;
    claims.add(claim);
    at(2);
    expect(count(flora, spot).size).toBe(0);
    claims.remove(claim);
    at(3);
    expect(count(flora, spot).size).toBe(0);
    at(100);
    expect(sum(count(flora, spot), "sprout", "pioneers")).toBeGreaterThan(0);
    for (let t = 110; t < 900; t += 20) at(t);
    expect(sum(count(flora, spot), "sprout", "pioneers")).toBe(0);
    expect(sum(count(flora, spot), "oak", "beech")).toBeGreaterThan(0);
  });
});

describe("a bomb in a wood", () => {
  it("burns it, leaves black trunks, stumps, then young trees and the wood again", () => {
    const { flora, at } = world("broadleaf");
    at(10);
    const whole = flora.plots.slice();
    const ring = (x: number, y: number) =>
      near(70, 60, 13)(x, y) && !near(70, 60, 6)(x, y);
    const far = (x: number, y: number) => !near(70, 60, 24)(x, y);
    const alone = count(flora, far);
    flora.harms.blast(70, 60, 16, 10);
    const later = (t: number) => {
      for (; flora.now < t;) at(Math.min(t, flora.now + 7));
      return count(flora, ring);
    };
    expect(sum(later(24), "burning")).toBeGreaterThan(30);
    expect(flora.hot.some((n) => n !== 0)).toBe(true);
    const black = later(120);
    expect(sum(black, "burning")).toBe(0);
    expect(sum(black, "snag", "felled")).toBeGreaterThan(30);
    expect(flora.hot.every((n) => n === 0)).toBe(true);
    expect(sum(later(620), "stump", "burntstump", "sprout")).toBeGreaterThan(5);
    expect(count(flora, far)).toEqual(alone);
    later(1700);
    expect(flora.plots).toEqual(whole);
    expect(flora.harms.empty).toBe(true);
  });

  it("does nothing to stones", () => {
    const { flora, at } = world("erg");
    at(10);
    const whole = flora.plots.slice();
    flora.harms.blast(70, 60, 16, 10);
    at(30);
    expect(sum(count(flora), "dune")).toBeGreaterThan(5);
    expect(sum(count(flora), "burning")).toBeLessThan(
      whole.filter((n) => n !== 0).length / 2,
    );
  });
});

describe("a front", () => {
  it("breaks trees where it lasts; they stand again after the peace", () => {
    const { flora, ravages, at } = world("broadleaf");
    at(50);
    const whole = flora.plots.slice();
    for (let n = 0; n < 4; n++) ravages.struck(70, 60, 14);
    at(51);
    const spot = near(70, 60, 8);
    const broken = count(flora, spot);
    expect(sum(broken, "broken", "felled", "stump")).toBeGreaterThan(10);
    for (let t = 60; t < 2200; t += 25) at(t);
    expect(flora.plots).toEqual(whole);
  });
});

describe("a fire of the season", () => {
  it("knows a wood from bare ground, and does not take it twice", () => {
    const { flora, at } = world("broadleaf");
    at(10);
    let thick = 0;
    for (let y = 4; y < H; y += 6) {
      for (let x = 4; x < W; x += 6) thick += flora.burnable(x, y);
    }
    expect(thick / ((W / 6) * (H / 6))).toBeGreaterThan(0.6);
    flora.harms.burn(70, 60, 12, 10);
    for (let t = 12; t < 80; t += 5) at(t);
    expect(flora.burnable(70, 60)).toBeLessThan(0.4);
    const sands = world("desert", 0);
    sands.at(10);
    expect(sands.flora.burnable(70, 60)).toBeLessThan(0.5);
  });
});

describe("a saved game", () => {
  it("finds its burnt woods again", () => {
    const { flora, ravages, at } = world("broadleaf");
    ravages.tick(5000, []);
    ravages.struck(70, 60, 14);
    const mask = new Uint8Array(W * H);
    for (let y = 50; y < 70; y++) mask.fill(1, y * W + 60, y * W + 80);
    flora.restore(mask);
    at(560);
    const spot = near(70, 60, 9);
    expect(sum(count(flora, spot), "snag", "burntstump")).toBeGreaterThan(10);
  });
});

describe("what the card says", () => {
  it("has words for all that grows, in both languages", () => {
    for (const { nature } of [en, fr]) {
      for (const [land, b] of Object.entries(BIOMES)) {
        expect(nature.land).toHaveProperty(land);
        for (const mix of [b.wood, b.edge, b.open, b.shore, b.giants, b.lone]) {
          for (const name of Object.keys(mix ?? {})) {
            if (name !== "") expect(nature.plant).toHaveProperty(name);
          }
        }
        const { flora } = world(land);
        if (flora.woody(land)) expect(nature.wood).toHaveProperty(land);
      }
      expect(Object.keys(nature.state)).toHaveLength(10);
    }
    expect(Object.keys(en.nature.plant)).toEqual(Object.keys(fr.nature.plant));
  });

  it("names the tree, its wood and what became of it", () => {
    const { flora, at } = world("broadleaf");
    at(10);
    const states = () => {
      const seen = new Set<string | null>();
      for (let y = 50; y < 70; y++) {
        for (let x = 60; x < 80; x++) {
          const it = natureAt(flora, x + 0.5, y + 0.5);
          if (it?.kind === "tree") seen.add(it.state);
        }
      }
      return seen;
    };
    const calm = states();
    expect(calm).toContain("grown");
    expect(calm).not.toContain("burning");
    expect(calm).not.toContain("regrowing");
    const tree = natureAt(flora, 70.5, 60.5)!;
    expect(tree.name).toMatch(/^nature\.(plant|land)\./);
    expect(tree.wood).toBe("nature.wood.broadleaf");
    flora.harms.blast(70, 60, 16, 10);
    at(24);
    expect(states()).toContain("burning");
    at(200);
    expect(states()).toContain("burnt");
    for (let t = 210; t < 900; t += 10) at(t);
    expect(states()).toContain("regrowing");
  });
});
