import {
  Age,
  DECKS,
  type KindName,
  KINDS,
  SHARED,
  SHORE,
  SIGHTS,
  WATERS,
} from "src/client/render/gl/places/Decks";
import { brokenOf, PICTURES, PX } from "src/client/render/gl/places/PlaceAtlas";
import { PlaceMap } from "src/client/render/gl/places/PlaceMap";
import {
  Ground,
  type Land,
  overlap,
  type Patch,
  type Site,
  Spare,
  type Thing,
} from "src/client/render/gl/places/Plan";
import { STYLES } from "src/client/render/gl/places/Styles";
import { describe, expect, it } from "vitest";

const SIZE = 280;
const EVERYWHERE = { minX: 0, minY: 0, maxX: SIZE, maxY: SIZE };
const styleOf = (name: string) => STYLES.findIndex((s) => s.name === name);

/** One country (1), the sea from y = 200 on. */
class World implements Land {
  readonly rails = new Set<string>();
  owner = 1;
  style = 0;
  burnt: ((x: number) => boolean) | null = null;

  ownerAt(x: number, y: number): number {
    if (this.burnt?.(x)) return 0;
    return this.isLand(x, y) ? this.owner : 0;
  }
  isLand(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < SIZE && y < 200;
  }
  taken(x: number, y: number): boolean {
    return this.rails.has(`${x},${y}`);
  }
  styleAt(): number {
    return this.style;
  }
  heightAt(_x: number, y: number): number {
    return this.isLand(1, y) ? 4 : Math.min(30, y - 199);
  }
}

class Game {
  readonly world = new World();
  time = 0;
  readonly map = new PlaceMap(this.world, SIZE, SIZE, () => this.time);

  constructor(style = "french") {
    this.world.style = styleOf(style);
    this.map.update(new Map());
  }
  /** At this second of the game, everything looked at. */
  at(clock: number): this {
    this.map.tick(clock * 10);
    this.time += 10;
    this.map.work(EVERYWHERE, 3, Infinity);
    return this;
  }
  builds(...sites: Site[]): this {
    this.map.update(new Map(sites.map((s) => [s.id, s])));
    return this;
  }
  private squares() {
    return [...this.map.inside(EVERYWHERE)].map(([, s]) => s);
  }
  things(): Thing[] {
    return this.squares()
      .flatMap((s) => s.things)
      .filter((t) => t.gone === 0);
  }
  /** What smokes for a while is on its way out already. */
  embers(): Patch[] {
    return this.squares()
      .flatMap((s) => s.patches)
      .filter((p) => p.kind === Ground.Rubble && p.gone > this.time);
  }
  wild(): Thing[] {
    return this.things().filter((t) => t.wild);
  }
  conquer(owner: number): void {
    const from = this.world.owner;
    this.world.owner = owner;
    for (let y = 0; y < 200; y++) {
      for (let x = 0; x < SIZE; x++) this.map.taken(x, y, from);
    }
  }
}

const city = (id: number, x: number, y: number): Site => ({
  id,
  type: "City",
  level: 3,
  x,
  y,
  owner: 1,
  rising: false,
  off: false,
});
const names = (things: Thing[]) => new Set(things.map((t) => t.picture.name));
const HOUR = 3600;
const PAINTED = new Set(PICTURES.map((p) => p.name));

describe("the decks", () => {
  it("give every region its own life", () => {
    for (const { name } of STYLES) {
      const deck = DECKS[name];
      expect(deck, name).toBeDefined();
      expect(deck.own.length, name).toBeGreaterThan(0);
      for (const kind of [...deck.own, ...deck.sights, deck.boat]) {
        expect(KINDS[kind], `${name}: ${kind}`).toBeDefined();
      }
    }
    // No two regions draw the same hand.
    const hands = STYLES.map(({ name }) => {
      const { own, sights, beast, game, wooded, life } = DECKS[name];
      return JSON.stringify([own, sights, beast, game, wooded, life]);
    });
    expect(new Set(hands).size).toBe(STYLES.length);
  });

  it("name only pictures that exist", () => {
    const missing: string[] = [];
    const check = (name: string, where: string) => {
      if (!name.startsWith("@") && !PAINTED.has(name)) {
        missing.push(`${where}: ${name}`);
      }
    };
    for (const [kind, { ages }] of Object.entries(KINDS)) {
      for (const [, pieces] of ages) {
        for (const p of pieces) {
          if ("put" in p) p.put.forEach((n) => check(n, kind));
        }
      }
    }
    for (const [name, { beast, game }] of Object.entries(DECKS)) {
      [...beast, ...game].forEach((n) => check(n, name));
    }
    expect(missing).toEqual([]);
  });

  it("use every kind there is", () => {
    const used = new Set<KindName>([...SHARED, ...SHORE, ...SIGHTS]);
    WATERS.forEach((k) => used.add(k));
    for (const { own, sights, boat, woods } of Object.values(DECKS)) {
      [...own, ...sights, boat].forEach((k) => used.add(k));
      if (woods !== null) used.add(woods);
    }
    const idle = Object.keys(KINDS).filter((k) => !used.has(k as KindName));
    expect(idle).toEqual([]);
  });

  it("grow from the first day on", () => {
    for (const [name, { ages }] of Object.entries(KINDS)) {
      const list = ages.map(([age]) => age);
      expect(list, name).toEqual([...list].sort((a, b) => a - b));
      expect(new Set(list).size, name).toBe(list.length);
    }
  });
});

