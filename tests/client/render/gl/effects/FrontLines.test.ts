import { describe, expect, it } from "vitest";
import {
  CELL,
  FrontKind,
  FrontLines,
  gathering,
  type FrontSense,
  type Stretch,
} from "../../../../../src/client/render/gl/effects/FrontLines";

const A = 1;
const B = 2;

/** Two countries face to face, A on the left of a line that moves right. */
class World implements FrontSense {
  /** Troops a tile of each, against a usual 10. */
  troops: Record<number, number> = { [A]: 10, [B]: 10 };
  /** All the troops of each: the greatest there are. */
  armies: Record<number, number> = { [A]: 10_000, [B]: 10_000 };
  attacks: Record<string, number> = { "1-2": 4000 };
  tiles = 20000;
  player = A;
  line = 100;

  ownerAt(x: number): number {
    return x < this.line ? A : B;
  }
  troopsAt(owner: number): number {
    return this.troops[owner] ?? 0;
  }
  attack(a: number, b: number): number {
    return this.attacks[`${a}-${b}`] ?? 0;
  }
  usual(): number {
    return 10;
  }
  tilesOf(): number {
    return this.tiles;
  }
  army(owner: number): number {
    return this.armies[owner] ?? 0;
  }
  home(owner: number): number {
    const out = Object.entries(this.attacks).filter(([k]) =>
      k.startsWith(`${owner}-`),
    );
    return this.army(owner) - out.reduce((sum, [, n]) => sum + n, 0);
  }
  great(): number {
    return 10_000;
  }
  me(): number {
    return this.player;
  }
}

/** A takes `perTick` tiles a tick on every square of `high` rows. */
function push(
  fronts: FrontLines,
  world: World,
  ticks: number,
  { high = 80, perTick = 3 } = {},
): Stretch[] {
  for (let t = 0; t < ticks; t++) {
    const x = world.line - 1;
    for (let y = 0; y < high; y += CELL) {
      for (let n = 0; n < perTick; n++) {
        fronts.taken(x, y + n, world.ownerAt(x + 1) === B ? B : A, A);
      }
    }
    fronts.tick();
  }
  return [...fronts.stretches.values()];
}

const mean = (list: Stretch[]) =>
  list.reduce((sum, s) => sum + s.heat, 0) / list.length;

