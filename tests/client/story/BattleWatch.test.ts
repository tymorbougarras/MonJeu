import {
  type Battle,
  BattleWatch,
} from "../../../src/client/story/BattleWatch";

const ME = 1;

function watch(me = 0) {
  const great: Battle[] = [];
  const over: Battle[] = [];
  const armies = new Map([[ME, 100_000]]);
  const w = new BattleWatch(4120, {
    armyOf: (id) => armies.get(id) ?? 1_000_000,
    greatArmy: () => 1_000_000,
    me: () => me,
    onGreat: (b) => great.push(b),
    onOver: (b) => over.push(b),
  });
  let tick = 1;
  return {
    w,
    great,
    over,
    armies,
    get tick() {
      return tick;
    },
    /** So many ticks of fighting between two countries around a place. */
    fight(
      n: number,
      [a, b]: [number, number],
      [x, y]: [number, number],
      lost: number,
      killed: number,
    ) {
      for (let i = 0; i < n; i++, tick++) {
        w.blow(tick, a, b, lost, killed);
        w.took(tick, x + (i % 5), y + (i % 3), b, a);
        w.judge(tick);
      }
    },
    wait(n: number) {
      for (let i = 0; i < n; i++, tick++) w.judge(tick);
    },
  };
}

describe("BattleWatch", () => {
  it("names a long battle that costs both sides dearly, once", () => {
    const f = watch();
    f.fight(200, [2, 3], [1000, 500], 6000, 5000);
    expect(f.great).toHaveLength(1);
    const [b] = f.great;
    expect([b.attacker, b.defender]).toEqual([2, 3]);
    expect(Math.hypot(b.x - 1002, b.y - 501)).toBeLessThan(5);
    f.fight(200, [2, 3], [1000, 500], 6000, 5000);
    expect(f.great).toHaveLength(1);
    f.wait(400);
    expect(f.over).toEqual([b]);
    // The first blow falls before any land has changed hands: no place yet.
    expect(b.lostByAttacker).toBeCloseTo(399 * 6000, -4);
  });

  it("has nothing to say of a walk, or of a slaughter", () => {
    const f = watch();
    f.fight(60, [2, 3], [1000, 500], 40_000, 40_000);
    f.wait(400);
    f.fight(300, [4, 5], [2000, 500], 200, 20_000);
    expect(f.great).toHaveLength(0);
  });

  it("sees two fronts of one war as two battles", () => {
    const f = watch();
    for (let i = 0; i < 50; i++) {
      f.fight(4, [2, 3], [1000, 500], 4000, 4000);
      f.fight(4, [2, 3], [1600, 700], 4000, 4000);
    }
    expect(f.w.underWay()).toHaveLength(2);
    const [p, q] = f.w.underWay();
    const all = p.lostByAttacker + q.lostByAttacker;
    expect(all).toBeCloseTo(399 * 4000, -4);
    expect(p.lostByAttacker / all).toBeGreaterThan(0.3);
    expect(q.lostByAttacker / all).toBeGreaterThan(0.3);
  });

  it("counts for whoever lost them, whichever side strikes", () => {
    const f = watch();
    f.fight(2, [2, 3], [1000, 500], 10, 20);
    f.w.blow(f.tick, 3, 2, 5, 7);
    const [b] = f.w.underWay();
    expect(b.lostByAttacker).toBeCloseTo(10 + 7);
    expect(b.lostByDefender).toBeCloseTo(20 + 5);
  });

  it("finds the player's own battles great sooner", () => {
    const f = watch(ME);
    // 280 000 dead: little for the great powers, all for the player.
    f.fight(200, [ME, 3], [1000, 500], 700, 700);
    f.fight(200, [4, 5], [2000, 500], 700, 700);
    expect(f.great.map((b) => b.attacker)).toEqual([ME]);
  });

  it("does not take the skirmishes of a tiny army for great battles", () => {
    const f = watch(ME);
    f.armies.set(ME, 2000);
    f.fight(200, [ME, 3], [1000, 500], 50, 50);
    expect(f.great).toHaveLength(0);
  });

  it("grows rarer as great battles follow each other", () => {
    const f = watch();
    f.fight(200, [2, 3], [1000, 500], 5000, 5000);
    // As large, but too soon after the last one.
    f.fight(200, [4, 5], [2000, 500], 5000, 5000);
    expect(f.great).toHaveLength(1);
    f.wait(6000);
    f.fight(200, [6, 7], [3000, 500], 5000, 5000);
    expect(f.great).toHaveLength(2);
  });

  it("makes a battle at sea of the ships both sides lose", () => {
    const f = watch();
    for (let i = 0; i < 7; i++) {
      const [of, by] = i % 3 === 0 ? [2, 3] : [3, 2];
      f.w.sank(f.tick, 500 + i * 10, 800, of, by);
      f.wait(40);
    }
    expect(f.great).toHaveLength(1);
    const [b] = f.great;
    expect(b.sea).toBe(true);
    expect(b.shipsOfAttacker + b.shipsOfDefender).toBeGreaterThanOrEqual(6);
  });

  it("does not name a hunt where only one side loses ships", () => {
    const f = watch();
    for (let i = 0; i < 12; i++) {
      f.w.sank(f.tick, 500, 800, 2, 3);
      f.wait(20);
    }
    expect(f.great).toHaveLength(0);
  });

  it("is one place across the edge of the map", () => {
    const f = watch();
    f.fight(10, [2, 3], [4110, 500], 100, 100);
    f.fight(10, [2, 3], [5, 500], 100, 100);
    expect(f.w.underWay()).toHaveLength(1);
  });

  it("ends the battles of a country that falls", () => {
    const f = watch();
    f.fight(20, [2, 3], [1000, 500], 100, 100);
    f.fight(20, [2, 4], [2000, 500], 100, 100);
    f.w.fell(3);
    expect(f.over.map((b) => b.defender)).toEqual([3]);
    expect(f.w.underWay().map((b) => b.defender)).toEqual([4]);
  });

  it("goes on from a save: a name is not given twice", () => {
    const f = watch();
    f.fight(200, [2, 3], [1000, 500], 5000, 5000);
    const g = watch();
    g.w.resume(f.w.underWay(), [f.great[0].great]);
    expect(g.w.underWay()).toEqual(f.w.underWay());
    for (let t = f.tick; t < f.tick + 200; t++) {
      g.w.blow(t, 2, 3, 5000, 5000);
      g.w.took(t, 1000, 500, 3, 2);
      g.w.judge(t);
    }
    expect(g.great).toHaveLength(0);
  });
});
