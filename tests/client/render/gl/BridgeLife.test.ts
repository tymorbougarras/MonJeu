import {
  BARRIER,
  BARRIERS_FALL,
  BARRIERS_RISE,
  DRAWN_BACK,
  PLANKS,
  PLANKS_DOWN,
  SAGS,
  SINKS,
  SNAPS,
  UNPLANK_EVERY,
  WRECK,
} from "src/client/render/gl/effects/bridgeTimes";
import {
  type BridgeFacts,
  BridgeLife,
  type BridgeSense,
} from "src/client/render/gl/places/BridgeLife";
import {
  bridgePicture,
  wholeBridge,
} from "src/client/render/gl/places/BridgeModel";
import { beforeEach, describe, expect, it } from "vitest";

const ME = 1;
const FOE = 2;
const OPEN = { near: ME, far: FOE, building: null, shut: null };

/** A bridge of twelve tiles and the game around it, a tick at a time. */
class Story {
  readonly life = new BridgeLife(12, 0);
  tick = 0;
  facts: Omit<BridgeFacts, "tick"> = { ...OPEN };
  attacks: Partial<Record<string, number>> = {};
  retreats = "";
  peace = false;
  army: [number, number] = [120, 120];
  home = 1000;

  get now(): number {
    return this.tick / 10;
  }

  private readonly sense: BridgeSense = {
    attack: (a, b) => this.attacks[`${a}>${b}`] ?? 0,
    retreats: (a, b) => this.retreats === `${a}>${b}`,
    home: () => this.home,
    barred: () => this.peace,
    army: () => this.army,
  };

  /** Goes on for `seconds`, five pictures a tick. */
  go(seconds: number): this {
    for (let i = Math.round(seconds * 10); i > 0; i--) {
      this.tick++;
      const { tick } = this;
      this.life.tell({ tick, ...this.facts }, this.now, this.sense);
      for (let j = 0; j < 5; j++) {
        const t = this.now + j / 50;
        this.life.advance(t, t);
      }
    }
    return this;
  }

  /** How far each side is over the bridge, 0..1 from its own bank. */
  get mine(): number {
    return this.life.out.head / this.way;
  }
  get theirs(): number {
    return this.life.back.head / this.way;
  }
  private get way(): number {
    return this.life.room.long + 20;
  }
}

let s: Story;
beforeEach(() => {
  s = new Story().go(1);
});

