import { PX } from "src/client/render/gl/places/PlaceAtlas";
import { PlaceMap } from "src/client/render/gl/places/PlaceMap";
import {
  Grade,
  type Land,
  overlap,
  type Site,
  type Span,
  SpanKind,
  type Thing,
} from "src/client/render/gl/places/Plan";
import { STYLES } from "src/client/render/gl/places/Styles";
import { WAYS } from "src/client/render/gl/places/Ways";
import { describe, expect, it } from "vitest";

const SIZE = 240;
const EVERYWHERE = { minX: 0, minY: 0, maxX: SIZE, maxY: SIZE };
const HOUR = 3600;

/** Land with a river from north to south, `river` tiles wide, at x = 120. */
class World implements Land {
  readonly owners = new Map<string, number>();
  river = 3;
  /** Where the second country begins. */
  border = SIZE;

  ownerAt(x: number, y: number): number {
    if (!this.isLand(x, y)) return 0;
    return x < this.border ? 1 : 2;
  }
  isLand(x: number, y: number): boolean {
    if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return false;
    return x < 120 || x >= 120 + this.river;
  }
  /** Tracks from west to east, if any: their middle row. */
  tracks = NaN;
  taken(_x: number, y: number): boolean {
    return Math.abs(y - this.tracks) <= 1;
  }
  styleAt(): number {
    return 1;
  }
  heightAt(x: number, y: number): number {
    if (this.isLand(x, y)) return 4;
    return Math.min(x - 119, 120 + this.river - x);
  }
}

class Game {
  readonly world = new World();
  time = 0;
  readonly map = new PlaceMap(this.world, SIZE, SIZE, () => this.time);

  has(...sites: Site[]): this {
    this.map.update(new Map(sites.map((s) => [s.id, s])));
    return this;
  }
  at(clock: number): this {
    this.map.tick(clock * 10);
    for (let i = 0; i < 4; i++) {
      this.time += 10;
      this.map.work(EVERYWHERE, 3, Infinity);
    }
    return this;
  }
  private squares() {
    return [...this.map.inside(EVERYWHERE)].map(([, s]) => s);
  }
  spans(kind: SpanKind = SpanKind.Road): Span[] {
    return this.squares()
      .flatMap((s) => s.spans)
      .filter((s) => s.gone === 0 && s.kind === kind);
  }
  things(): Thing[] {
    return this.squares()
      .flatMap((s) => s.things)
      .filter((t) => t.gone === 0);
  }
}

const city = (id: number, x: number, y: number, of: Partial<Site> = {}) => ({
  id,
  type: "City",
  level: 2,
  x,
  y,
  owner: 1,
  rising: false,
  off: false,
  ...of,
});
const A = city(1, 40, 60);
const B = city(2, 90, 80);

