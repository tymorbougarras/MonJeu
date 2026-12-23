import { CELL } from "src/client/render/gl/effects/FrontLines";
import { Harm, type Land } from "src/client/render/gl/places/Plan";
import { MENDS, PEACE, Ravages } from "src/client/render/gl/places/Ravages";
import type { Scar } from "src/client/render/gl/traces/WarScars";
import { describe, expect, it } from "vitest";

const W = 160;
const H = 120;
/** A street of a hundred houses, from the least lucky to the luckiest. */
const LUCK = Array.from({ length: 100 }, (_, i) => (i + 0.5) / 100);
/** The sea from there on. */
const SHORE = 100;
const LAND = { isLand: (x: number) => x < SHORE } as unknown as Land;

class War {
  readonly ravages = new Ravages(W, H);
  tick = 0;

  constructor(readonly at = { x: 44, y: 60 }) {
    this.waits(100);
  }
  /** Seconds of the game go by, with a front on the street or not. */
  waits(seconds: number, front = 0): this {
    const scar = { ...this.at, worn: front, passed: 0 };
    for (let n = 0; n < seconds * 10; n++) {
      this.tick++;
      const torn =
        front > 0 ? [{ ...scar, fought: this.tick } as unknown as Scar] : [];
      this.ravages.tick(this.tick, torn);
    }
    return this;
  }
  /** All of the square goes from one country to another. */
  falls(from = 1, to = 2): this {
    const x0 = Math.floor(this.at.x / CELL) * CELL;
    const y0 = Math.floor(this.at.y / CELL) * CELL;
    for (let y = y0; y < y0 + CELL; y++) {
      for (let x = x0; x < x0 + CELL; x++)
        this.ravages.taken(x, y, from, to, LAND);
    }
    return this;
  }
  street(rise = 6, at = this.at): Harm[] {
    return LUCK.map((luck) => this.ravages.of(at.x, at.y, luck, rise));
  }
  count(harm: Harm): number {
    return this.street().filter((h) => h === harm).length;
  }
}

