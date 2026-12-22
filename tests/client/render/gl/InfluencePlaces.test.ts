import type { Shown } from "src/client/render/gl/influence/InfluenceBoard";
import {
  type Rising,
  risingOf,
  withoutLost,
} from "src/client/render/gl/influence/rising";
import { PlaceMap } from "src/client/render/gl/places/PlaceMap";
import type { Land, Site, Thing } from "src/client/render/gl/places/Plan";
import type { InfluenceVisual } from "src/client/render/types";
import { describe, expect, it } from "vitest";

const SIZE = 200;
const EVERYWHERE = { minX: 0, minY: 0, maxX: SIZE, maxY: SIZE };
const VICTIM = 1;
const HIRED = 9;

/** Land from row 100 down, all of it the victim's but a disc of the others'. */
class World implements Land {
  radius = 0;
  ownerAt(x: number, y: number): number {
    if (!this.isLand(x, y)) return 0;
    return Math.hypot(x - 100, y - 104) < this.radius ? HIRED : VICTIM;
  }
  isLand(x: number, y: number): boolean {
    return x >= 0 && y >= 100 && x < SIZE && y < SIZE;
  }
  taken(): boolean {
    return false;
  }
  styleAt(): number {
    return 0;
  }
  heightAt(): number {
    return 4;
  }
}

class Game {
  readonly world = new World();
  time = 100;
  readonly map = new PlaceMap(this.world, SIZE, SIZE, () => this.time);

  under(
    over: Partial<InfluenceVisual>,
    from = 100,
    to = 200,
    rises: Rising | null = null,
  ): void {
    const visual: InfluenceVisual = {
      id: 5,
      kind: "mercenaries",
      target: VICTIM,
      startTick: from * 10,
      endTick: to * 10,
      endedTick: null,
      broken: false,
      tile: 104 * SIZE + 100,
      tiles: null,
      other: HIRED,
      progress: 1,
      pot: 0,
      yours: false,
      ...over,
    };
    const area = EVERYWHERE;
    const rising =
      rises ?? (visual.tiles && risingOf(visual.tiles, SIZE, visual.id));
    const shown: Shown = {
      ...{ visual, from, to, area, x: 100, y: 104 },
      ...{ reach: 100, near: false, rising },
    };
    this.map.setInfluences([shown]);
  }

  /** `seconds` go by. */
  play(seconds: number): void {
    for (let i = 0; i < seconds; i++) this.map.tick(++this.time * 10);
  }

  standing(...names: string[]): Thing[] {
    return [...this.map.inside(EVERYWHERE)]
      .flatMap(([, s]) => s.things)
      .filter((t) => t.gone === 0 && names.includes(t.picture.name));
  }
}

const CAMP = ["greytents", "greytruck", "greypost"];

describe("the mercenaries' camps", () => {
  it("stand on the land they took only, more of them as they gain ground", () => {
    const g = new Game();
    g.under({});
    g.play(3);
    expect(g.standing(...CAMP)).toHaveLength(0);
    g.world.radius = 7;
    g.play(3);
    const first = g.standing(...CAMP);
    expect(first.length).toBeGreaterThan(0);
    g.world.radius = 45;
    g.play(20);
    const all = g.standing(...CAMP);
    expect(all.length).toBeGreaterThan(first.length + 4);
    // A few signs of life, not a town.
    expect(all.length).toBeLessThan(18);
    for (const t of all) {
      expect(g.world.ownerAt(Math.floor(t.x / 6), Math.floor(t.y / 6))).toBe(
        HIRED,
      );
    }
  });

  it("go where the land is lost, and when they leave", () => {
    const g = new Game();
    g.world.radius = 45;
    g.under({});
    g.play(20);
    g.world.radius = 7;
    g.play(2);
    const left = g.standing(...CAMP);
    expect(left.length).toBeGreaterThan(0);
    for (const t of left) {
      expect(Math.hypot(t.x / 6 - 100, t.y / 6 - 104)).toBeLessThan(10);
    }
    g.map.setInfluences([]);
    expect(g.standing(...CAMP)).toHaveLength(0);
  });
});