describe("the roads", () => {
  it("come after a while and get greater", () => {
    const game = new Game().has(A, B);
    expect(game.at(0).spans()).toEqual([]);
    const grades = [200, 700, HOUR].map((clock) => {
      const spans = game.at(clock).spans();
      expect(spans.length).toBeGreaterThan(0);
      // All of it is of one kind: the old road went when the new one came.
      expect(new Set(spans.map((s) => s.grade)).size).toBe(1);
      return spans[0].grade;
    });
    expect(grades).toEqual([Grade.Track, Grade.Road, Grade.Highway]);
  });

  it("run without a gap from one town to the other", () => {
    const spans = new Game().has(A, B).at(HOUR).spans();
    const ends = new Map<string, number>();
    for (const s of spans) {
      for (const p of [`${s.ax},${s.ay}`, `${s.bx},${s.by}`]) {
        ends.set(p, (ends.get(p) ?? 0) + 1);
      }
    }
    const loose = [...ends].filter(([, n]) => n === 1).map(([p]) => p);
    expect(loose.length).toBe(2);
    for (const { x, y } of [A, B]) {
      const near = loose.some((p) => {
        const [px, py] = p.split(",").map(Number);
        return Math.hypot(px / PX - x, py / PX - y) < 14;
      });
      expect(near).toBe(true);
    }
  });

  it("cross a river on a bridge, and no sea", () => {
    const over = new Game().has(city(1, 100, 80), city(2, 145, 90));
    expect(over.at(HOUR).spans(SpanKind.Bridge).length).toBe(1);
    for (const s of over.spans()) {
      for (const x of [s.ax, s.bx]) {
        expect(over.world.isLand(Math.floor(x / PX), 80)).toBe(true);
      }
    }
    const sea = new Game();
    sea.world.river = 14;
    sea.has(city(1, 100, 80), city(2, 155, 90)).at(HOUR);
    expect(sea.spans()).toEqual([]);
    expect(sea.spans(SpanKind.Bridge)).toEqual([]);
  });

  it("join only towns of one country", () => {
    const game = new Game();
    game.world.border = 65;
    game.has(A, city(2, 90, 80, { owner: 2 })).at(HOUR);
    expect(game.spans()).toEqual([]);
  });

  it("go straight over tracks, never along them", () => {
    const game = new Game();
    game.world.tracks = 60;
    game.has(city(1, 30, 50), city(2, 95, 70)).at(HOUR);
    const over = game
      .spans()
      .filter(({ ay, by }) => Math.abs((ay + by) / 2 / PX - 60.5) < 1.5);
    const long = over.reduce((n, s) => n + Math.abs(s.bx - s.ax), 0);
    expect(over.length).toBeGreaterThan(0);
    expect(long / PX).toBeLessThan(2);
  });

  it("stay when a town is taken, but nobody drives there", () => {
    const game = new Game().has(A, B).at(HOUR);
    const before = game.spans().length;
    expect(game.spans().every((s) => s.busy > 0)).toBe(true);
    game.has(A, { ...B, owner: 2 }).at(HOUR + 60);
    expect(game.spans().length).toBe(before);
    expect(game.spans().every((s) => s.busy === 0)).toBe(true);
  });

  it("go with the town they led to", () => {
    const game = new Game().has(A, B).at(HOUR);
    game.has(A).at(HOUR + 60);
    expect(game.spans()).toEqual([]);
  });

  it("make one net: no two roads side by side", () => {
    const towns = [A, B, city(3, 60, 130), city(4, 95, 150), city(5, 30, 170)];
    const spans = new Game()
      .has(...towns)
      .at(HOUR)
      .spans();
    // Tiles with a road, each paved by one of them only.
    const by = new Map<string, Set<number>>();
    for (const s of spans) {
      const n = Math.ceil(Math.hypot(s.bx - s.ax, s.by - s.ay) / 3);
      for (let i = 0; i <= n; i++) {
        const x = Math.floor((s.ax + ((s.bx - s.ax) * i) / n) / PX);
        const y = Math.floor((s.ay + ((s.by - s.ay) * i) / n) / PX);
        const key = `${x},${y}`;
        by.set(key, (by.get(key) ?? new Set()).add(s.seed));
      }
    }
    const shared = [...by.values()].filter((seeds) => seeds.size > 1).length;
    expect(by.size).toBeGreaterThan(60);
    expect(shared / by.size).toBeLessThan(0.12);
  });

  it("have nothing standing on them", () => {
    const game = new Game()
      .has(A, B, city(3, 60, 130))
      .at(200)
      .at(HOUR);
    const paved = game.spans().flatMap((s) => {
      const n = Math.ceil(Math.hypot(s.bx - s.ax, s.by - s.ay) / 3);
      return Array.from({ length: n }, (_, i) => ({
        x: s.ax + ((s.bx - s.ax) * (i + 0.5)) / n - 1,
        y: s.ay + ((s.by - s.ay) * (i + 0.5)) / n - 1,
        w: 2,
        h: 2,
      }));
    });
    const heart = ({ x, y }: { x: number; y: number }) =>
      [A, B, city(3, 60, 130)].some(
        (c) => Math.hypot(x / PX - c.x, y / PX - c.y) < 6,
      );
    const trees = new Set(STYLES.flatMap((s) => s.trees));
    for (const t of game.things()) {
      if (t.roam || heart(t) || trees.has(t.picture.name)) continue;
      const [w, d] = t.picture.plot;
      const foot = { x: t.x - w / 2, y: t.y - d, w, h: d };
      const on = paved.some((p) => overlap(p, foot));
      expect(on, `${t.picture.name} at ${t.x},${t.y}`).toBe(false);
    }
  });

  it("are mended after a bomb", () => {
    const game = new Game().has(A, B).at(HOUR);
    const before = game.spans().length;
    const owner = game.world.ownerAt;
    const hole = (x: number, y: number) => Math.hypot(x - 65, y - 70) < 9;
    game.world.ownerAt = (x, y) =>
      hole(x, y) ? 0 : owner.call(game.world, x, y);
    for (let y = 55; y < 85; y++) {
      for (let x = 50; x < 80; x++) if (hole(x, y)) game.map.taken(x, y);
    }
    game.at(HOUR + 5);
    expect(game.spans().length).toBeLessThan(before);
    game.world.ownerAt = owner;
    game.at(HOUR + 60).at(HOUR + 120);
    expect(game.spans().length).toBe(before);
  });

  it("are built their own way in every region", () => {
    for (const { name } of STYLES) expect(WAYS[name], name).toBeDefined();
    const ways = Object.values(WAYS).map((w) => JSON.stringify(w));
    expect(new Set(ways).size).toBeGreaterThan(30);
  });
});

describe("the power lines", () => {
  const mill = city(9, 70, 40, { type: "Factory" });

  it("lead from a factory to the nearest town", () => {
    const game = new Game().has(A, B, mill);
    const pylons = () =>
      game.things().filter((t) => t.picture.name === "pylon").length;
    game.at(60);
    expect(pylons()).toBe(0);
    game.at(HOUR);
    expect(pylons()).toBeGreaterThan(1);
    expect(game.spans(SpanKind.Wire).length).toBe(2 * (pylons() - 1));
  });

  it("fall with it", () => {
    const game = new Game().has(A, B, mill).at(HOUR);
    game.has(A, B).at(HOUR + 60);
    expect(game.spans(SpanKind.Wire)).toEqual([]);
  });
});