describe("what war does to houses", () => {
  it("is nothing at all in peace", () => {
    const war = new War().waits(300);
    expect(war.count(Harm.None)).toBe(100);
    expect(war.ravages.quiet(0, 0, W, H)).toBe(true);
    expect(war.ravages.calm(44, 60)).toBe(Infinity);
    expect(war.ravages.write()).toBeNull();
  });

  it("chars the houses beside a burning wood, and brings none down", () => {
    const war = new War();
    war.ravages.singed(war.at.x, war.at.y);
    war.ravages.singed(war.at.x, war.at.y);
    expect(war.count(Harm.Hurt)).toBeGreaterThan(0);
    for (let i = 0; i < 60; i++) war.ravages.singed(war.at.x, war.at.y);
    expect(war.count(Harm.Hurt)).toBeGreaterThan(15);
    expect(war.count(Harm.Hurt)).toBeLessThan(40);
    expect(war.count(Harm.Ruin)).toBe(0);
    // What war did there stays done.
    const worse = new War().falls().falls().falls();
    const ruins = worse.count(Harm.Ruin);
    expect(ruins).toBeGreaterThan(0);
    worse.ravages.singed(worse.at.x, worse.at.y);
    expect(worse.count(Harm.Ruin)).toBe(ruins);
    war.waits(PEACE + MENDS);
    expect(war.count(Harm.None)).toBe(100);
  });

  it("adds up, front after front", () => {
    const war = new War();
    const broken: number[] = [];
    const ruins: number[] = [];
    for (let n = 0; n < 4; n++) {
      war.falls(1 + (n % 2), 2 - (n % 2)).waits(20);
      broken.push(100 - war.count(Harm.None));
      ruins.push(war.count(Harm.Ruin));
    }
    // One conquest breaks some roofs and ruins nobody.
    expect(broken[0]).toBeGreaterThan(10);
    expect(broken[0]).toBeLessThan(35);
    expect(ruins[0]).toBe(0);
    expect(broken[1]).toBeGreaterThan(broken[0]);
    expect(broken[2]).toBeGreaterThan(broken[1]);
    expect(ruins[2]).toBeGreaterThan(ruins[1]);
    // It can't get worse: a third is still whole, and most of the rest stands.
    expect(broken[3]).toBe(broken[2]);
    expect(war.count(Harm.None)).toBeGreaterThanOrEqual(33);
    expect(ruins[3]).toBeGreaterThan(15);
    expect(ruins[3]).toBeLessThan(35);
  });

  it("comes from a front that stays, the more so the worse it is", () => {
    const small = new War().waits(60, 0.2);
    const great = new War().waits(60, 1);
    expect(small.count(Harm.None)).toBeGreaterThan(great.count(Harm.None));
    // A small one never does more than that, however long.
    small.waits(900, 0.1);
    expect(small.count(Harm.None)).toBeGreaterThan(70);
    expect(small.count(Harm.Ruin)).toBe(0);
    great.waits(400, 1);
    expect(great.count(Harm.None)).toBeLessThan(40);
    expect(great.count(Harm.Ruin)).toBeGreaterThan(15);
  });

  it("does not come from a front that has gone by", () => {
    const { ravages } = new War();
    const scar = { x: 44, y: 60, worn: 1, fought: 1000, passed: 1005 };
    ravages.tick(1020, [scar as unknown as Scar]);
    ravages.tick(1040, [{ ...scar, passed: 0 } as unknown as Scar]);
    expect(ravages.quiet(0, 0, W, H)).toBe(true);
  });

  it("stays in its own square", () => {
    const war = new War().falls().falls().falls();
    const luck = 0.01;
    const { x, y } = war.at;
    expect(war.ravages.of(x, y, luck)).toBe(Harm.Ruin);
    expect(war.ravages.of(x + CELL, y, luck)).toBe(Harm.None);
    expect(war.ravages.quiet(0, 0, x - CELL, H)).toBe(true);
    expect(war.ravages.quiet(x - CELL, y - CELL, x, y)).toBe(false);
  });

  it("is as bad for half a square by the sea", () => {
    const inland = new War().falls();
    const shore = new War({ x: SHORE - 2, y: 60 });
    const x0 = Math.floor(shore.at.x / CELL) * CELL;
    for (let y = 56; y < 64; y++) {
      for (let x = x0; x < SHORE; x++) shore.ravages.taken(x, y, 1, 2, LAND);
    }
    expect(SHORE - x0).toBe(4);
    expect(shore.count(Harm.Hurt)).toBe(inland.count(Harm.Hurt));
  });

  it("is nothing when land is settled, or before the war can begin", () => {
    const war = new War().falls(0, 1).waits(5);
    expect(war.count(Harm.None)).toBe(100);
    const early = new Ravages(W, H);
    early.tick(100, []);
    for (let x = 0; x < W; x++) early.taken(x, 60, 1, 2, LAND);
    expect(early.quiet(0, 0, W, H)).toBe(true);
  });

  it("is the worst where a bomb falls, and less further out", () => {
    const { ravages } = new War();
    ravages.struck(80, 60, 30);
    const broken = (x: number) =>
      LUCK.filter((l) => ravages.of(x, 60, l) !== Harm.None).length;
    expect(broken(80)).toBeGreaterThan(broken(98));
    expect(broken(98)).toBeGreaterThan(0);
    expect(broken(125)).toBe(0);
    // The land it empties is in ruins.
    const war = new War().falls(1, 0);
    expect(war.count(Harm.Ruin)).toBeGreaterThan(15);
  });

  it("does not leave the map", () => {
    const { ravages } = new War();
    ravages.struck(0, 0, 50);
    ravages.struck(W - 1, H - 1, 50);
    expect(ravages.quiet(-50, -50, W + 50, H + 50)).toBe(false);
    expect(ravages.of(W - 1, H - 1, 0)).not.toBe(Harm.None);
  });

  it("breaks a tower less than a cottage", () => {
    const war = new War().falls().falls().falls();
    const ruins = (rise: number) =>
      war.street(rise).filter((h) => h === Harm.Ruin).length;
    expect(ruins(30)).toBeLessThan(ruins(6));
    expect(ruins(30)).toBeGreaterThan(0);
  });
});

