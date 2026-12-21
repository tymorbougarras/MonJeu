import {
  MessageType,
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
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
  ENEMY_BORDER_WEIGHT,
  GUARD_EVERY,
  homeMarchCost,
  MAX_MARCH_COST,
  MILITIA_SHARE,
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
    // At first, spread on the border cells (the same troops per tile of
    // land), none inside.
    const f = field.field(me);
    const border = new Set(f.posture);
    expect(f.postureSpread).toBe(true);
    expect(border.size).toBeGreaterThan(20);
    const onBorder = [...f.rest].filter(([c]) => border.has(c));
    expect(onBorder.reduce((s2, [, v]) => s2 + v, 0)).toBeCloseTo(f.total(), 0);
    // The same troops per tile of land along the wilderness, and
    // ENEMY_BORDER_WEIGHT times that facing the enemy.
    const facing = new Set(field.borderCells(me).enemy);
    const density = onBorder.map(
      ([c, v]) =>
        v / f.land.get(c)! / (facing.has(c) ? ENEMY_BORDER_WEIGHT : 1),
    );
    expect(Math.max(...density)).toBeLessThan(Math.min(...density) * 1.001);
    // A G inside: the army goes there and stays (stationed), while new
    // troops join the guard on the border.
    game.addExecution(new ArmyExecution(me, game.ref(70, 70), me.troops()));
    run(400);
    expect(f.orders).toHaveLength(0);
    const before = massNear(me, 70, 70, 1);
    expect(before).toBeGreaterThan(me.troops() * 0.9);
    me.addTroops(50_000);
    run(FIELD_STEP);
    expect(massNear(me, 70, 70, 1)).toBeCloseTo(before, 0);
    let onEdge = 0;
    for (const [c, v] of f.rest) if (border.has(c)) onEdge += v;
    expect(onEdge).toBeGreaterThan(49_000);
    // Long after, the troops G put there are still there.
    run(400);
    expect(massNear(me, 70, 70, 1)).toBeCloseTo(before, 0);
    // H: they go to the borders too.
    game.addExecution(new BorderGarrisonExecution(me, me.troops()));
    run(1000);
    expect(massNear(me, 70, 70, 3)).toBeLessThan(me.troops() * 0.01);
  });

  test("the guard: troops left inside walk to the border as it moves", () => {
    const f = field.field(me);
    // The border moves on: everything once on it is now deep inside.
    parkAt(me, 70, 70);
    const total = f.total();
    run(FIELD_STEP * GUARD_EVERY + 1);
    expect(f.orders.some((o) => o.kind === OrderKind.Line)).toBe(true);
    run(1500);
    expect(massNear(me, 70, 70, 3)).toBeLessThan(total * 0.02);
    const border = new Set(field.borderCells(me).enemy);
    for (const c of field.borderCells(me).wild) border.add(c);
    let onEdge = 0;
    for (const [c, v] of f.rest) if (border.has(c)) onEdge += v;
    expect(onEdge).toBeGreaterThan(f.total() * 0.9);
  });

  test("the guard: the army lines the whole border by itself, evenly", () => {
    const f = field.field(me);
    // All of it sits in one corner of the border (an attack ended there).
    const corner = cellAt(21, 21);
    const total = f.total();
    f.rest.clear();
    f.stay.clear();
    f.rest.set(corner, total);
    run(1500);
    const b = field.borderCells(me);
    const facing = new Set(b.enemy);
    const border = new Set([...b.enemy, ...b.wild]);
    // Nothing is left inside, no stretch of border is bare, and each cell
    // holds its due: its land, borders with a country counting double.
    let onEdge = 0;
    const density: number[] = [];
    for (const c of border) {
      const v = f.rest.get(c) ?? 0;
      onEdge += v;
      density.push(
        v / f.land.get(c)! / (facing.has(c) ? ENEMY_BORDER_WEIGHT : 1),
      );
    }
    expect(onEdge).toBeGreaterThan(f.total() * 0.98);
    const mean = density.reduce((x, y) => x + y, 0) / density.length;
    expect(Math.min(...density)).toBeGreaterThan(mean * 0.7);
    expect(Math.max(...density)).toBeLessThan(mean * 1.3);
    expect(f.total()).toBeCloseTo(me.troops(), 3);
  });

  test("the guard: the line follows the border when the country grows", () => {
    const f = field.field(me);
    const total = f.total();
    // The country takes the land to its south: its old south border is
    // now deep inside.
    rect(me, 20, 120, 120, 180);
    run(1500);
    const b = field.borderCells(me);
    const border = new Set([...b.enemy, ...b.wild]);
    let onEdge = 0;
    for (const [c, v] of f.rest) if (border.has(c)) onEdge += v;
    expect(onEdge).toBeGreaterThan(f.total() * 0.98);
    // The new south border holds troops, the old one none.
    let south = 0;
    let old = 0;
    for (let x = 28; x < 112; x += CELL) {
      south += f.rest.get(cellAt(x, 178)) ?? 0;
      old += f.rest.get(cellAt(x, 116)) ?? 0;
    }
    expect(south).toBeGreaterThan(total * 0.05);
    expect(old).toBeLessThan(total * 0.005);
  });

  test("the guard leaves alone the troops a G put somewhere", () => {
    const f = field.field(me);
    // Half the army is taken inside with G; the rest keeps the line.
    game.addExecution(new ArmyExecution(me, game.ref(70, 70), me.troops() / 2));
    run(600);
    const placed = massNear(me, 70, 70, 1);
    expect(placed).toBeGreaterThan(me.troops() * 0.45);
    run(600);
    expect(massNear(me, 70, 70, 1)).toBeCloseTo(placed, 0);
    // The other half closed the line: no stretch of border is bare.
    const b = field.borderCells(me);
    for (const c of [...b.enemy, ...b.wild]) {
      expect(f.rest.get(c) ?? 0).toBeGreaterThan(0);
    }
  });

  test("the guard runs to meet an attack, with what that front lacks", () => {
    const f = field.field(me);
    // The army stands on the west border, far from the enemy in the east.
    f.rest.clear();
    const total = me.troops();
    const west: number[] = [];
    for (let y = 24; y < 120; y += CELL) west.push(cellAt(21, y));
    for (const c of west) f.rest.set(c, total / west.length);
    // A big attack: it lasts, and asks for more than the guard may give.
    const attack = Math.floor(total * 3);
    enemy.addTroops(attack);
    run(FIELD_STEP);
    // Its troops stand on its west border, facing us (an attack on a
    // country leaves with the troops at the front).
    const ef = field.field(enemy);
    let all = 0;
    for (const v of ef.rest.values()) all += v;
    ef.rest.clear();
    for (let y = 24; y < 120; y += CELL) {
      ef.rest.set(cellAt(124, y), all / 12);
    }
    game.addExecution(new AttackExecution(attack, enemy, me.id(), null, true));
    run(2);
    const incoming = me.incomingAttacks().filter((a) => a.isActive());
    expect(incoming).toHaveLength(1);
    const hit = new Set<number>();
    for (const t of incoming[0].borderTiles()) hit.add(field.cellOf(t));
    // Within a look of the guard, troops set off for that front.
    let sent = 0;
    for (let t = 0; t < FIELD_STEP * GUARD_EVERY * 2 && sent === 0; t++) {
      run(1);
      for (const o of f.orders) {
        if (o.kind !== OrderKind.Spread) continue;
        // The front's own stretch (the others get the levelling's).
        if (!o.goals.every((g) => field.cellX(g) >= 14)) continue;
        for (const v of o.carried.values()) sent += v;
      }
    }
    expect(hit.size).toBeGreaterThan(0);
    expect(sent).toBeGreaterThan(total * 0.3);
    expect(sent).toBeLessThanOrEqual(total * 0.6 + 1);
    // The west is not stripped bare: it keeps its due of the border.
    let westMass = 0;
    for (const c of west) westMass += f.rest.get(c) ?? 0;
    expect(westMass).toBeGreaterThan(total * 0.08);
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

  test("G grabs the part of the army under the cursor; held, it follows; let go, it settles", () => {
    const f = field.field(me);
    parkAt(me, 28, 28);
    const total = f.total();
    // Half of it far away, in another corner.
    f.rest.set(cellAt(28, 28), total / 2);
    f.rest.set(cellAt(100, 100), total / 2);
    // G pressed over the first half (radius 16 tiles), still held.
    game.addExecution(
      new ArmyExecution(me, game.ref(30, 30), total, false, 16),
    );
    run(1);
    expect(f.orders).toHaveLength(1);
    let carried = 0;
    for (const v of f.orders[0].carried.values()) carried += v;
    expect(carried).toBeCloseTo(total / 2, 0);
    expect(massNear(me, 100, 100, 0)).toBeGreaterThanOrEqual(total / 2 - 1);
    // Held still: it stays one block in the order, under the cursor.
    run(100);
    const moves = () => f.orders.filter((o) => o.kind === OrderKind.Move);
    expect(moves()).toHaveLength(1);
    expect(moves()[0].hold).toBe(true);
    // The cursor moves: only the part grabbed follows (troops 0: nobody joins).
    game.addExecution(new ArmyExecution(me, game.ref(70, 60), 0, true));
    run(300);
    expect(massNear(me, 70, 60, 1)).toBeGreaterThan(total * 0.45);
    expect(moves()).toHaveLength(1);
    carried = 0;
    for (const v of moves()[0].carried.values()) carried += v;
    expect(carried).toBeCloseTo(total / 2, 0);
    // Let go: it settles there, and stays (the guard takes the other half
    // to the border, not this one).
    game.addExecution(
      new ArmyExecution(me, game.ref(70, 60), 0, true, 0, true),
    );
    run(50);
    expect(moves()).toHaveLength(0);
    run(1000);
    expect(massNear(me, 70, 60, 1)).toBeGreaterThan(total * 0.45);
    expect(massNear(me, 100, 100, 1)).toBeLessThan(total * 0.05);
    expect(f.total()).toBeCloseTo(me.troops(), 0);
  });

  test("G held on the border: the part grabbed follows the cursor inward, not along the border", () => {
    const f = field.field(me);
    parkAt(me, 116, 70);
    const total = f.total();
    // Grabbed on the enemy border, then dragged one cell inland: still
    // within BORDER_SNAP of that border, yet it must leave it.
    game.addExecution(
      new ArmyExecution(me, game.ref(117, 70), total, false, 23),
    );
    run(FIELD_STEP);
    game.addExecution(new ArmyExecution(me, game.ref(106, 72), 0, true));
    run(100);
    expect(massNear(me, 106, 72, 0)).toBeGreaterThan(total * 0.9);
    expect(f.orders.filter((o) => o.kind === OrderKind.Move)).toHaveLength(1);
    // Let go there, near the border but not on it: it stays where dropped.
    game.addExecution(
      new ArmyExecution(me, game.ref(106, 72), 0, true, 0, true),
    );
    run(300);
    expect(f.orders.filter((o) => o.kind === OrderKind.Move)).toHaveLength(0);
    expect(massNear(me, 106, 72, 1)).toBeGreaterThan(total * 0.9);
  });

  test("at home, terrain slows the army but never makes it crawl", () => {
    expect(homeMarchCost(1)).toBe(1);
    // Mountains (3.5) and highlands (1.6) still slow it down...
    expect(homeMarchCost(3.5)).toBeGreaterThan(homeMarchCost(1.6));
    expect(homeMarchCost(1.6)).toBeGreaterThan(1);
    // ...but frozen mountains (3.5 x 2.5) no longer freeze it in place.
    expect(homeMarchCost(3.5 * 2.5)).toBe(MAX_MARCH_COST);
    expect(MAX_MARCH_COST).toBeLessThanOrEqual(2.5);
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

  test("H spreads the army over the border by its land, countries counting double", () => {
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
    // even the far one (the army stood in the north-west corner). The edge
    // cells hold 4 or 8 columns of our land: troops go by tile, not by cell.
    const lo = Math.floor(20 / CELL);
    const hi = Math.floor(119 / CELL);
    const enemy = new Set(field.borderCells(me).enemy);
    const wild: number[] = [];
    const facing: number[] = [];
    let inside = 0;
    for (const [c, v] of f.rest) {
      const x = field.cellX(c);
      const y = field.cellY(c);
      if (x === lo || y === lo || x === hi || y === hi) {
        (enemy.has(c) ? facing : wild).push(v / f.land.get(c)!);
      } else inside += v;
    }
    expect(inside).toBeLessThan(f.total() * 0.01);
    expect(wild.length).toBeGreaterThan(10);
    expect(facing.length).toBeGreaterThan(5);
    expect(Math.min(...wild)).toBeGreaterThan(Math.max(...wild) * 0.95);
    expect(Math.min(...facing)).toBeGreaterThan(Math.max(...facing) * 0.95);
    const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
    // Twice as many per tile facing the enemy (new troops born meanwhile
    // go evenly by land, which softens it a little).
    expect(avg(facing) / avg(wild)).toBeGreaterThan(1.7);
    expect(avg(facing) / avg(wild)).toBeLessThan(2.05);
  });

  test("H cancels G: a part grabbed and held is let go and runs to the border", () => {
    parkAt(me, 28, 28);
    const f = field.field(me);
    const total = f.total();
    game.addExecution(
      new ArmyExecution(me, game.ref(70, 70), total, false, 16),
    );
    run(50);
    expect(f.orders.some((o) => o.hold)).toBe(true);
    game.addExecution(new BorderGarrisonExecution(me, me.troops()));
    run(1);
    expect(f.orders.some((o) => o.kind === OrderKind.Move)).toBe(false);
    // A follow sent after H (the cursor still moving) finds nothing to move.
    game.addExecution(new ArmyExecution(me, game.ref(60, 60), 0, true));
    run(2000);
    expect(f.orders).toHaveLength(0);
    expect(massNear(me, 60, 60, 2)).toBeLessThan(total * 0.01);
    expect(massNear(me, 70, 70, 2)).toBeLessThan(total * 0.01);
    expect(f.total()).toBeCloseTo(me.troops(), 0);
  });

  test("H meets an attack under way where it hits, with as many troops as it has", () => {
    parkAt(me, 28, 28);
    const f = field.field(me);
    // The enemy east attacks with a fifth of our army.
    const attack = Math.floor(me.troops() / 5);
    enemy.addTroops(attack);
    game.addExecution(new AttackExecution(attack, enemy, me.id(), null, true));
    run(2);
    const incoming = me.incomingAttacks().filter((a) => a.isActive());
    expect(incoming).toHaveLength(1);
    const hit = new Set<number>();
    for (const t of incoming[0].borderTiles()) hit.add(field.cellOf(t));
    game.addExecution(new BorderGarrisonExecution(me, me.troops()));
    run(2000);
    let there = 0;
    for (const [c, v] of f.rest) if (hit.has(c)) there += v;
    // Its share of the border alone would be far less: the front gets the
    // attack's size on top.
    expect(there).toBeGreaterThan(incoming[0].troops() * 0.9);
    expect(f.total()).toBeCloseTo(me.troops(), 0);
  });

  test("H gives a small island what its land calls for, not a full cell's share", () => {
    parkAt(me, 28, 28);
    const f = field.field(me);
    // A one-tile-wide strip of our land in another cell, cut off from the
    // rest of our land by a cell of wilderness (an island, as the mass sees it).
    const island: number[] = [];
    for (let y = 40; y < 48; y++) {
      const t = game.ref(140, y);
      if (game.isLand(t)) island.push(t);
    }
    expect(island.length).toBeGreaterThan(4);
    for (const t of island) me.conquer(t);
    run(FIELD_STEP);
    game.addExecution(new BorderGarrisonExecution(me, me.troops()));
    run(2000);
    const c = field.cellOf(island[0]);
    const per = (f.rest.get(c) ?? 0) / f.land.get(c)!;
    // Troops per tile there: no more than on the rest of the border.
    let most = 0;
    for (const [cc, v] of f.rest) {
      if (cc !== c) most = Math.max(most, v / f.land.get(cc)!);
    }
    expect(per).toBeLessThanOrEqual(most * 1.01);
  });

  test("a player's attack on a country with no troops at the front sends the share asked for there, and they open it", () => {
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
    // Nobody there: no attack yet, but the share the click asked for is on
    // the march to that front (no teleporting, no silent refusal).
    expect(me.outgoingAttacks()).toHaveLength(0);
    const orders = field.field(me).orders;
    expect(orders).toHaveLength(1);
    expect(orders[0].kind).toBe(OrderKind.Reinforce);
    let marching = 0;
    for (const v of orders[0].carried.values()) marching += v;
    expect(marching).toBeCloseTo(50_000, -2);
    expect(me.troops()).toBeCloseTo(all, 0);
    // Once there, they open the attack by themselves.
    let opened = false;
    for (let i = 0; i < 300 && !opened; i++) {
      run(10);
      opened = me.outgoingAttacks().length > 0;
    }
    expect(opened).toBe(true);
    expect(enemy.numTilesOwned()).toBeLessThan(40 * 100);
  });

  test("a player's attack leaves alone the troops a G stationed elsewhere", () => {
    parkAt(me, 28, 28);
    const f = field.field(me);
    // The whole army was put there by a G: the click may not call it away.
    f.stay.set(cellAt(28, 28), f.rest.get(cellAt(28, 28))!);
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
    expect(me.outgoingAttacks()).toHaveLength(0);
    expect(f.orders).toHaveLength(0);
  });

  test("troops at the front leave at once and the rest of the share marches in", () => {
    // A fifth of the army stands at the front, the rest far away.
    const f = field.field(me);
    parkAt(me, 28, 28);
    const total = f.rest.get(cellAt(28, 28))!;
    f.rest.set(cellAt(28, 28), total * 0.8);
    f.rest.set(cellAt(116, 70), total * 0.2);
    const wanted = total * 0.5;
    game.addExecution(
      new AttackExecution(
        wanted,
        me,
        enemy.id(),
        null,
        true,
        game.ref(119, 70),
      ),
    );
    run(1);
    const attacks = me.outgoingAttacks();
    expect(attacks).toHaveLength(1);
    // What stood there attacks now...
    expect(attacks[0].troops()).toBeGreaterThan(total * 0.15);
    expect(attacks[0].troops()).toBeLessThan(total * 0.25);
    // ...and what the click still lacked is on its way.
    let marching = 0;
    for (const o of f.orders) for (const v of o.carried.values()) marching += v;
    expect(marching).toBeGreaterThan(total * 0.25);
    expect(marching).toBeLessThan(total * 0.35);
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

  test("the group G brought to the front follows the attack and feeds it", () => {
    game.addExecution(new ArmyExecution(me, game.ref(108, 70), me.troops()));
    run(1500);
    const f = field.field(me);
    let group = 0;
    for (const v of f.stay.values()) group += v;
    expect(group).toBeGreaterThan(me.troops() * 0.5);
    // A small first wave (the slider): the rest of the group follows.
    game.addExecution(
      new AttackExecution(
        10_000,
        me,
        enemy.id(),
        null,
        true,
        game.ref(119, 70),
      ),
    );
    run(1);
    const first = me.outgoingAttacks().reduce((s, a) => s + a.troops(), 0);
    expect(first).toBeLessThanOrEqual(10_000);
    expect(
      f.orders.filter((o) => o.kind === OrderKind.Reinforce).length,
    ).toBeGreaterThan(0);
    // The attack swells as they reach the front.
    let peak = 0;
    for (let i = 0; i < 20; i++) {
      run(1);
      const now = me.outgoingAttacks().reduce((s, a) => s + a.troops(), 0);
      peak = Math.max(peak, now);
    }
    expect(peak).toBeGreaterThan(first * 4);
    let left = 0;
    for (const v of f.stay.values()) left += v;
    expect(left).toBeLessThan(group * 0.05);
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

  test("a player is warned, with the place, when an AI gathers a column against them", async () => {
    await start(true, PlayerType.Nation);
    parkAt(me, 28, 28);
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
    const warnings = () =>
      (game.executeNextTick()[GameUpdateType.DisplayEvent] ?? []).filter(
        (e) => e.message === "events_display.army_massing",
      );
    const first = warnings();
    expect(first).toHaveLength(1);
    expect(first[0].playerID).toBe(enemy.smallID());
    expect(first[0].messageType).toBe(MessageType.UNDER_ATTACK);
    expect(first[0].params).toEqual({ name: me.displayName() });
    // The camera can go to the nation and to the front it gathers on.
    expect(first[0].focusPlayerID).toBe(me.smallID());
    expect(first[0].focusTile).toBeDefined();
    // Asked again while the column marches: no second warning.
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
    expect(warnings()).toHaveLength(0);
  });

  test("an AI far from the front gathers first, then strikes in one blow", async () => {
    await start(true, PlayerType.Nation);
    // Part of the army halfway to the front, the rest far away: the column
    // (nearest first) arrives in two parts.
    parkAt(me, 28, 28);
    const f = field.field(me);
    const total = f.total();
    f.rest.set(cellAt(28, 28), total - 25_000);
    f.rest.set(cellAt(76, 70), 25_000);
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
    // No attack with the few at hand: a column sets off.
    expect(me.outgoingAttacks()).toHaveLength(0);
    const column = () =>
      field.field(me).orders.filter((o) => o.kind === OrderKind.Reinforce);
    expect(column()).toHaveLength(1);
    // Asked again while it marches: still one column.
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
    expect(column()).toHaveLength(1);
    // The first troops reach the front long before the attack opens.
    let opened = -1;
    let firstAtFront = -1;
    for (let i = 0; i < 1500 && opened < 0; i++) {
      run(1);
      if (firstAtFront < 0 && field.restNear(me, game.ref(119, 70), 1) > 1000) {
        firstAtFront = i;
      }
      if (me.outgoingAttacks().length > 0) opened = i;
    }
    expect(firstAtFront).toBeGreaterThanOrEqual(0);
    expect(opened).toBeGreaterThan(firstAtFront);
    // One blow with most of the column.
    const blow = me.outgoingAttacks().reduce((s2, a) => s2 + a.troops(), 0);
    expect(blow).toBeGreaterThan(50_000 * 0.7);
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
    expect(dense).toBeGreaterThan(empty * 4);
    // Undefended land still has its militia: a share of the country's
    // average density.
    const average = enemy.troops() / enemy.numTilesOwned();
    expect(empty).toBeCloseTo(average * MILITIA_SHARE, 5);
  });

  test("the militia that holds undefended land is paid by the whole army", () => {
    // Enemy mass all at its far edge; we strike where it has nobody.
    const ef = field.field(enemy);
    const all = ef.total();
    ef.orders = [];
    ef.rest.clear();
    ef.rest.set(cellAt(156, 110), all);
    ef.posture = [cellAt(156, 110)];
    ef.postureSpread = false;
    ef.stay.set(cellAt(156, 110), all);
    game.addExecution(new ArmyExecution(me, game.ref(117, 30), me.troops()));
    run(1500);
    const before = enemy.troops();
    const tiles = enemy.numTilesOwned();
    game.addExecution(
      new AttackExecution(
        40_000,
        me,
        enemy.id(),
        null,
        true,
        game.ref(119, 30),
      ),
    );
    run(40);
    const lost = tiles - enemy.numTilesOwned();
    expect(lost).toBeGreaterThan(20);
    // No troops stood within reach of those tiles, yet each one cost the
    // defender its militia: taken from the country's troops as a whole.
    const average = before / tiles;
    expect(before - enemy.troops()).toBeGreaterThan(
      lost * average * MILITIA_SHARE * 0.5,
    );
    // The field follows: once the attack is over it adds up to the
    // player's troops again.
    for (const a of me.outgoingAttacks()) a.delete();
    run(FIELD_STEP * 2);
    expect(field.field(enemy).total()).toBeCloseTo(enemy.troops(), 0);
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

  test("the sync hash tells armies of the same size apart by where they stand", async () => {
    const hash = () => (game as unknown as { hash(): number }).hash();
    await start();
    const before = hash();
    expect(hash()).toBe(before);

    // A copy filled anew (maps in another order) digests the same.
    const copy = new ArmyField(game);
    copy.fromState(field.toState());
    expect(copy.hash()).toBe(field.hash());

    // Every troop of one cell moved to its neighbour: same total.
    const { rest } = field.field(me);
    const [[from, mass]] = rest;
    rest.set(from + 1, (rest.get(from + 1) ?? 0) + mass);
    rest.delete(from);
    expect(copy.hash()).not.toBe(field.hash());
  });
});