describe("who is on it", () => {
  it("is nobody while nobody attacks", () => {
    expect(s.mine).toBe(0);
    expect(s.theirs).toBe(0);
    expect(s.life.front()).toBeNull();
  });

  it("is whoever attacks, as soon as the order is given", () => {
    s.attacks["1>2"] = 500;
    s.go(0.4);
    expect(s.mine).toBeGreaterThan(0.15);
    s.go(3);
    expect(s.mine).toBeGreaterThan(0.5);
    expect(s.life.out.who).toBe(ME);
  });

  it("is also those who hold the other bank: they fight half way", () => {
    s.attacks["1>2"] = 500;
    s.go(1.2);
    expect(s.theirs).toBeGreaterThan(0.2);
    expect(s.life.line).not.toBeNull();
    expect(s.mine + s.theirs).toBeCloseTo(1, 1);
  });

  it("gives way to the stronger", () => {
    s.attacks["1>2"] = 2000;
    s.go(6);
    const strong = s.life.front()!;
    const weak = new Story().go(1);
    weak.attacks["1>2"] = 40;
    weak.go(6);
    expect(weak.life.front()!).toBeLessThan(strong - 20);
    expect(weak.theirs).toBeGreaterThan(weak.mine);
  });

  it("is the victor alone once the bank has fallen", () => {
    s.attacks["1>2"] = 500;
    s.go(0.6);
    s.life.landTaken(s.tick, FOE, ME);
    s.facts.far = ME;
    s.go(1);
    expect(s.theirs).toBeGreaterThan(0);
    s.go(3);
    expect(s.theirs).toBe(0);
    expect(s.mine).toBe(1);
  });

  it("runs back when called home", () => {
    s.attacks["1>2"] = 500;
    s.go(1.5);
    const far = s.mine;
    s.attacks = {};
    s.retreats = "1>2";
    s.go(0.4);
    expect(s.mine).toBeLessThan(far);
    s.go(2);
    expect(s.mine).toBe(0);
  });

  it("is the enemy when they come over", () => {
    s.attacks["2>1"] = 900;
    s.army = [0, 200];
    s.go(0.6);
    s.life.landTaken(s.tick, ME, FOE);
    s.facts.near = FOE;
    s.go(4);
    expect(s.life.back.who).toBe(FOE);
    expect(s.theirs).toBe(1);
    expect(s.mine).toBe(0);
  });

  it("is nobody when the war is somewhere else", () => {
    s.life.landTaken(s.tick, ME, FOE, false);
    s.attacks["1>2"] = 500;
    s.go(2);
    expect(s.mine).toBe(0);
  });

  it("is my own army on its way, that never fights itself", () => {
    s.facts.far = ME;
    s.army = [200, 40];
    s.go(0.5);
    for (let i = 0; i < 12; i++) {
      s.army = [s.army[0] - 12, s.army[1] + 12];
      s.go(0.1);
    }
    expect(s.mine).toBeGreaterThan(0.2);
    for (let i = 0; i < 12; i++) {
      s.army = [s.army[0] + 12, s.army[1] - 12];
      s.go(0.1);
    }
    expect(s.theirs).toBeGreaterThan(0);
    expect(s.life.line).toBeNull();
    expect(s.life.front()).toBeNull();
  });

  it("has fewer of them in a war of others", () => {
    s.life.quiet = true;
    s.attacks["1>2"] = 500;
    s.go(1);
    const loud = new Story().go(1);
    loud.attacks["1>2"] = 500;
    loud.go(1);
    expect(s.life.out.crowd).toBeLessThan(loud.life.out.crowd);
  });
});