describe("what peace does to houses", () => {
  it("is nothing for a long while", () => {
    const war = new War().falls().falls().falls();
    const before = war.street();
    war.waits(PEACE - 5);
    expect(war.street()).toEqual(before);
  });

  it("mends them one by one, the least hurt first", () => {
    const war = new War().falls().falls().falls().waits(PEACE);
    let last = war.street();
    let whole = 0;
    let works = 0;
    for (let n = 0; n < MENDS / 10; n++) {
      war.waits(10);
      const street = war.street();
      street.forEach((harm, i) => {
        // Nothing gets worse, and nothing mends without its works.
        if (last[i] === Harm.None) expect(harm).toBe(Harm.None);
        if (last[i] === Harm.Ruin) expect(harm).not.toBe(Harm.None);
        if (last[i] === Harm.Ruin) expect(harm).not.toBe(Harm.Hurt);
        if (last[i] === Harm.Site) expect(harm).not.toBe(Harm.Hurt);
      });
      const sites = street.filter((h) => h === Harm.Site).length;
      works = Math.max(works, sites);
      // Never the whole street at once.
      expect(sites).toBeLessThan(15);
      whole = street.filter((h) => h === Harm.None).length;
      const mended = whole - last.filter((h) => h === Harm.None).length;
      expect(mended).toBeLessThan(5);
      last = street;
    }
    expect(works).toBeGreaterThan(3);
    expect(whole).toBe(100);
    expect(war.ravages.quiet(0, 0, W, H)).toBe(true);
    expect(war.ravages.write()).toBeNull();
  });

  it("is over as soon as there is war again", () => {
    const war = new War()
      .falls()
      .falls()
      .falls()
      .waits(PEACE + MENDS / 2);
    const mended = war.count(Harm.None);
    expect(mended).toBeGreaterThan(40);
    war.waits(4, 0.2);
    // What had been put up again stays so, the rest waits for peace.
    expect(war.count(Harm.Site)).toBe(0);
    expect(Math.abs(war.count(Harm.None) - mended)).toBeLessThan(14);
    const waiting = war.street();
    war.waits(PEACE - 10);
    expect(war.street()).toEqual(waiting);
    war.falls(2, 1);
    expect(war.count(Harm.None)).toBeLessThan(mended);
  });

  it("begins with whoever settles on burnt land", () => {
    const war = new War()
      .falls(1, 0)
      .waits(PEACE - 20)
      .falls(0, 2)
      .waits(60);
    expect(war.count(Harm.Site)).toBe(0);
  });

  it("lets nobody back before that, and then not all at once", () => {
    const war = new War().falls(1, 0);
    const back = () => {
      const { x, y } = war.at;
      return LUCK.filter((l) => !war.ravages.unsafe(x, y, l)).length;
    };
    expect(back()).toBe(0);
    war.waits(PEACE - 1);
    expect(back()).toBe(0);
    war.waits(MENDS * 0.3);
    expect(back()).toBeGreaterThan(40);
    expect(back()).toBeLessThan(60);
    war.waits(MENDS * 0.35);
    expect(back()).toBe(100);
  });

  it("puts up new houses on burnt land behind scaffolding", () => {
    const war = new War().falls(1, 0).waits(60);
    war.ravages.builds(44, 60, war.tick / 10);
    expect(war.street().every((h) => h === Harm.Site)).toBe(true);
    war.waits(90);
    expect(war.street().every((h) => h === Harm.None)).toBe(true);
    // The old ones, next door, still wait; as it does when it is gone again.
    const old = war.street(6, { x: 45, y: 60 });
    expect(old.filter((h) => h === Harm.Ruin).length).toBeGreaterThan(15);
    war.ravages.falls(44, 60);
    expect(war.street()).toEqual(old);
  });

  it("only breaks what is new by what came since", () => {
    const war = new War().falls().falls().falls().waits(60);
    war.ravages.builds(44, 60, war.tick / 10);
    const other = new War().waits(60);
    for (const one of [war, other]) one.waits(80).falls().waits(5);
    expect(war.street()).toEqual(other.street());
    // It mends in its turn, and what comes then adds to what was left.
    for (const one of [war, other]) one.waits(PEACE + 100);
    const mended = war.count(Harm.Hurt);
    war.ravages.taken(44, 60, 1, 2, LAND);
    expect(war.count(Harm.Hurt) - mended).toBeLessThan(12);
    expect(war.count(Harm.Ruin)).toBe(0);
    // One that is older than the last war is not new.
    war.ravages.builds(45, 60, 0);
    expect(war.street(6, { x: 45, y: 60 })).toEqual(
      war.street(6, { x: 46, y: 60 }),
    );
  });
});