describe("the wild", () => {
  it("comes out the same every time", () => {
    const list = () =>
      new Game()
        .at(HOUR)
        .wild()
        .map((t) => `${t.picture.name}@${t.x},${t.y}`)
        .sort();
    expect(list()).toEqual(list());
    expect(list().length).toBeGreaterThan(80);
  });

  it("differs from region to region", () => {
    const life = (style: string) => names(new Game(style).at(HOUR).wild());
    expect(life("nordic").has("reindeer")).toBe(true);
    expect(life("saharan").has("camel")).toBe(true);
    expect(life("saharan").has("reindeer")).toBe(false);
    expect(life("savanna").has("acacia")).toBe(true);
    expect(life("australian").has("kangaroo")).toBe(true);
  });

  it("starts with nature and fills up with people", () => {
    const roofs = new Set(STYLES.flatMap((s) => s.houses));
    const homes = (g: Game) =>
      g.wild().filter((t) => roofs.has(t.picture.name)).length;
    const game = new Game().builds(city(1, 100, 100));
    expect(homes(game.at(0))).toBe(0);
    expect(game.wild().length).toBeGreaterThan(0);
    const young = homes(game.at(400));
    const old = homes(game.at(HOUR));
    expect(young).toBeGreaterThan(0);
    expect(old).toBeGreaterThan(young);
  });

  it("stays as it is on nobody's land", () => {
    const game = new Game();
    game.world.owner = 0;
    game.at(HOUR);
    const things = game.wild();
    expect(things.length).toBeGreaterThan(0);
    const roofs = new Set(STYLES.flatMap((s) => s.houses));
    expect(things.filter((t) => roofs.has(t.picture.name))).toEqual([]);
  });

  it("keeps the sea for boats and the land for the rest", () => {
    const wet = new Set<string>();
    for (const kind of Object.values(KINDS)) {
      for (const [, pieces] of kind.ages) {
        for (const p of pieces) {
          if ("put" in p && p.wet) p.put.forEach((n) => wet.add(n));
        }
      }
    }
    for (const style of ["french", "japanese", "polynesian", "arctic"]) {
      for (const t of new Game(style).at(HOUR).wild()) {
        const dry = Math.floor((t.y - 1) / PX) < 200;
        expect(dry, `${t.picture.name} in ${style}`).toBe(
          !wet.has(t.picture.name),
        );
      }
    }
  });

  it("gives its ground to whoever builds", () => {
    const game = new Game().at(HOUR);
    const cities = [city(1, 100, 100), city(2, 160, 60), city(3, 60, 150)];
    game.builds(...cities).at(HOUR + 5);
    const ground = ({ picture: p, x, y }: Thing) => ({
      x: x - p.plot[0] / 2,
      y: y - p.plot[1],
      w: p.plot[0],
      h: p.plot[1],
    });
    const built = game.things().filter((t) => !t.wild);
    expect(built.length).toBeGreaterThan(20);
    for (const w of game.wild()) {
      if (w.roam) continue;
      for (const b of built) {
        expect(
          overlap(ground(w), ground(b)),
          `${w.picture.name} on ${b.picture.name}`,
        ).toBe(false);
      }
    }
  });

  it("makes way for a railway", () => {
    const game = new Game().at(HOUR);
    for (let y = 90; y < 92; y++) {
      for (let x = 0; x < SIZE; x++) game.world.rails.add(`${x},${y}`);
    }
    game.map.railsLaid(90, 91);
    game.at(HOUR + 5);
    for (const t of game.wild()) {
      if (t.roam) continue;
      const [w, d] = t.picture.plot;
      const foot = { x: t.x - w / 2, y: t.y - d, w, h: d };
      const track = { x: 0, y: 90 * PX, w: SIZE * PX, h: 2 * PX };
      expect(overlap(foot, track), t.picture.name).toBe(false);
    }
  });

  it("burns when the land is taken, some of it, and comes back", () => {
    const game = new Game("savanna").builds(city(1, 100, 100)).at(HOUR);
    const before = game.wild().length;
    game.conquer(2);
    expect(game.embers().length).toBeGreaterThan(0);
    const left = game.wild().length;
    expect(left).toBeLessThan(before);
    expect(left).toBeGreaterThan(before * 0.3);
    game.time += 200;
    game.at(HOUR + 200).at(HOUR + 1500);
    expect(game.wild().length).toBeGreaterThan(left);
  });

  it("waits for a long peace before a bombed village is back", () => {
    for (const style of ["french", "british", "slavic"]) {
      const game = new Game(style).at(HOUR);
      const roofs = () =>
        game.wild().filter((t) => brokenOf(t.whole ?? t.picture).length > 0);
      const before = roofs().length;
      expect(before, style).toBeGreaterThan(20);
      // Bombs in a row, which spare many of the tiles the glades are judged by.
      const gone = (x: number) => x % 24 < 9;
      game.world.burnt = gone;
      for (let y = 0; y < 200; y++) {
        for (let x = 0; x < SIZE; x++) if (gone(x)) game.map.taken(x, y, 1);
      }
      const spared = roofs().length;
      for (let n = 1; n <= 10; n++) game.at(HOUR + 3 * n);
      expect(spared, style).toBeLessThan(before * 0.75);
      // The land is held again: still nobody for minutes.
      game.world.burnt = null;
      for (let y = 0; y < 200; y++) {
        for (let x = 0; x < SIZE; x++) if (gone(x)) game.map.taken(x, y, 0);
      }
      for (let n = 1; n <= 20; n++) game.at(HOUR + 30 + 10 * n);
      expect(roofs().length, style).toBeLessThan(spared + before * 0.1);
      let last = spared;
      let steps = 0;
      for (let n = 1; n <= 100; n++) {
        const now = game.at(HOUR + 230 + 10 * n) && roofs().length;
        if (now > last) steps++;
        last = now;
      }
      expect(last, style).toBeGreaterThan(before * 0.5);
      expect(steps, style).toBeGreaterThan(5);
    }
  });

  it("does not lose a village at once: its houses break", () => {
    const game = new Game().builds(city(1, 150, 100)).at(HOUR);
    const villages = () =>
      game
        .wild()
        .filter((t) => brokenOf(t.whole ?? t.picture).length > 0)
        .map((t) => ({
          t,
          at: `${(t.whole ?? t.picture).name}@${t.x},${t.y}`,
        }));
    const before = villages();
    expect(before.length).toBeGreaterThan(20);
    for (const owner of [2, 1, 2]) game.conquer(owner);
    game.at(HOUR + 5);
    const after = villages();
    expect(after.map((v) => v.at)).toEqual(before.map((v) => v.at));
    const names = after.map(({ t }) => t.picture.name);
    const ruins = names.filter((n) => n.endsWith("~ruin")).length;
    const hurt = names.filter((n) => n.endsWith("~hurt")).length;
    expect(ruins).toBeGreaterThan(3);
    expect(hurt).toBeGreaterThan(ruins);
    expect(ruins + hurt).toBeLessThan(names.length * 0.8);
    // Long after, all of it is whole again.
    game.at(HOUR + 1500).at(HOUR + 1505);
    for (const { t } of villages()) expect(t.picture.name).not.toMatch(/~/);
  });

  it("says what scene it is", () => {
    const game = new Game().builds(city(1, 150, 100)).at(HOUR);
    const kinds = new Set<string | undefined>();
    let houses = 0;
    for (const t of game.wild()) {
      const [x, y] = [t.x / PX, (t.y - 1) / PX];
      const said = game.map.standingAt(x, y, (o) => o === t);
      if (said === null) continue;
      expect(said.site).toBe(-1);
      if (said.what === "house") houses++;
      else expect(said.what).toBe("wild");
      kinds.add(said.kind);
    }
    kinds.delete(undefined);
    expect(houses).toBeGreaterThan(20);
    expect(kinds.size).toBeGreaterThan(4);
    for (const kind of kinds) expect(KINDS[kind as KindName]).toBeDefined();
  });

  it("stands in every age it can have", () => {
    const game = new Game().builds(city(1, 100, 100)).at(HOUR);
    const modern = Object.values(KINDS).some((k) =>
      k.ages.some(([age]) => age === Age.Modern),
    );
    expect(modern).toBe(true);
    expect(names(game.wild()).has("turbine")).toBe(true);
  });
});

describe("on a slower PC", () => {
  it("leaves out the wild by halves, and never a town", () => {
    const game = new Game().builds(city(1, 100, 100)).at(HOUR);
    const wild = game.wild();
    const early = wild.filter((t) => t.spare === Spare.Early);
    expect(wild.every((t) => t.spare !== undefined)).toBe(true);
    expect(early.length / wild.length).toBeGreaterThan(0.2);
    expect(early.length / wild.length).toBeLessThan(0.6);
    const built = game.things().filter((t) => !t.wild);
    expect(built.some((t) => t.spare === undefined)).toBe(true);
  });

  it("does not even plan it when it would not show", () => {
    const game = new Game();
    game.map.tick(HOUR * 10);
    game.time += 10;
    game.map.work(EVERYWHERE, 3, Infinity, Infinity);
    expect(game.wild()).toHaveLength(0);
  });
});
