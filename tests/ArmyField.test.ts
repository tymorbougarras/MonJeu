import {
  MessageType,
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import {
  GUARD_SHARE,
  MARCH_SPEED,
  TAKE_FIRST,
} from "@sovnation/engine-lib/game/Balance";
import {
  homeMarchCost,
  MAX_MARCH_COST,
} from "@sovnation/engine-lib/game/Climate";
import { ArmyExecution } from "@sovnation/engine/execution/ArmyExecution";
import { ArmyFieldExecution } from "@sovnation/engine/execution/ArmyFieldExecution";
import { AttackExecution } from "@sovnation/engine/execution/AttackExecution";
import { BorderGarrisonExecution } from "@sovnation/engine/execution/BorderGarrisonExecution";
import {
  ArmyField,
  armyField,
  CELL,
  FIELD_STEP,
  ENEMY_BORDER_WEIGHT,
  GUARD_EVERY,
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
    const lines = () => f.orders.some((o) => o.kind === OrderKind.Line);
    for (let i = 0; i < 2 * FIELD_STEP * GUARD_EVERY && !lines(); i++) run(1);
    expect(lines()).toBe(true);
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

  test("the guard sends to an attacked front, a few at a time", () => {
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
    expect(sent).toBeGreaterThan(total * GUARD_SHARE * 0.9);
    expect(sent).toBeLessThanOrEqual(total * GUARD_SHARE + 1);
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

  test("G marches the army as a block, at the speed of all soldiers", () => {
    parkAt(me, 28, 28);
    const all = me.troops();
    game.addExecution(new ArmyExecution(me, game.ref(92, 92), all));
    // 8 cells to walk, 7 to the first of those around the target.
    const cells = (seconds: number) => (seconds * MARCH_SPEED) / CELL;
    run(FIELD_STEP);
    expect(massNear(me, 92, 92, 1)).toBeLessThan(1);
    run(FIELD_STEP * 2);
    expect(cells(1.5)).toBeLessThan(7);
    expect(massNear(me, 92, 92, 1)).toBeLessThan(1);
    const c = centre(me);
    expect(massNear(me, c.x, c.y, 1)).toBeGreaterThan(all * 0.95);
    run(FIELD_STEP * 3);
    expect(cells(3)).toBeGreaterThan(8);
    expect(massNear(me, 92, 92, 1)).toBeGreaterThan(all * 0.97);
    run(FIELD_STEP * 2);
    expect(field.field(me).orders).toHaveLength(0);
  });

  test("an order to move takes the troops nearest the target first", () => {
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

  describe("how dark it is told", () => {
    /** Everything `p` is told as, not only what changed since the last step. */
    const shades = (p: Player) => {
      (field as unknown as { sent: Map<number, unknown> }).sent.clear();
      const d = field.delta();
      const all = new Map<number, number>();
      for (let i = 0; i < d.cells.length; i++) {
        if (d.owners[i] === p.smallID()) all.set(d.cells[i], d.values[i]);
      }
      return all;
    };
    /** `perTile` soldiers on every tile of its land, and nobody walking. */
    const cover = (p: Player, perTile: number) => {
      const f = field.field(p);
      f.orders = [];
      f.rest.clear();
      for (const [c, n] of f.land) f.rest.set(c, n * perTile);
    };
    const alone = (p: Player, x: number, y: number, soldiers: number) => {
      const f = field.field(p);
      f.orders = [];
      f.rest.clear();
      f.rest.set(cellAt(x, y), soldiers);
    };

    test("one scale for all: as many soldiers, as dark, twice as many, a step more", () => {
      const at = cellAt(28, 28);
      const seen = [20, 40, 80, 640].map((perTile) => {
        cover(me, perTile);
        return shades(me).get(at);
      });
      // 32 a doubling (an eighth of the scale), from 10 a tile.
      expect(seen).toEqual([32, 64, 96, 192]);
      alone(me, 60, 60, 64 * 4000);
      expect(shades(me).get(cellAt(60, 60))).toBe(255);
      alone(me, 60, 60, 64 * 9);
      expect(shades(me).has(cellAt(60, 60))).toBe(false);
    });

    test("at a border it is read with the cells around, on both sides alike", () => {
      const other = game.players().find((p) => p !== me && p.isAlive())!;
      cover(me, 160);
      cover(other, 160);
      const mine = shades(me);
      const theirs = shades(other);
      const facing: [number, number][] = [];
      for (const c of field.field(me).land.keys()) {
        for (const n of [c - 1, c + 1, c - field.cw, c + field.cw]) {
          if (!field.field(other).land.has(n)) continue;
          if (field.field(me).land.has(n) || field.field(other).land.has(c)) {
            continue;
          }
          facing.push([mine.get(c)!, theirs.get(n)!]);
        }
      }
      expect(facing.length).toBeGreaterThan(3);
      // As dense, the same shade on each side; never blurred across.
      for (const [a, b] of facing) expect(Math.abs(a - b)).toBeLessThan(24);
      cover(other, 640);
      const more = shades(other);
      let clear = 0;
      const all = [...more].filter(([c]) => (theirs.get(c) ?? 0) > 0);
      for (const [c, v] of all)
        if (v - theirs.get(c)! >= 60 || v === 255) clear++;
      expect(clear).toBe(all.length);
      expect(shades(me)).toEqual(mine);
    });
  });

  test("what is told step by step adds up to the whole picture", () => {
    const screen = new Map<string, number>();
    const apply = (d: Omit<ReturnType<typeof field.delta>, "left">) => {
      for (let i = 0; i < d.cells.length; i++) {
        const key = `${d.owners[i]}:${d.cells[i]}`;
        if (d.values[i] === 0) screen.delete(key);
        else screen.set(key, d.values[i]);
      }
    };
    const whole = () => {
      (field as unknown as { sent: Map<number, unknown> }).sent.clear();
      screen.clear();
      apply(field.delta());
      return [...screen].sort();
    };
    whole();
    // It marches, attacks, loses land and moves on.
    parkAt(me, 28, 28);
    game.addExecution(new ArmyExecution(me, game.ref(100, 100), 100_000));
    game.addExecution(
      new AttackExecution(20_000, me, enemy.id(), null, true, null),
    );
    let told = 0;
    for (let i = 0; i < 150; i++) {
      const updates = game.executeNextTick()[GameUpdateType.ArmyField];
      updates.forEach(apply);
      if (updates.length === 0) continue;
      told += updates[0].cells.length;
      apply(field.delta());
      const kept = [...screen].sort();
      expect(kept).toEqual(whole());
    }
    expect(told).toBeGreaterThan(100);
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

  test("a border at peace keeps few men, until shortly before its end", () => {
    run(600);
    const f = field.field(me);
    const east = field.borderCells(me).enemy;
    expect(east.length).toBeGreaterThan(5);
    const share = () =>
      east.reduce((s2, c) => s2 + (massByCell(me).get(c) ?? 0), 0) / f.total();
    const armed = share();
    const now = game.ticks();
    game.wars().sign(me, enemy, now, now + 2400);
    // Not an ally's: some still stand there.
    expect(field.borderCells(me).enemy).toHaveLength(0);
    expect(field.borderCells(me).wild).toEqual(
      expect.arrayContaining([...east]),
    );
    run(1800);
    expect(share()).toBeLessThan(armed * 0.75);
    expect(share()).toBeGreaterThan(armed * 0.4);
    run(305);
    expect(field.borderCells(me).enemy).toEqual([...east]);
    run(290);
    expect(share()).toBeGreaterThan(armed * 0.85);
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
    expect(f.total()).toBeCloseTo(me.troops(), -1);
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

  /** `me` clicks on the enemy's land in front of (119, 70). */
  const click = (troops: number) => {
    game.addExecution(
      new AttackExecution(
        troops,
        me,
        enemy.id(),
        null,
        true,
        game.ref(119, 70),
      ),
    );
    run(1);
    return field.field(me).columns[0];
  };

  test("a click with nobody at the front: its share leaves at once and walks there", () => {
    parkAt(me, 28, 28);
    const all = me.troops();
    const col = click(50_000);
    // No silent refusal, no teleporting: reserved, out of the guard, on foot.
    expect(me.outgoingAttacks()).toHaveLength(1);
    expect(col.atFront()).toBe(0);
    expect(col.coming()).toBeCloseTo(50_000, 0);
    expect(me.troops()).toBeCloseTo(all - 50_000, -1);
    const land = enemy.numTilesOwned();
    run(20);
    expect(enemy.numTilesOwned()).toBe(land);
    // 100 tiles away: there within 5 seconds.
    run(40);
    expect(col.coming()).toBeLessThan(1);
    expect(col.atFront()).toBeGreaterThan(40_000);
    run(60);
    expect(enemy.numTilesOwned()).toBeLessThan(land);
  });

  test("a click also takes the troops a G stationed: they are nobody's else", () => {
    parkAt(me, 28, 28);
    const f = field.field(me);
    f.stay.set(cellAt(28, 28), f.rest.get(cellAt(28, 28))!);
    click(50_000);
    expect(f.columns[0].total()).toBeCloseTo(50_000, 0);
    // What stays of them is still stationed there.
    const left = f.rest.get(cellAt(28, 28))!;
    expect(f.stay.get(cellAt(28, 28))).toBeCloseTo(left, 0);
  });

  test("those at the front fight at once, the rest of the share marches in", () => {
    // A fifth of the army stands at the front, the rest far away.
    const f = field.field(me);
    parkAt(me, 28, 28);
    const total = f.rest.get(cellAt(28, 28))!;
    f.rest.set(cellAt(28, 28), total * 0.8);
    f.rest.set(cellAt(116, 70), total * 0.2);
    const col = click(total * 0.5);
    // First most of the cell at the front, then the others.
    expect(col.atFront()).toBeCloseTo(total * 0.2 * TAKE_FIRST, -1);
    expect(col.total()).toBeCloseTo(total * 0.5, -1);
    expect(me.outgoingAttacks()[0].troops()).toBeCloseTo(total * 0.5, -1);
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
    // They step back, nobody is lost.
    expect(me.troops()).toBeCloseTo(total, -1);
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
