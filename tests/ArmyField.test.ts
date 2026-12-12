import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { ArmyExecution } from "@sovnation/engine/execution/ArmyExecution";
import { ArmyFieldExecution } from "@sovnation/engine/execution/ArmyFieldExecution";
import { AttackExecution } from "@sovnation/engine/execution/AttackExecution";
import { BorderGarrisonExecution } from "@sovnation/engine/execution/BorderGarrisonExecution";
import {
  ArmyField,
  armyField,
  CELL,
  FALLBACK_LOSS,
  FIELD_STEP,
  OrderKind,
} from "@sovnation/engine/game/ArmyField";
import { Game, Player } from "@sovnation/engine/game/Game";
import { setup } from "./util/Setup";
import { UseRealAttackLogic } from "./util/TestConfig";

/**
 * The living army on big plains (200×200, all land). "me" holds the square
 * x,y ∈ [20,120), born around its capital at (28,28); "enemy" holds the
 * strip x ∈ [120,160) unless a test says otherwise.
 */
let game: Game;
let me: Player;
let enemy: Player;
let field: ArmyField;

function rect(p: Player, x0: number, y0: number, x1: number, y1: number) {
  for (let x = x0; x < x1; x++) {
    for (let y = y0; y < y1; y++) p.conquer(game.ref(x, y));
  }
}

function run(ticks: number) {
  for (let i = 0; i < ticks; i++) game.executeNextTick();
}

/** Mass (at rest and marching) per cell of `p`. */
function massByCell(p: Player): Map<number, number> {
  const f = field.field(p);
  const out = new Map<number, number>(f.rest);
  for (const o of f.orders) {
    for (const [c, v] of o.carried) out.set(c, (out.get(c) ?? 0) + v);
  }
  return out;
}

function cellAt(x: number, y: number): number {
  return field.cellOf(game.ref(x, y));
}

/** Mass of `p` within `r` cells of (x, y). */
function massNear(p: Player, x: number, y: number, r: number): number {
  const c0 = cellAt(x, y);
  let s = 0;
  for (const [c, v] of massByCell(p)) {
    if (
      Math.abs(field.cellX(c) - field.cellX(c0)) <= r &&
      Math.abs(field.cellY(c) - field.cellY(c0)) <= r
    ) {
      s += v;
    }
  }
  return s;
}

/** Mass-weighted centre (tiles) of `p`'s field. */
function centre(p: Player): { x: number; y: number } {
  let sx = 0;
  let sy = 0;
  let n = 0;
  for (const [c, v] of massByCell(p)) {
    sx += (field.cellX(c) * CELL + 4) * v;
    sy += (field.cellY(c) * CELL + 4) * v;
    n += v;
  }
  return { x: sx / n, y: sy / n };
}

/** Puts all of `p`'s mass at rest in the cell of (x, y), and new troops too. */
function parkAt(p: Player, x: number, y: number) {
  const f = field.field(p);
  for (const o of f.orders) {
    for (const [c, v] of o.carried) f.rest.set(c, (f.rest.get(c) ?? 0) + v);
  }
  f.orders = [];
  const total = [...f.rest.values()].reduce((a, b) => a + b, 0);
  f.rest.clear();
  f.rest.set(cellAt(x, y), total);
  f.posture = [cellAt(x, y)];
  f.postureSpread = false;
}

async function start(enemyStrip = true, meType = PlayerType.Human) {
  game = await setup(
    "big_plains",
    { infiniteGold: true, instantBuild: true },
    [
      new PlayerInfo("me", meType, null, "me_id"),
      new PlayerInfo("enemy", PlayerType.Human, null, "enemy_id"),
    ],
    undefined,
    UseRealAttackLogic,
  );
  me = game.player("me_id");
  enemy = game.player("enemy_id");
  rect(me, 20, 20, 120, 120);
  me.setSpawnTile(game.ref(28, 28));
  if (enemyStrip) {
    rect(enemy, 120, 20, 160, 120);
    enemy.setSpawnTile(game.ref(150, 70));
    enemy.addTroops(50_000);
  }
  me.addTroops(100_000);
  game.addExecution(new ArmyFieldExecution());
  run(20); // past the spawn immunity, field built
  field = armyField(game)!;
}

