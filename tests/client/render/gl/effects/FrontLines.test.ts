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
  attacks: Record<string, number> = { "1-2": 1000 };
  tiles = 20000;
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

  it("fights harder when both armies are thick", () => {
    const thin = new World();
    thin.troops = { [A]: 10, [B]: 3 };
    const thick = new World();
    thick.troops = { [A]: 40, [B]: 40 };
    const calm = mean(push(new FrontLines(thin), thin, 40));
    const hard = mean(push(new FrontLines(thick), thick, 40));
    expect(hard).toBeGreaterThan(calm * 2);
  });

  it("makes no noise against an army that isn't there", () => {
    const world = new World();
    world.troops = { [A]: 60, [B]: 0 };
    const list = push(new FrontLines(world), world, 40);
    expect(list.every((s) => s.kind === FrontKind.Advance)).toBe(true);
  });

  it("answers the attacked country's own blows", () => {
    const silent = new World();
    silent.troops = { [A]: 20, [B]: 20 };
    const angry = new World();
    angry.troops = { [A]: 20, [B]: 20 };
    angry.attacks["2-1"] = 1000;
    const alone = mean(push(new FrontLines(silent), silent, 40));
    const answered = mean(push(new FrontLines(angry), angry, 40));
    expect(answered).toBeGreaterThan(alone * 1.3);
  });

  it("burns when two great armies strike each other", () => {
    const world = new World();
    world.troops = { [A]: 60, [B]: 60 };
    world.attacks["2-1"] = 1000;
    const list = push(new FrontLines(world), world, 40);
    expect(list.some((s) => s.kind === FrontKind.Furnace)).toBe(true);
  });

  it("breaks through where the line gives way fast", () => {
    const world = new World();
    world.troops = { [A]: 20, [B]: 12 };
    const list = push(new FrontLines(world), world, 40, { perTick: 7 });
    expect(list.some((s) => s.kind === FrontKind.Breakthrough)).toBe(true);
  });

  it("has one hottest place a war, and none on a tiny front", () => {
    const world = new World();
    world.troops = { [A]: 60, [B]: 60 };
    world.attacks["2-1"] = 1000;
    const long = push(new FrontLines(world), world, 40, { high: 160 });
    expect(long.filter((s) => s.hottest)).toHaveLength(1);
    const small = push(new FrontLines(world), world, 40, { high: CELL });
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
