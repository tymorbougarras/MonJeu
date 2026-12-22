import {
  EMP_DARK,
  EMP_RELIGHT,
  EMP_SPARK,
} from "src/client/render/gl/effects/empTimes";
import { brokenOf, PICTURES, PX } from "src/client/render/gl/places/PlaceAtlas";
import { PlaceMap } from "src/client/render/gl/places/PlaceMap";
import {
  CORE_H,
  CORE_W,
  Ground,
  type Land,
  overlap,
  type Patch,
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

/** What it looks like, and which house it was. */
const stateOf = (t: Thing) => t.picture.name.split("~")[1] ?? "whole";
const wholeOf = (t: Thing) => t.picture.name.split("~")[0];

describe("houses in a war", () => {
  class Front extends Game {
    clock = 100;

    constructor(level = 6, style = "british") {
      super();
      this.world.style = STYLES.findIndex((s) => s.name === style);
      this.map.tick(this.clock * 10);
      this.shows(site(1, { level }));
      this.waits(20);
    }
    /** Seconds go by, somebody looking on from close by. */
    waits(seconds: number, zoom = 3): this {
      for (let n = 0; n < seconds; n++) {
        this.clock++;
        this.time++;
        this.map.tick(this.clock * 10);
        // The countryside has its own tests.
        this.map.work(EVERYWHERE, zoom, Infinity, Infinity);
      }
      return this;
    }
    /** All of the land changes hands, on the map's side of it. */
    falls(from = 2): this {
      for (let y = 30; y < 90; y++) {
        for (let x = 20; x < 100; x++) this.map.taken(x, y, from);
      }
      return this;
    }
    houses(): Thing[] {
      return this.things().filter((t) => brokenOf(t.whole ?? t.picture).length);
    }
    states(): Record<string, number> {
      const out: Record<string, number> = {};
      for (const t of this.houses()) {
        out[stateOf(t)] = (out[stateOf(t)] ?? 0) + 1;
      }
      return out;
    }
    dust(): Patch[] {
      return [...this.map.inside(EVERYWHERE)]
        .flatMap(([, s]) => s.patches)
        .filter((p) => p.kind === Ground.Rubble && p.gone === 0);
    }
  }
  const places = (things: Thing[]) =>
    things
      .filter((t) => t.picture.name !== "wisp")
      .map((t) => `${wholeOf(t)}@${t.x},${t.y}`)
      .sort();

  it("are broken one by one, on the ground where they stood", () => {
    const game = new Front();
    const before = places(game.things());
    expect(game.states()).toEqual({ whole: game.houses().length });
    game.falls().waits(5);
    const once = game.states();
    expect(once.hurt).toBeGreaterThan(0);
    expect(once.ruin).toBeUndefined();
    game.falls().falls().falls().waits(5);
    const worst = game.states();
    expect(worst.ruin).toBeGreaterThan(0);
    expect(worst.hurt).toBeGreaterThan(once.hurt);
    expect(worst.whole).toBeGreaterThan(game.houses().length * 0.2);
    expect(places(game.things())).toEqual(before);
    // One heap of dust under each ruin.
    expect(game.dust()).toHaveLength(worst.ruin);
  });

  it("are mended in a long peace, and all as they were", () => {
    const game = new Front();
    const before = game.names();
    game.falls().falls().falls().waits(200);
    expect(game.states().ruin).toBeGreaterThan(0);
    let works = 0;
    for (let n = 0; n < 70; n++) {
      game.waits(10);
      works = Math.max(works, game.states().site ?? 0);
    }
    expect(works).toBeGreaterThan(0);
    expect(works).toBeLessThan(game.houses().length / 2);
    expect(game.names()).toEqual(before);
    expect(game.dust()).toHaveLength(0);
  });

  it("never touch what the game itself built", () => {
    const game = new Front(9);
    game.shows(
      site(1, { level: 9 }),
      site(2, { type: "Factory", x: 90, y: 60 }),
      site(3, { type: "Port", x: 60, y: 90 }),
    );
    game.waits(20);
    const hearts = () =>
      game
        .things()
        .filter((t) => !brokenOf(t.whole ?? t.picture).length)
        .filter((t) => t.picture.name !== "wisp")
        .map((t) => `${t.picture.name}@${t.x},${t.y}`)
        .sort();
    const before = hearts();
    game.falls().falls().falls().waits(5);
    game.map.ravages.struck(60, 60, 40);
    game.waits(5);
    expect(game.states().ruin).toBeGreaterThan(0);
    expect(hearts()).toEqual(before);
  });

  it("spare the houses a village is built round", () => {
    // Of all the regions, the savanna has a heart that is a house itself.
    const game = new Front(1, "savanna");
    const heart = () => game.houses().filter((t) => t.y <= 63 * PX + 6);
    const [huts] = game.houses().filter((t) => t.picture.name === "huts");
    expect(heart()).toContain(huts);
    game.falls().falls().falls();
    game.map.ravages.struck(60, 60, 40);
    game.waits(5);
    expect(stateOf(huts)).toBe("whole");
    // Nor when it is built anew where there was war.
    game.shows(site(1, { level: 1, rising: true }));
    game.waits(3);
    game.shows(site(1, { level: 1 }));
    game.waits(5);
    const now = heart().filter((t) => wholeOf(t) === "huts");
    expect(now.length).toBeGreaterThan(0);
    expect(now.map(stateOf)).toContain("whole");
  });

  it("are built again one by one, long after a bomb took them", () => {
    const game = new Front(9);
    const before = game.houses().length;
    const [x0, x1, y0, y1] = [20, 100, 40, 80];
    const all = (f: (x: number, y: number) => void) => {
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) f(x, y);
    };
    all((x, y) => game.world.burnt.add(`${x},${y}`));
    all((x, y) => game.map.taken(x, y, 1));
    game.waits(20);
    // It is held again, and still nobody comes back for minutes.
    game.world.burnt.clear();
    all((x, y) => game.map.taken(x, y, 0));
    game.waits(200);
    const early = game.states();
    expect(early.site ?? 0).toBe(0);
    expect(early.whole ?? 0).toBeLessThan(before * 0.2);
    const ruins = () => game.things().filter((t) => stateOf(t) === "ruin");
    expect(ruins().length).toBeGreaterThan(before * 0.3);
    let last = early.whole ?? 0;
    let steps = 0;
    for (let n = 0; n < 60; n++) {
      game.waits(10);
      const whole = game.states().whole ?? 0;
      expect(whole - last).toBeLessThan(before * 0.35);
      if (whole > last) steps++;
      last = whole;
    }
    expect(steps).toBeGreaterThan(4);
    expect(last).toBeGreaterThan(before * 0.8);
    expect(ruins()).toEqual([]);
    expect(clashes(game.things())).toEqual([]);
  });

  it("of a city nobody saw being taken are old all the same", () => {
    const game = new Front(6);
    const far = { minX: 180, minY: 0, maxX: 190, maxY: 10 };
    const other = new Game();
    other.map.ravages = game.map.ravages;
    other.time = 1000;
    other.map.tick(game.clock * 10);
    const looks = (view = EVERYWHERE) =>
      other.map.work(view, 3, Infinity, Infinity);
    other.map.update(new Map([[1, site(1, { level: 6, owner: 2 })]]));
    looks(far);
    for (let y = 30; y < 90; y++) {
      for (let x = 20; x < 100; x++) {
        for (let n = 0; n < 3; n++) other.map.taken(x, y, 2);
      }
    }
    other.time += 30;
    other.map.tick((game.clock + 30) * 10);
    other.map.update(new Map([[1, site(1, { level: 6 })]]));
    looks();
    const states = other.things().map(stateOf);
    expect(states).toContain("ruin");
    expect(states).not.toContain("site");
  });

  it("show the war they went through to who comes later", () => {
    const game = new Front();
    const far = { minX: 180, minY: 0, maxX: 190, maxY: 10 };
    game.falls().falls().falls();
    // Nobody looks: nothing is worked out.
    game.map.tick(++game.clock * 10);
    game.map.work(far, 3, Infinity, Infinity);
    expect(game.states().ruin).toBeUndefined();
    game.time += 60;
    game.map.work(EVERYWHERE, 3, Infinity, Infinity);
    expect(game.states().ruin).toBeGreaterThan(0);
    // It is no news: nothing falls down before their eyes.
    for (const t of game.houses()) expect(t.born).toBeLessThan(game.time - 30);
    // And what is only built now stands on the same ravages.
    const later = new Game();
    later.map.ravages = game.map.ravages;
    later.map.tick(game.clock * 10);
    later.shows(site(1, { level: 6 }));
    expect(later.names()).toEqual(game.names());
  });

  it("are not looked after from afar", () => {
    const game = new Front();
    game.falls().falls().falls().waits(30, 1);
    expect(game.states().ruin).toBeUndefined();
    game.waits(2);
    expect(game.states().ruin).toBeGreaterThan(0);
  });

  it("smoke here and there while the war is close by", () => {
    const game = new Front(9);
    const wisps = () => game.things().filter((t) => t.picture.name === "wisp");
    game.falls().falls().falls().waits(4);
    expect(wisps().length).toBeGreaterThan(0);
    expect(wisps().length).toBeLessThanOrEqual(3);
    game.waits(3, 2.5);
    expect(wisps()).toHaveLength(0);
    game.waits(3);
    expect(wisps().length).toBeGreaterThan(0);
    game.waits(20);
    expect(wisps()).toHaveLength(0);
  });

  it("can be asked how they are, and when they will be whole", () => {
    const game = new Front(9);
    const all = () => true;
    /** A point of its picture that no other one covers, tiles. */
    const at = (t: Thing) => {
      const { foot, at } = t.picture;
      for (let dy = 1; dy < at[3]; dy++) {
        for (let dx = 0; dx < at[2]; dx++) {
          const x = (t.x - foot[0] + dx + 0.5) / PX;
          const y = (t.y - foot[1] + at[3] - dy - 0.5) / PX;
          const seen = game.map.standingAt(x, y, all);
          if (seen?.picture !== wholeOf(t)) continue;
          if (game.map.standingAt(x, y, (o) => o !== t) === null) return [x, y];
        }
      }
      return null;
    };
    const asked = (t: Thing) => {
      const p = at(t);
      return p && game.map.standingAt(p[0], p[1], all);
    };
    const calm = game
      .houses()
      .map(asked)
      .filter((s) => s !== null);
    expect(calm.length).toBeGreaterThan(8);
    for (const s of calm) {
      expect(s).toMatchObject({ what: "house", site: 1, harm: "none" });
      expect(s.back).toBeNull();
      expect(s.since).toBeUndefined();
    }
    const war = game.clock;
    game.falls().falls().falls().waits(3);
    const words = { hurt: "damaged", ruin: "ruined", site: "rebuilding" };
    const states = new Set<string>();
    const promised: [Thing, number][] = [];
    for (const t of game.houses()) {
      const s = asked(t);
      if (s === null) continue;
      states.add(s.harm);
      expect(s.picture).toBe(wholeOf(t));
      const state = stateOf(t) as keyof typeof words;
      expect(s.harm).toBe(words[state] ?? "none");
      expect(s.since).toBeCloseTo(war, 0);
      if (s.harm === "none") continue;
      expect(s.why).toBe("front");
      promised.push([t, game.clock + s.back!]);
    }
    expect([...states].sort()).toEqual(["damaged", "none", "ruined"]);
    game.waits(10);
    const [first] = promised.sort((a, b) => a[1] - b[1]);
    expect(asked(first[0])!.why).toBe("fresh");
    // And it is as they said.
    for (const [t, when] of promised) {
      if (when > game.clock + 3) game.waits(Math.ceil(when - game.clock) - 3);
      expect(stateOf(t)).toBe("site");
      expect(asked(t)!.why).toBe("works");
      game.waits(5);
      expect(stateOf(t)).toBe("whole");
    }
  });

  it("are not taken for what stands in front of them, nor out of sight", () => {
    const game = new Front(3);
    const [core] = game.things().filter((t) => !brokenOf(t.picture).length);
    const heart = game.things().find((t) => t.y > 58 * PX && t.y < 64 * PX);
    expect(core).toBeDefined();
    const seen = game.map.standingAt(60.5, 60, () => true);
    expect(seen).toMatchObject({ what: "building", site: 1, harm: "none" });
    expect(seen!.picture).toBe(heart!.picture.name);
    expect(game.map.standingAt(60.5, 60, () => false)).toBeNull();
    expect(game.map.standingAt(150, 100, () => true)).toBeNull();
    // What is left of it belongs to nobody, and nobody will mend it.
    const [house] = game.houses();
    const p = [house.x / PX, (house.y - 2) / PX] as const;
    game.shows();
    game.waits(8);
    const left = game.map.standingAt(p[0], p[1], () => true);
    if (left !== null) {
      expect(left).toMatchObject({ site: -1, harm: "ruined", back: null });
    }
    game.map.setMemorials([{ x: 20, y: 20, fresh: false }]);
    game.waits(2);
    expect(game.map.standingAt(20.5, 20.8, () => true)?.what).toBe("memorial");
  });

  it("stay as ruins where a bomb left nobody, until somebody builds", () => {
    const game = new Front(9);
    const before = places(game.houses());
    for (let y = 40; y < 80; y++) {
      for (let x = 40; x < 80; x++) game.world.burnt.add(`${x},${y}`);
    }
    game.shows();
    for (let y = 40; y < 80; y++) {
      for (let x = 40; x < 80; x++) game.map.taken(x, y, 1);
    }
    game.waits(60);
    const left = game.things();
    expect(left.length).toBeGreaterThan(before.length * 0.4);
    expect(left.length).toBeLessThan(before.length * 0.9);
    for (const t of left) expect(t.picture.name).toMatch(/~ruin$/);
    for (const at of places(left)) expect(before).toContain(at);
    // The land is taken again, and a new city stands there. It is only new
    // houses that go up at once; see below for those of an old one.
    game.world.burnt.clear();
    game.shows(site(2, { level: 6 }));
    game.waits(6);
    const both = clashes(game.things());
    expect(both).toEqual([]);
    expect(game.states().site).toBeGreaterThan(5);
    game.waits(120);
    expect(game.states().whole).toBeGreaterThan(5);
    game.waits(400);
    expect(game.states().ruin).toBeUndefined();
  });
});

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
    const ruins = game.things().filter((t) => stateOf(t) === "ruin");
    expect(ruins.length).toBeLessThanOrEqual(1);
    expect(game.things().length - ruins.length).toBeLessThan(whole);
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
    // What is left of its houses stands longer.
    game.time = 200;
    expect(game.things().length).toBeGreaterThan(3);
    for (const t of game.things()) expect(t.picture.name).toMatch(/~ruin$/);
    game.time = 50 + 400;
    game.map.tick(1);
    game.time += 5;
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