describe("its state", () => {
  const facts = (over: Partial<BridgeFacts>) => ({ ...OPEN, ...over });

  it("grows from its own bank, then gets its planks one by one", () => {
    s = new Story();
    s.facts = facts({ building: { start: 0, end: 100 } });
    s.go(1);
    expect(s.life.standsNow.steel).toBe(0);
    s.go(3);
    const { piers, steel } = s.life.standsNow;
    expect(piers).toBeGreaterThanOrEqual(1);
    s.go(4);
    expect(s.life.standsNow.steel).toBeGreaterThan(steel);
    expect(s.life.standsNow.planks).toBe(0);
    s.go(2);
    s.facts = facts({});
    s.go(PLANKS_DOWN / 2);
    const { planks } = s.life.standsNow;
    expect(planks).toBeGreaterThan(1);
    expect(planks).toBeLessThan(PLANKS);
    s.go(PLANKS_DOWN);
    expect(s.life.standsNow).toEqual(wholeBridge(12, 0));
  });

  it("shuts: lamps out, barriers down, nobody on it; and opens again", () => {
    s.attacks["1>2"] = 500;
    s.go(2);
    const open = s.life.picture()!.slice();
    s.facts = facts({
      shut: { start: s.tick, end: s.tick + 50, struck: false },
    });
    s.go(BARRIERS_FALL[1] + BARRIER + 3);
    expect(s.life.closed).toBe(true);
    expect(s.life.lit).toBe(false);
    expect(s.mine).toBe(0);
    expect(s.life.picture()).not.toEqual(open);
    // Nothing moves any more: it isn't drawn again.
    s.go(1);
    expect(s.life.picture()).toBeNull();
    s.facts = facts({});
    s.attacks = {};
    s.go(BARRIERS_RISE + 0.2);
    expect(s.life.lit).toBe(true);
    expect(s.life.closed).toBe(false);
  });

  it("is barred by peace", () => {
    s.peace = true;
    s.attacks["1>2"] = 500;
    s.go(1);
    expect(s.life.closed).toBe(true);
    expect(s.mine).toBe(0);
  });

  it("has holes where it was struck, mended one after the other", () => {
    const start = s.tick;
    s.facts = facts({ shut: { start, end: start + 90, struck: true } });
    const holes = [1, 4, 7].map((at) => {
      s.go(start / 10 + at - s.now);
      return s.life.standsNow.holes;
    });
    expect(holes).toEqual([3, 2, 1]);
  });

  it("breaks: snaps, sags, sinks, then the wreck goes", () => {
    const at = s.now;
    s.life.finish("broken", at);
    const broken = (t: number) => {
      s.life.advance(at + t, at + t);
      return s.life.standsNow.broken;
    };
    expect(broken(SNAPS / 2)).toBe(0);
    expect(broken((SNAPS + SAGS) / 2)).toBe(1);
    expect(broken((SAGS + SINKS) / 2)).toBe(2);
    expect(broken(SINKS + 0.1)).toBe(3);
    expect(s.life.shows(at + WRECK / 2)).toBe(1);
    expect(s.life.shows(at + WRECK - 0.3)).toBeLessThan(0.5);
    expect(s.life.over(at + WRECK - 0.1)).toBe(false);
    expect(s.life.over(at + WRECK + 0.1)).toBe(true);
  });

  it("is pulled down: planks first, then the steel is drawn back", () => {
    const at = s.now;
    s.life.finish("pulled", at);
    const look = (t: number) => {
      s.life.advance(at + t, at + t);
      return s.life.standsNow;
    };
    expect(look(UNPLANK_EVERY * 3).planks).toBeLessThan(PLANKS - 2);
    expect(look(PLANKS * UNPLANK_EVERY + 0.1).planks).toBe(0);
    const half = look(PLANKS * UNPLANK_EVERY + DRAWN_BACK / 2);
    expect(half.steel).toBeLessThan(s.life.room.long);
    expect(half.across).toBe(false);
    const done = PLANKS * UNPLANK_EVERY + DRAWN_BACK;
    expect(s.life.over(at + done + 0.1)).toBe(true);
  });
});

describe("its picture", () => {
  it("waits for its turn when many change at once", () => {
    expect(s.life.picture({ left: 0 })).not.toBeNull();
    s.life.finish("broken", s.now);
    s.life.advance(s.now + 1, s.now + 1);
    const budget = { left: 0 };
    expect(s.life.picture(budget)).toBeNull();
    budget.left = 1;
    expect(s.life.picture(budget)).not.toBeNull();
    expect(budget.left).toBe(0);
  });

  const WAYS = [...Array(16).keys()].map((i) => {
    const a = (i * Math.PI) / 8;
    return [Math.round(12 * Math.cos(a)), Math.round(12 * Math.sin(a))];
  });

  it("is whole and inside its frame whichever way it goes", () => {
    for (const [dx, dy] of [...WAYS, [1, 1], [2, 0], [0, 3]]) {
      const { mat, w, h } = bridgePicture(wholeBridge(dx, dy));
      let filled = 0;
      for (let i = 0; i < mat.length; i++) {
        if (mat[i] === 0) continue;
        filled++;
        const [x, y] = [i % w, Math.floor(i / w)];
        const edge = x === 0 || y === 0 || x === w - 1 || y === h - 1;
        expect(edge, `${dx},${dy} at ${x},${y}`).toBe(false);
      }
      expect(filled).toBeGreaterThan(300);
    }
  });

  it("is the same each time, and another for each state", () => {
    const whole = wholeBridge(9, 5);
    const looks = [
      whole,
      { ...whole, planks: 3 },
      { ...whole, holes: 2 },
      { ...whole, broken: 1 },
      { ...whole, broken: 3 },
      { ...whole, planks: 0, steel: 24, across: false, piers: 1 },
    ];
    const seen = looks.map((l) => bridgePicture(l).mat.join());
    expect(looks.map((l) => bridgePicture(l).mat.join())).toEqual(seen);
    expect(new Set(seen).size).toBe(looks.length);
  });
});