describe("the camps of an army", () => {
  const born = (g: Game) => g.standing(...CAMP).map((t) => t.born);

  it("go up one by one, those set up late too", () => {
    const g = new Game();
    g.under({});
    g.world.radius = 7;
    g.play(12);
    g.world.radius = 45;
    g.play(20);
    for (const at of born(g)) expect(at).toBeGreaterThanOrEqual(100);
  });

  it("stand already when the army was there before anybody looked", () => {
    const g = new Game();
    g.world.radius = 45;
    g.under({}, 40);
    g.play(8);
    expect(born(g).length).toBeGreaterThan(4);
    for (const at of born(g)) expect(at).toBeLessThan(0);
  });
});

describe("a guerrilla", () => {
  it("opens its hideouts one by one, each with a barricade, then goes", () => {
    const g = new Game();
    const tiles: number[] = [];
    for (let y = 110; y < 150; y++) {
      for (let x = 60; x < 110; x++) tiles.push(y * SIZE + x);
    }
    g.under({ kind: "guerrilla", other: HIRED, tiles });
    g.play(2);
    const soon = g.standing("hideout").length;
    expect(soon).toBeGreaterThan(0);
    g.play(15);
    const holes = g.standing("hideout");
    expect(holes.length).toBeGreaterThan(soon);
    expect(holes.length).toBeLessThan(10);
    expect(g.standing("barricade")).toHaveLength(holes.length);
    g.map.setInfluences([]);
    expect(g.standing("hideout", "barricade")).toHaveLength(0);
  });

  it("leaves the hideouts soldiers found", () => {
    const g = new Game();
    const tiles: number[] = [];
    for (let y = 110; y < 150; y++) {
      for (let x = 60; x < 110; x++) tiles.push(y * SIZE + x);
    }
    const rising = risingOf(tiles, SIZE, 5)!;
    const over = { kind: "guerrilla", other: HIRED, tiles } as const;
    g.under(over, 100, 200, rising);
    g.play(17);
    const before = g.standing("hideout").length;
    const left = tiles.filter((t) => t % SIZE < 80);
    g.under(over, 100, 200, withoutLost(rising, left, SIZE));
    g.play(8);
    const holes = g.standing("hideout");
    expect(holes.length).toBeGreaterThan(0);
    expect(holes.length).toBeLessThan(before);
    for (const t of holes) expect(t.x / 6).toBeLessThan(86);
    expect(g.standing("barricade")).toHaveLength(holes.length);
  });
});

describe("the embargo", () => {
  const port: Site = {
    ...{ id: 1, type: "Port", level: 1, x: 100, y: 100, owner: VICTIM },
    ...{ rising: false, off: false },
  };

  it("closes a port with a boom, then its goods pile up", () => {
    const g = new Game();
    g.map.update(new Map([[1, port]]));
    g.map.work(EVERYWHERE, 1, Infinity);
    g.under({ kind: "embargo", other: 0 });
    g.play(2);
    expect(g.standing("boomfloat", "boomcork").length).toBeGreaterThan(5);
    expect(g.standing("heap", "heap2", "heap3")).toHaveLength(0);
    g.play(40);
    expect(g.standing("heap3")).toHaveLength(1);
    expect(g.standing("heap", "heap2")).toHaveLength(0);
    g.map.setInfluences([]);
    expect(
      g.standing("boomfloat", "boomcork", "heap", "heap2", "heap3"),
    ).toHaveLength(0);
  });

  it("bars the runways only of those whose planes can't fly", () => {
    const g = new Game();
    const airport: Site = { ...port, type: "Airport", y: 120 };
    g.map.update(new Map([[1, airport]]));
    g.map.work(EVERYWHERE, 1, Infinity);
    g.under({ kind: "embargo", other: 0, progress: 0 });
    g.play(2);
    expect(g.standing("trestle")).toHaveLength(0);
    g.under({ kind: "embargo", other: 0, progress: 1 });
    g.play(2);
    expect(g.standing("trestle").length).toBeGreaterThan(0);
    // A well works again.
    g.under({ kind: "embargo", other: 0, progress: 0 });
    g.play(2);
    expect(g.standing("trestle")).toHaveLength(0);
  });
});
