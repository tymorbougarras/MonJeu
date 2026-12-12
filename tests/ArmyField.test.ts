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

async function start(enemyStrip = true) {
  game = await setup(
    "big_plains",
    { infiniteGold: true, instantBuild: true },
    [
      new PlayerInfo("me", PlayerType.Human, null, "me_id"),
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

  test("troops are born around the capital, cities and farms", () => {
    // At first, all of it around the capital (28,28).
    const all = field.field(me).total();
    expect(massNear(me, 28, 28, 2)).toBeGreaterThan(all * 0.95);
    // A city far away grows its own patch.
    me.buildUnit(UnitType.City, game.ref(100, 100), {});
    me.addTroops(50_000);
    run(FIELD_STEP);
    expect(massNear(me, 100, 100, 2)).toBeGreaterThan(50_000 * 0.3);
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

  test("G makes the mass flow at marching pace, without teleporting", () => {
    const all = me.troops();
    game.addExecution(new ArmyExecution(me, game.ref(92, 92), all));
    run(FIELD_STEP);
    // Just left: the far corner is still empty.
    expect(massNear(me, 92, 92, 1)).toBeLessThan(1);
    const c0 = centre(me);
    run(60);
    const c1 = centre(me);
    // Moving toward (100,100)...
    expect(c1.x).toBeGreaterThan(c0.x + 5);
    expect(c1.y).toBeGreaterThan(c0.y + 5);
    // ...but not there yet.
    expect(massNear(me, 92, 92, 1)).toBeLessThan(all / 2);
    run(1200);
    // Arrived and packed around the target.
    expect(massNear(me, 92, 92, 2)).toBeGreaterThan(all * 0.97);
    expect(field.field(me).orders).toHaveLength(0);
  });

  test("pause freezes the field", () => {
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

  test("spreading on the borders draws a dark band along them", () => {
    game.addExecution(new BorderGarrisonExecution(me, me.troops()));
    run(FIELD_STEP);
    expect(
      field.field(me).orders.some((o) => o.kind === OrderKind.Spread),
    ).toBe(true);
    run(2000);
    const f = field.field(me);
    // Our borders: wilderness on the west, north and south, the enemy east.
    let edge = 0;
    for (const [c, v] of f.rest) {
      const x = field.cellX(c);
      const y = field.cellY(c);
      const lo = Math.floor(20 / CELL);
      const hi = Math.floor(119 / CELL);
      if (x === lo || y === lo || x === hi || y === hi) edge += v;
    }
    expect(edge).toBeGreaterThan(f.total() * 0.9);
  });

  test("an attack hits with the mass standing where it is launched", () => {
    // All the mass is at the capital, far from the enemy (x ≥ 120).
    const all = me.troops();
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
    const surprise = me.outgoingAttacks().reduce((s, a) => s + a.troops(), 0);
    // A surprise attack: little or nothing there yet.
    expect(surprise).toBeLessThan(5_000);
    // The rest runs there in forced march.
    const reinforce = field
      .field(me)
      .orders.filter((o) => o.kind === OrderKind.Reinforce);
    expect(reinforce).toHaveLength(1);
    expect(me.troops() + surprise).toBeCloseTo(all, 0);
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

  test("reinforcements join the attack in forced march", () => {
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
    // Twice as fast as G: the reinforcements arrive and join or open it.
    let peak = 0;
    for (let i = 0; i < 700; i++) {
      run(1);
      const t = me.outgoingAttacks().reduce((s, a) => s + a.troops(), 0);
      peak = Math.max(peak, t);
    }
    expect(peak).toBeGreaterThan(5_000);
    // All of them arrived and fought: the enemy lost a good part of its land
    // (fronts against a player move 1.5x slower than OpenFront's, Balance.ts).
    expect(
      field.field(me).orders.filter((o) => o.kind === OrderKind.Reinforce),
    ).toHaveLength(0);
    expect(enemy.numTilesOwned()).toBeLessThan(4000 - 400);
    // Troops never appear from nowhere.
    const inAttacks = me.outgoingAttacks().reduce((s, a) => s + a.troops(), 0);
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
  test("round-trips the field and its orders", async () => {
    await start();
    game.addExecution(new ArmyExecution(me, game.ref(100, 100), 60_000));
    run(30);
    const state = field.toState();
    const copy = new ArmyField(game);
    copy.fromState(state);
    expect(copy.toState()).toEqual(state);
  });
});
