import {
  EMP_DARK,
  EMP_RELIGHT,
  EMP_SPARK,
} from "src/client/render/gl/effects/empTimes";
import { PICTURES, PX } from "src/client/render/gl/places/PlaceAtlas";
import { PlaceMap } from "src/client/render/gl/places/PlaceMap";
import {
  CORE_H,
  CORE_W,
  type Land,
  overlap,
  type Site,
  solid,
  State,
  type Thing,
} from "src/client/render/gl/places/Plan";
import { STYLES } from "src/client/render/gl/places/Styles";
import { partsOf, WORKS } from "src/client/render/gl/places/Works";
import { STRUCTURE_TYPES } from "src/client/render/types";
import { describe, expect, it } from "vitest";

const SIZE = 200;
const EVERYWHERE = { minX: 0, minY: 0, maxX: SIZE, maxY: SIZE };

/** A square country (1) with a neighbour to the east (2), sea to the south. */
class World implements Land {
  readonly rails = new Set<string>();
  readonly burnt = new Set<string>();
  style = 0;

  ownerAt(x: number, y: number): number {
    if (!this.isLand(x, y) || this.burnt.has(`${x},${y}`)) return 0;
    return x < 120 ? 1 : 2;
  }
  isLand(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < SIZE && y < 130;
  }
  taken(x: number, y: number): boolean {
    return this.rails.has(`${x},${y}`);
  }
  styleAt(): number {
    return this.style;
  }
  heightAt(): number {
    return 4;
  }
}

function site(id: number, of: Partial<Site> = {}): Site {
  return {
    id,
    type: "City",
    level: 1,
    x: 60,
    y: 60,
    owner: 1,
    rising: false,
    off: false,
    ...of,
  };
}

class Game {
  readonly world = new World();
  time = 0;
  readonly map = new PlaceMap(this.world, SIZE, SIZE, () => this.time);

  shows(...sites: Site[]): void {
    this.map.update(new Map(sites.map((s) => [s.id, s])));
    this.look();
  }
  look(): void {
    this.map.work(EVERYWHERE, 1, Infinity);
  }
  /** What stands, or will in a moment. */
  things(): Thing[] {
    return [...this.map.inside(EVERYWHERE)]
      .flatMap(([, s]) => s.things)
      .filter((t) => t.gone === 0);
  }
  names(): string[] {
    return this.things()
      .map((t) => `${t.picture.name}@${t.x},${t.y}`)
      .sort();
  }
}

const TREES = new Set(STYLES.flatMap((s) => s.trees));

/** What it takes of the land. Crowns may mingle: a tree is its trunk. */
const groundOf = ({ picture: p, x, y }: Thing) =>
  TREES.has(p.name)
    ? { x: x - 2, y: y - 4, w: 4, h: 4 }
    : { x: x - p.plot[0] / 2, y: y - p.plot[1], w: p.plot[0], h: p.plot[1] };

/** Every pair of `things` whose grounds meet. */
function clashes(things: Thing[]): string[] {
  const out: string[] = [];
  things.forEach((a, i) => {
    for (const b of things.slice(i + 1)) {
      if (overlap(groundOf(a), groundOf(b))) {
        out.push(`${a.picture.name} on ${b.picture.name} at ${a.x},${a.y}`);
      }
    }
  });
  return out;
}

describe("the stones of the named battles", () => {
  const stones = (game: Game) =>
    game
      .things()
      .filter((t) => t.picture.name === "battlestone")
      .map((t) => [Math.floor(t.x / PX), t.born > 0]);

  it("stand where they are told, and only from close by", () => {
    const game = new Game();
    game.time = 100;
    game.map.setMemorials([{ x: 40, y: 50, fresh: false }]);
    game.time = 200;
    const both = [
      { x: 40, y: 50, fresh: false },
      { x: 90, y: 50, fresh: true },
    ];
    game.map.setMemorials(both);
    game.map.setMemorials(both);
    game.look();
    // The old one stands already, the new one goes up now.
    expect(stones(game)).toEqual([
      [40, false],
      [90, true],
    ]);
    for (const t of game.things()) expect(t.least).toBeGreaterThanOrEqual(2);
  });

  it("go when they are no longer told", () => {
    const game = new Game();
    game.map.setMemorials([{ x: 40, y: 50, fresh: false }]);
    game.look();
    game.time = 5;
    game.map.setMemorials([]);
    game.look();
    expect(stones(game)).toEqual([]);
  });

  it("take no ground from a town", () => {
    const plan = (stone: boolean) => {
      const game = new Game();
      if (stone) game.map.setMemorials([{ x: 40, y: 50, fresh: false }]);
      game.shows(site(1, { level: 4 }));
      return game.names().filter((n) => !n.startsWith("battlestone"));
    };
    expect(plan(true)).toEqual(plan(false));
  });
});