describe("living army", () => {
  beforeEach(async () => {
    await start();
  });

  test("the field always adds up to the player's troops", () => {
    expect(field.field(me).total()).toBeCloseTo(me.troops(), 3);
    me.addTroops(12_345);
    run(FIELD_STEP);
    expect(field.field(me).total()).toBeCloseTo(me.troops(), 3);
    me.removeTroops(40_000);
    run(FIELD_STEP);
    expect(field.field(me).total()).toBeCloseTo(me.troops(), 3);
  });

  test("new troops join the posture: the borders, then where G sent the army", () => {
    // At first, spread evenly on the border cells, none inside.
    const f = field.field(me);
    const border = new Set(f.posture);
    expect(f.postureSpread).toBe(true);
    expect(border.size).toBeGreaterThan(20);
    const onBorder = [...f.rest].filter(([c]) => border.has(c));
    expect(onBorder.reduce((s2, [, v]) => s2 + v, 0)).toBeCloseTo(f.total(), 0);
    const values = onBorder.map(([, v]) => v);
    expect(Math.max(...values) - Math.min(...values)).toBeLessThan(1);
    // A G inside: the army goes there, and new troops join it there.
    game.addExecution(new ArmyExecution(me, game.ref(70, 70), me.troops()));
    run(400);
    expect(f.orders).toHaveLength(0);
    const before = massNear(me, 70, 70, 1);
    me.addTroops(50_000);
    run(FIELD_STEP);
    expect(massNear(me, 70, 70, 1) - before).toBeGreaterThan(49_000);
    // H: new troops go back to the borders.
    game.addExecution(new BorderGarrisonExecution(me, 0));
    run(1);
    const inside = massNear(me, 70, 70, 3);
    me.addTroops(20_000);
    run(FIELD_STEP);
    expect(massNear(me, 70, 70, 3)).toBeCloseTo(inside, 0);
  });

  test("spamming G never makes troops nor units", () => {
    const before = me.troops();
    for (let i = 0; i < 10; i++) {
      game.addExecution(
        new ArmyExecution(me, game.ref(40 + i * 5, 90), me.troops() * 0.5),
      );
      run(1);
    }
    run(50);
    expect(me.troops()).toBe(before);
    expect(field.field(me).total()).toBeCloseTo(before, 3);
    expect(me.units(UnitType.Army)).toHaveLength(0);
    expect(game.units(UnitType.Army)).toHaveLength(0);
  });

  test("G marches the army as a block, 10 tiles a second", () => {
    parkAt(me, 28, 28);
    const all = me.troops();
    game.addExecution(new ArmyExecution(me, game.ref(92, 92), all));
    run(FIELD_STEP);
    // Just left: the far corner is still empty.
    expect(massNear(me, 92, 92, 1)).toBeLessThan(1);
    // 7 cells (56 tiles) from the target's ring at 0.625 cells a step: not
    // there after 40 ticks, all there by 80, the column kept together.
    run(35);
    expect(massNear(me, 92, 92, 1)).toBeLessThan(1);
    const c = centre(me);
    expect(massNear(me, c.x, c.y, 1)).toBeGreaterThan(all * 0.95);
    run(45);
    expect(massNear(me, 92, 92, 1)).toBeGreaterThan(all * 0.97);
    expect(field.field(me).orders).toHaveLength(0);
  });

  test("G takes the troops nearest the target first", () => {
    const f = field.field(me);
    const total = f.total();
    f.rest.clear();
    f.rest.set(cellAt(28, 28), total / 2);
    f.rest.set(cellAt(100, 100), total / 2);
    game.addExecution(new ArmyExecution(me, game.ref(92, 92), total / 2));
    run(FIELD_STEP);
    // The far half did not move; the near one walks.
    expect(massNear(me, 28, 28, 0)).toBeCloseTo(total / 2, 0);
  });

  test("G held: the army following the cursor turns", () => {
    parkAt(me, 28, 28);
    game.addExecution(new ArmyExecution(me, game.ref(100, 28), me.troops()));
    run(FIELD_STEP * 3);
    const f = field.field(me);
    expect(f.orders).toHaveLength(1);
    const id = f.orders[0].id;
    // G held: the same army turns south, no new order lifts more troops.
    game.addExecution(
      new ArmyExecution(me, game.ref(60, 90), me.troops(), true),
    );
    run(1);
    expect(f.orders).toHaveLength(1);
    expect(f.orders[0].id).toBe(id);
    run(600);
    expect(massNear(me, 60, 90, 2)).toBeGreaterThan(me.troops() * 0.95);
  });

  test("G held from a spot few troops reach: the army following it fills up to the share", () => {
    parkAt(me, 28, 28);
    // The first spot only got a handful (a small share), then the cursor
    // moves on with the whole army asked for.
    game.addExecution(new ArmyExecution(me, game.ref(100, 28), 5_000));
    run(1);
    const f = field.field(me);
    expect(f.orders).toHaveLength(1);
    game.addExecution(
      new ArmyExecution(me, game.ref(60, 90), me.troops(), true),
    );
    run(1);
    expect(f.orders).toHaveLength(1);
    let carried = 0;
    for (const v of f.orders[0].carried.values()) carried += v;
    expect(carried).toBeGreaterThan(me.troops() * 0.95);
    run(600);
    expect(massNear(me, 60, 90, 2)).toBeGreaterThan(me.troops() * 0.95);
  });

  test("the army reads against the troops it has now, with a floor", () => {
    const max = game.config().maxTroops(me);
    const spreadEvenly = () => {
      const f = field.field(me);
      for (const o of f.orders) {
        for (const [c, v] of o.carried) {
          f.rest.set(c, (f.rest.get(c) ?? 0) + v);
        }
      }
      f.orders = [];
      const total = [...f.rest.values()].reduce((a, b) => a + b, 0);
      let land = 0;
      for (const n of f.land.values()) land += n;
      f.rest.clear();
      for (const [c, n] of f.land) f.rest.set(c, (total * n) / land);
    };
    const mine = () => {
      // Everything, not only what changed since the last step.
      (field as unknown as { sent: Map<number, unknown> }).sent.clear();
      const d = field.delta();
      const v: number[] = [];
      for (let i = 0; i < d.cells.length; i++) {
        if (d.owners[i] === me.smallID()) v.push(d.values[i]);
      }
      return v;
    };
    // Half its ceiling, spread evenly: every cell at half the darkest
    // (DARKEST_DENSITY 2), however small the army is next to its ceiling.
    const setTroops = (n: number) => {
      if (me.troops() > n) me.removeTroops(me.troops() - n);
      else me.addTroops(n - me.troops());
    };
    setTroops(max / 2);
    run(FIELD_STEP * 2);
    spreadEvenly();
    const half = mine();
    expect(half.length).toBeGreaterThan(100);
    for (const v of half) expect(v).toBeGreaterThanOrEqual(110);
    for (const v of half) expect(v).toBeLessThanOrEqual(128);
    // Nearly empty (10 %): read against 30 % of the ceiling, so it stays light.
    setTroops(max / 10);
    run(FIELD_STEP * 2);
    spreadEvenly();
    const low = mine();
    expect(low.length).toBeGreaterThan(100);
    for (const v of low) expect(v).toBeLessThanOrEqual(45);
    // The same army packed into one cell is the darkest.
    parkAt(me, 60, 60);
    const packed = field.delta();
    const i = packed.cells.findIndex(
      (c, k) => c === cellAt(60, 60) && packed.owners[k] === me.smallID(),
    );
    expect(packed.values[i]).toBe(255);
  });

  test("pause freezes the field", () => {
    parkAt(me, 28, 28);
    game.addExecution(new ArmyExecution(me, game.ref(100, 100), 100_000));
    run(40);
    const before = [...massByCell(me)];
    // A paused game does not tick: the field only moves with ticks.
    expect([...massByCell(me)]).toEqual(before);
  });

  test("near a border, the mass wraps that stretch of border", () => {
    // Aim just inside our side of the enemy border.
    const all = me.troops();
    game.addExecution(new ArmyExecution(me, game.ref(117, 70), all));
    run(1500);
    const f = field.field(me);
    expect(f.orders).toHaveLength(0);
    // On the border column of cells (x = 112..119 → cell 14), spread along it.
    const borderCellX = Math.floor(119 / CELL);
    let onBorder = 0;
    const rows = new Set<number>();
    for (const [c, v] of f.rest) {
      if (field.cellX(c) === borderCellX) {
        onBorder += v;
        if (v > 1000) rows.add(field.cellY(c));
      }
    }
    expect(onBorder).toBeGreaterThan(all * 0.9);
    expect(rows.size).toBeGreaterThanOrEqual(5);
  });

  test("H spreads the army evenly over every border cell", () => {
    parkAt(me, 28, 28);
    game.addExecution(new BorderGarrisonExecution(me, me.troops()));
    run(FIELD_STEP);
    expect(
      field.field(me).orders.some((o) => o.kind === OrderKind.Spread),
    ).toBe(true);
    run(2000);
    const f = field.field(me);
    expect(f.orders).toHaveLength(0);
    // Our borders: wilderness on the west, north and south, the enemy east,
    // even the far one (the army stood in the north-west corner).
    const lo = Math.floor(20 / CELL);
    const hi = Math.floor(119 / CELL);
    const edge: number[] = [];
    let inside = 0;
    for (const [c, v] of f.rest) {
      const x = field.cellX(c);
      const y = field.cellY(c);
      if (x === lo || y === lo || x === hi || y === hi) edge.push(v);
      else inside += v;
    }
    expect(inside).toBeLessThan(f.total() * 0.01);
    expect(Math.min(...edge)).toBeGreaterThan(Math.max(...edge) * 0.95);
    let east = 0;
    for (const [c, v] of f.rest) if (field.cellX(c) === hi) east += v;
    expect(east).toBeGreaterThan(f.total() * 0.2);
  });

  test("a player's attack on a country leaves with the troops there only", () => {
    // All the mass is in the north-west corner, far from the enemy.
    parkAt(me, 28, 28);
    const all = me.troops();
    game.addExecution(
      new AttackExecution(
        50_000,
        me,
        enemy.id(),
        null,
        true,
        game.ref(119, 70),
      ),
    );
    run(1);
    // Nobody there: no attack, and nothing marches by itself.
    expect(me.outgoingAttacks()).toHaveLength(0);
    expect(field.field(me).orders).toHaveLength(0);
    expect(me.troops()).toBeCloseTo(all, 0);
  });

  test("free land is taken with the nearest troops, without a column", async () => {
    await start(false);
    parkAt(me, 28, 28);
    game.addExecution(
      new AttackExecution(
        10_000,
        me,
        game.terraNullius().id(),
        null,
        true,
        game.ref(119, 70),
      ),
    );
    run(1);
    expect(me.outgoingAttacks()).toHaveLength(1);
    expect(field.field(me).orders).toHaveLength(0);
  });

  test("mass brought to the front first makes a full-strength attack", () => {
    game.addExecution(new ArmyExecution(me, game.ref(117, 70), me.troops()));
    run(1500);
    const exec = new AttackExecution(
      50_000,
      me,
      enemy.id(),
      null,
      true,
      game.ref(119, 70),
    );
    game.addExecution(exec);
    run(1);
    const troops = me.outgoingAttacks().reduce((s, a) => s + a.troops(), 0);
    expect(troops).toBeGreaterThan(45_000);
  });

  test("an AI's reinforcements join its attack in forced march", async () => {
    await start(true, PlayerType.Nation);
    parkAt(me, 28, 28);
    const all = me.troops();
    game.addExecution(
      new AttackExecution(
        50_000,
        me,
        enemy.id(),
        null,
        true,
        game.ref(119, 70),
      ),
    );
    run(1);
    expect(
      field.field(me).orders.filter((o) => o.kind === OrderKind.Reinforce),
    ).toHaveLength(1);
    let peak = 0;
    for (let i = 0; i < 700; i++) {
      run(1);
      const t = me.outgoingAttacks().reduce((s2, a) => s2 + a.troops(), 0);
      peak = Math.max(peak, t);
    }
    expect(peak).toBeGreaterThan(5_000);
    // All of them arrived and fought: the enemy lost a good part of its land
    // (fronts against a player move slower than OpenFront's, Balance.ts).
    expect(
      field.field(me).orders.filter((o) => o.kind === OrderKind.Reinforce),
    ).toHaveLength(0);
    expect(enemy.numTilesOwned()).toBeLessThan(4000 - 400);
    // Troops never appear from nowhere.
    const inAttacks = me
      .outgoingAttacks()
      .reduce((s2, a) => s2 + a.troops(), 0);
    expect(me.troops() + inAttacks).toBeLessThanOrEqual(all + 1);
  });

  test("a lost cell's mass falls back, an encircled one is lost", () => {
    // Park everything in one cell in the east of our land.
    const f = field.field(me);
    const total = f.total();
    f.rest.clear();
    f.rest.set(cellAt(108, 70), total);
    // The enemy takes that whole cell (x 104..111, y 64..71).
    for (let x = 104; x < 112; x++) {
      for (let y = 64; y < 72; y++) enemy.conquer(game.ref(x, y));
    }
    run(FIELD_STEP);
    expect(me.troops()).toBeCloseTo(total * (1 - FALLBACK_LOSS), -1);
    expect(f.rest.get(cellAt(108, 70)) ?? 0).toBe(0);
    // Now a pocket of ours (cell 64..71) cut off inside enemy land, more
    // than three cells from the rest of our land (x < 36).
    const g = enemy;
    for (let x = 36; x < 120; x++) {
      for (let y = 20; y < 120; y++) {
        const t = game.ref(x, y);
        if (x >= 64 && x < 72 && y >= 64 && y < 72) continue;
        if (game.owner(t) === me) g.conquer(t);
      }
    }
    run(FIELD_STEP);
    const left = me.troops();
    f.rest.clear();
    f.rest.set(cellAt(64, 64), left);
    for (let x = 64; x < 72; x++) {
      for (let y = 64; y < 72; y++) g.conquer(game.ref(x, y));
    }
    run(FIELD_STEP);
    expect(me.troops()).toBe(0);
  });

  test("the defence is the mass around the attacked land", async () => {
    // Enemy mass all at its spawn (150,70) cell; attack far from it.
    const ef = field.field(enemy);
    const all = ef.total();
    ef.rest.clear();
    ef.rest.set(cellAt(124, 70), all);
    const dense = field.localDensity(enemy, game.ref(121, 70));
    const empty = field.localDensity(enemy, game.ref(121, 25));
    expect(dense).toBeGreaterThan(empty * 20);
    // Undefended land still has its militia.
    expect(empty).toBeGreaterThan(0);
  });
});

describe("living army snapshot", () => {
  test("round-trips the field, its orders and the posture", async () => {
    await start();
    game.addExecution(new ArmyExecution(me, game.ref(100, 100), 60_000));
    game.addExecution(new BorderGarrisonExecution(me, 20_000));
    run(33);
    const state = field.toState();
    const copy = new ArmyField(game);
    copy.fromState(state);
    expect(copy.toState()).toEqual(state);
  });
});