describe("a save", () => {
  it("takes it all up where it was left", () => {
    const war = new War()
      .falls()
      .falls()
      .falls()
      .waits(PEACE + 100);
    war.ravages.struck(120, 20, 25);
    const kept = war.ravages.write()!;
    const later = new War();
    later.tick = war.tick;
    // A save's bytes start anywhere.
    const moved = new Uint8Array(kept.length + 3);
    moved.set(kept, 3);
    later.ravages.read(moved.subarray(3));
    for (const seconds of [1, 60, 200, 300]) {
      const [a, b] = [war.street(), later.street()];
      // Rounded to a byte: one house of the street may be a moment late.
      expect(a.filter((h, i) => h !== b[i]).length).toBeLessThan(3);
      expect(later.ravages.of(120, 20, 0.1)).toBe(war.ravages.of(120, 20, 0.1));
      war.waits(seconds);
      later.waits(seconds);
    }
  });

  it("knows the houses built since, and what a bomb emptied", () => {
    const war = new War().falls(1, 0).waits(60);
    war.ravages.builds(44, 60, war.tick / 10);
    war.waits(80).falls().waits(5);
    const later = new War();
    later.tick = war.tick;
    later.ravages.read(war.ravages.write()!);
    expect(later.street()).toEqual(war.street());
    for (const luck of [0, 0.5, 1]) {
      expect(later.ravages.bereft(44, 60, luck)).toBe(true);
      expect(later.ravages.bereft(44, 60 + CELL, luck)).toBe(false);
    }
    expect(later.ravages.isNew(44, 60)).toBe(true);
    expect(later.ravages.isNew(45, 60)).toBe(false);
    war.waits(PEACE + MENDS);
    expect(war.ravages.bereft(44, 60, 0.5)).toBe(false);
  });

  it("of another map, or of nothing, changes nothing", () => {
    const kept = new War().falls().ravages.write()!;
    const other = new Ravages(W * 2, H);
    other.read(kept);
    other.read(new Uint8Array(0));
    other.read(Uint8Array.of(9, 9, 9, 9, 9, 9, 9, 9, 9, 9));
    expect(other.quiet(0, 0, W * 2, H)).toBe(true);
    const cut = new Ravages(W, H);
    cut.read(kept.slice(0, kept.length - 3));
    expect(cut.quiet(0, 0, W, H)).toBe(true);
  });

  it("is forgotten when the game begins again", () => {
    const war = new War().falls();
    war.ravages.tick(1, []);
    expect(war.ravages.quiet(0, 0, W, H)).toBe(true);
    // A replay may go back tick after tick, too.
    const back = new War().falls().waits(10);
    for (let n = 0; n < 200; n++) back.ravages.tick(--back.tick, []);
    expect(back.ravages.quiet(0, 0, W, H)).toBe(true);
  });
});