describe("the places on the map", () => {
  it("come out the same every time", () => {
    const plan = () => {
      const game = new Game();
      game.shows(site(1, { level: 6 }), site(2, { type: "Farm", x: 75 }));
      return game.names();
    };
    expect(plan()).toEqual(plan());
    expect(plan().length).toBeGreaterThan(20);
  });

  it("are planned as soon as the view comes to them, and not before", () => {
    const game = new Game();
    const west = { minX: 0, minY: 0, maxX: 40, maxY: 100 };
    const east = { minX: 80, minY: 0, maxX: 120, maxY: 100 };
    const near = (x: number) =>
      game.things().filter((t) => Math.abs(t.x / PX - x) < 15).length;
    const sites = [site(1, { x: 20 }), site(2, { x: 100 })];
    game.map.update(new Map(sites.map((s) => [s.id, s])));
    game.map.work(west, 1, Infinity);
    expect(near(20)).toBeGreaterThan(0);
    expect(near(100)).toBe(0);
    game.map.work(east, 1, Infinity);
    expect(near(100)).toBeGreaterThan(0);
  });

  it("appear at once in a view that stays still", () => {
    const game = new Game();
    game.shows(site(1));
    const alone = game.things().length;
    game.shows(site(1), site(2, { type: "Airport", x: 90 }));
    expect(game.things().length).toBeGreaterThan(alone);
  });

  it("make a city of the size of its level", () => {
    const sizes = [1, 3, 8].map((level) => {
      const game = new Game();
      game.shows(site(1, { level }));
      return game.things().length;
    });
    expect(sizes[1]).toBeGreaterThan(sizes[0]);
    expect(sizes[2]).toBeGreaterThan(sizes[1]);
  });

  it("keep the houses of a city that grows", () => {
    const game = new Game();
    game.shows(site(1, { level: 1 }));
    const before = game.things().filter((t) => t.picture.name !== "works");
    game.time = 10;
    game.shows(site(1, { level: 2 }));
    const after = new Set(game.things());
    const kept = before.filter((t) => after.has(t));
    expect(kept.length).toBeGreaterThanOrEqual(before.length - 3);
    // The new ones go up one after the other, from now on.
    const born = game.things().filter((t) => t.born >= 10);
    expect(born.length).toBeGreaterThan(0);
    expect(new Set(born.map((t) => t.born)).size).toBeGreaterThan(1);
  });

  it.each(STYLES.map((_, i) => i))(
    "never stand on one another, on a border or in the water (style %i)",
    (style) => {
      const game = new Game();
      game.world.style = style;
      game.shows(
        site(1, { level: 9 }),
        site(2, { level: 4, x: 72, y: 66 }),
        site(3, { type: "Airport", level: 2, x: 50, y: 78 }),
        site(4, { type: "Port", level: 3, x: 80, y: 128 }),
        site(5, { type: "Farm", level: 3, x: 66, y: 74 }),
        site(6, { type: "Factory", level: 2, x: 112, y: 60 }),
        site(7, { type: "Factory", owner: 2, x: 126, y: 60 }),
      );
      const things = game.things();
      expect(things.length).toBeGreaterThan(40);
      expect(clashes(things)).toEqual([]);
      for (const t of things) {
        if (t.afloat !== 0) {
          const { x, y, w, h } = groundOf(t);
          expect(
            game.world.isLand(
              Math.floor((x + w / 2) / PX),
              Math.floor((y + h / 2) / PX),
            ),
          ).toBe(false);
        } else {
          const owner = t.x < 120 * PX ? 1 : 2;
          expect(solid(game.world, groundOf(t), owner)).toBe(true);
        }
      }
    },
  );

  it.each(Object.keys(WORKS))("make a place of a %s", (type) => {
    const game = new Game();
    game.shows(site(1, { type, level: 3, y: 126 }));
    const [main, ...parts] = game.things();
    expect(main).toBeDefined();
    expect(parts.length).toBeGreaterThan(0);
    game.shows(site(1, { type, level: 3, y: 126, rising: true }));
    expect(game.things().some((t) => t.picture.name === "works")).toBe(true);
  });

  it("know every structure of the game", () => {
    const known = new Set(["City", ...Object.keys(WORKS)]);
    expect([...STRUCTURE_TYPES].filter((t) => !known.has(t))).toEqual([]);
  });

  it("make room for a new building", () => {
    const game = new Game();
    game.shows(site(1, { level: 9 }));
    const spot = { x: 60 * PX, y: 68 * PX };
    game.time = 20;
    game.shows(site(1, { level: 9 }), site(2, { type: "Port", y: 68 }));
    const core = {
      x: spot.x + 3 - CORE_W / 2,
      y: spot.y,
      w: CORE_W,
      h: CORE_H,
    };
    const inside = game.things().filter((t) => overlap(groundOf(t), core));
    expect(inside.map((t) => t.picture.name)).toHaveLength(1);
  });

  it("give way to a railway, but not the building itself", () => {
    const game = new Game();
    game.shows(site(1, { level: 6 }));
    for (let x = 0; x < 120; x++) game.world.rails.add(`${x},62`);
    game.time = 5;
    game.map.railsLaid(62, 62);
    game.look();
    const onRails = game
      .things()
      .filter((t) => !solid(game.world, groundOf(t), 1));
    // Only its heart may stay beside them.
    expect(onRails.length).toBeLessThanOrEqual(1);
  });

  it("burn with their land and come back later", () => {
    const game = new Game();
    game.shows(site(1, { level: 6 }));
    const whole = game.things().length;
    game.time = 100;
    const [house] = game
      .things()
      .filter((t) => t.picture.name !== "works" && t.y > 62 * PX);
    const [x, y] = [Math.floor(house.x / PX), Math.floor((house.y - 1) / PX)];
    game.world.burnt.add(`${x},${y}`);
    game.map.taken(x, y);
    expect(game.things()).not.toContain(house);
    game.look();
    expect(game.things().length).toBeLessThan(whole);
    game.world.burnt.clear();
    game.time = 140;
    game.look();
    expect(game.things().length).toBeGreaterThanOrEqual(whole - 2);
  });

  it("leave ruins, then bare land", () => {
    const game = new Game();
    game.shows(site(1, { level: 5 }));
    game.time = 50;
    game.shows();
    const left = [...game.map.inside(EVERYWHERE)].flatMap(([, s]) => s.things);
    const ruins = left.filter((t) => t.picture.name.startsWith("ruin"));
    expect(ruins).toHaveLength(1);
    expect(ruins[0].gone).toBeGreaterThan(50 + 40);
    game.time = 200;
    expect(
      [...game.map.inside(EVERYWHERE)].flatMap(([, s]) => s.things),
    ).toEqual([]);
    expect(game.map.claims.empty).toBe(true);
  });

  it("go dark while their building is off", () => {
    const game = new Game();
    game.shows(site(1, { level: 3 }));
    const lights = (at: number) => {
      game.time = at;
      game.look();
      return new Set(game.things().map((t) => t.state));
    };
    game.shows(site(1, { level: 3, off: true }));
    expect(lights(EMP_SPARK / 2)).toEqual(new Set([State.Well]));
    // One house after the other.
    expect(lights((EMP_SPARK + EMP_DARK) / 2).size).toBe(2);
    expect(lights(EMP_DARK + 0.1)).toEqual(new Set([State.Off]));
    game.shows(site(1, { level: 3 }));
    expect(lights(EMP_DARK + 0.1 + EMP_RELIGHT + 0.1)).toEqual(
      new Set([State.Well]),
    );
  });

  it("show what a building would look like before it is there", () => {
    const game = new Game();
    for (const type of STRUCTURE_TYPES) {
      const at = { type, x: 40, y: 40, owner: 1 };
      expect(game.map.planned({ ...at, allowed: true })?.state).toBe(
        State.Planned,
      );
      expect(game.map.planned({ ...at, allowed: false })?.state).toBe(
        State.Refused,
      );
    }
    expect(game.things()).toEqual([]);
  });
});

describe("the styles", () => {
  it("name only pictures that exist", () => {
    const known = new Set(PICTURES.map((p) => p.name));
    const missing = STYLES.flatMap((s) => [
      ...s.great,
      ...s.town,
      ...s.village,
      ...s.towers,
      ...s.flats,
      ...s.rows,
      ...s.houses,
      ...s.trees,
      s.farms.house,
      ...Object.keys(WORKS).flatMap((type) => [
        WORKS[type].main(5, s),
        ...partsOf(type, 5, s).flatMap((p) =>
          p.how === "stand" ? p.rows.flat() : [],
        ),
      ]),
    ]).filter((n) => !known.has(n));
    expect(missing).toEqual([]);
  });
});