describe("front lines", () => {
  it("walks into empty land without a fight", () => {
    const world = new World();
    const fronts = new FrontLines(world);
    for (let t = 0; t < 20; t++) {
      fronts.taken(50, 50, 0, A);
      fronts.tick();
    }
    const [s] = [...fronts.stretches.values()];
    expect(s.kind).toBe(FrontKind.Advance);
    expect(s.heat).toBe(0);
  });

  it("fights harder when more troops strike each other", () => {
    const raid = new World();
    raid.attacks = { "1-2": 400 };
    const war = new World();
    war.attacks = { "1-2": 5000, "2-1": 4000 };
    const calm = mean(push(new FrontLines(raid), raid, 100));
    const hard = mean(push(new FrontLines(war), war, 100));
    expect(hard).toBeGreaterThan(calm * 3);
  });

  it("stays a skirmish when a small blow comes back", () => {
    const world = new World();
    world.attacks = { "1-2": 800, "2-1": 500 };
    const list = push(new FrontLines(world), world, 100);
    expect(list.every((s) => s.kind <= FrontKind.Skirmish)).toBe(true);
  });

  it("takes some seconds of hard fighting before the ground burns", () => {
    const world = new World();
    world.attacks = { "1-2": 6000, "2-1": 6000 };
    const fronts = new FrontLines(world);
    const burns = (list: Stretch[]) =>
      list.some((s) => s.kind === FrontKind.Furnace);
    expect(burns(push(fronts, world, 10))).toBe(false);
    expect(burns(push(fronts, world, 90))).toBe(true);
  });

  it("makes no noise against an army that isn't there", () => {
    const world = new World();
    world.troops = { [A]: 60, [B]: 0 };
    const list = push(new FrontLines(world), world, 40);
    expect(list.every((s) => s.kind === FrontKind.Advance)).toBe(true);
  });

  it("answers the attacked country's own blows", () => {
    const silent = new World();
    const angry = new World();
    angry.attacks["2-1"] = 4000;
    const alone = mean(push(new FrontLines(silent), silent, 100));
    const answered = mean(push(new FrontLines(angry), angry, 100));
    expect(answered).toBeGreaterThan(alone * 1.3);
  });

  it("burns in a few places when two great armies strike each other", () => {
    const world = new World();
    world.attacks = { "1-2": 6000, "2-1": 6000 };
    const list = push(new FrontLines(world), world, 100, { high: 400 });
    const burning = list.filter((s) => s.kind === FrontKind.Furnace);
    expect(burning.length).toBeGreaterThan(0);
    expect(burning.length).toBeLessThanOrEqual(5);
  });

  it("shows the same war a grade lower when it is not the player's", () => {
    const kinds = (me: number) => {
      const world = new World();
      world.player = me;
      world.attacks = { "1-2": 6000, "2-1": 6000 };
      const list = push(new FrontLines(world), world, 100);
      return new Set(list.map((s) => s.kind));
    };
    expect(kinds(A)).toContain(FrontKind.Furnace);
    expect(kinds(B)).toContain(FrontKind.Furnace);
    const seen = kinds(99);
    expect(seen).not.toContain(FrontKind.Furnace);
    expect(seen).toContain(FrontKind.Battle);
  });

  it("weighs the player's wars against their own army", () => {
    const heat = (me: number) => {
      const world = new World();
      world.player = me;
      world.armies = { [A]: 2000, [B]: 2000 };
      world.attacks = { "1-2": 900, "2-1": 800 };
      return mean(push(new FrontLines(world), world, 100));
    };
    expect(heat(A)).toBeGreaterThan(heat(99) * 2);
  });

  it("breaks through where the line gives way fast", () => {
    const world = new World();
    world.attacks = { "1-2": 5000, "2-1": 1500 };
    const list = push(new FrontLines(world), world, 100, { perTick: 7 });
    expect(list.some((s) => s.kind === FrontKind.Breakthrough)).toBe(true);
  });

  it("has one hottest place a war, and none on a tiny front", () => {
    const world = new World();
    world.attacks = { "1-2": 6000, "2-1": 6000 };
    const long = push(new FrontLines(world), world, 100, { high: 160 });
    expect(long.filter((s) => s.hottest)).toHaveLength(1);
    const small = push(new FrontLines(world), world, 100, { high: CELL });
    expect(small.filter((s) => s.hottest)).toHaveLength(0);
  });

  it("keeps a small island's fight small", () => {
    const wide = new World();
    const islet = new World();
    islet.tiles = 60;
    const long = push(new FrontLines(wide), wide, 20, { high: 240 });
    const short = push(new FrontLines(islet), islet, 20, { high: CELL });
    expect(short[0].room).toBeLessThan(long[0].room / 1.8);
  });

  it("turns round when the other side takes the land back", () => {
    const fronts = new FrontLines(new World());
    fronts.taken(50, 50, B, A);
    for (let t = 0; t < 5; t++) {
      for (let n = 0; n < 3; n++) fronts.taken(50, 50 + n, A, B);
      fronts.tick();
    }
    const [s] = [...fronts.stretches.values()];
    expect(s.taker).toBe(B);
    expect(s.loser).toBe(A);
  });

  it("forgets a stretch once nobody fights there", () => {
    const world = new World();
    world.attacks = {};
    const fronts = new FrontLines(world);
    push(fronts, world, 3);
    expect(fronts.stretches.size).toBeGreaterThan(0);
    for (let t = 0; t < 20; t++) fronts.tick();
    expect(fronts.stretches.size).toBe(0);
  });

  it("holds a line that an attack still leans on", () => {
    const world = new World();
    const fronts = new FrontLines(world);
    push(fronts, world, 3);
    for (let t = 0; t < 40; t++) fronts.tick();
    expect(fronts.stretches.size).toBeGreaterThan(0);
  });

  it("gathers the fighting smoothly, between 0 and 1", () => {
    let last = gathering(0, 40, 0);
    for (let x = 1; x < 400; x++) {
      const g = gathering(x, 40, 0);
      expect(g).toBeGreaterThanOrEqual(0);
      expect(g).toBeLessThanOrEqual(1);
      expect(Math.abs(g - last)).toBeLessThan(0.08);
      last = g;
    }
  });
});
