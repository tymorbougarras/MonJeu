import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  type ArmyPullUpdate,
  GameUpdateType,
  WALKER_FIELDS,
} from "@sovnation/engine-api/game/GameUpdates";
import type { ArmyHold } from "@sovnation/engine-api/Schemas";
import { ArmyExecution } from "@sovnation/engine/execution/ArmyExecution";
import { ArmyFieldExecution } from "@sovnation/engine/execution/ArmyFieldExecution";
import { BorderGarrisonExecution } from "@sovnation/engine/execution/BorderGarrisonExecution";
import {
  ArmyField,
  armyField,
  CELL,
  FIELD_STEP,
  FieldOrder,
  OrderKind,
} from "@sovnation/engine/game/ArmyField";
import {
  chargeShare,
  GUARD_KEEP,
  POOL_LEAST,
  PullPhase,
} from "@sovnation/engine/game/ArmyPull";
import { Game, Player } from "@sovnation/engine/game/Game";
import { crowdForecast } from "@sovnation/engine/game/GroundForecast";
import { snapshotGame } from "@sovnation/engine/snapshot/GameSnapshot";
import { setup } from "./util/Setup";
import { diffSnapshots, roundTrip } from "./util/Snapshot";
import { UseRealAttackLogic } from "./util/TestConfig";

/**
 * SovNation key G (ArmyPull) on big plains (200×200, all land): "me" holds
 * x,y ∈ [20,120), "enemy" the strip x ∈ [120,160), the rest is free land.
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

const cellAt = (x: number, y: number) => field.cellOf(game.ref(x, y));

function near(x: number, y: number, r: number): number {
  const f = field.field(me);
  const c0 = cellAt(x, y);
  let s = 0;
  const add = (c: number, v: number) => {
    if (
      Math.abs(field.cellX(c) - field.cellX(c0)) <= r &&
      Math.abs(field.cellY(c) - field.cellY(c0)) <= r
    ) {
      s += v;
    }
  };
  for (const [c, v] of f.rest) add(c, v);
  for (const o of f.orders) for (const [c, v] of o.carried) add(c, v);
  return s;
}

const held = (): FieldOrder | null => field.pull.held(field.field(me));
const carried = (o: FieldOrder | null) =>
  o === null ? 0 : [...o.carried.values()].reduce((a, b) => a + b, 0);
const order = (
  x: number,
  y: number,
  hold: "grab" | "aim" | "drop" | "cancel",
) => game.addExecution(new ArmyExecution(me, game.ref(x, y), 0, hold));
const attacking = () =>
  me.outgoingAttacks().reduce((s, a) => s + a.troops(), 0);

beforeEach(async () => {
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
  rect(enemy, 120, 20, 160, 120);
  enemy.setSpawnTile(game.ref(150, 70));
  enemy.addTroops(50_000);
  me.addTroops(100_000);
  game.addExecution(new ArmyFieldExecution());
  run(20); // past the spawn immunity, field built
  field = armyField(game)!;
});

describe("key G: absorption", () => {
  test("the charge: 10 % after a second, half after 5, all after 12", () => {
    expect(chargeShare(0)).toBeGreaterThan(0);
    expect(chargeShare(10)).toBeCloseTo(0.1, 5);
    expect(chargeShare(50)).toBeCloseTo(0.5, 5);
    expect(chargeShare(120)).toBeCloseTo(1, 5);
    expect(chargeShare(500)).toBe(1);
  });

  test("the longer G is held, the more troops come", () => {
    order(70, 70, "grab");
    run(11);
    const total = field.field(me).total();
    expect(carried(held()) / total).toBeCloseTo(0.1, 1);
    run(40);
    const half = carried(held()) / field.field(me).total();
    expect(half).toBeGreaterThan(0.48);
    expect(half).toBeLessThan(0.54);
    // They do come: most of them already stand around the cursor, the last
    // ones called are on their way.
    expect(near(70, 70, 2)).toBeGreaterThan(total * 0.3);
    // Below a full charge the borders keep a thin guard.
    run(35);
    const f = field.field(me);
    let left = 0;
    for (const v of f.rest.values()) left += v;
    expect(left).toBeGreaterThan(f.total() * GUARD_KEEP);
    // A full charge takes everyone.
    run(60);
    expect(carried(held())).toBeGreaterThan(f.total() * 0.97);
    expect(f.total()).toBeCloseTo(me.troops(), 0);
  });

  test("they march: a walk one can watch, and no crawl", () => {
    const f = field.field(me);
    const total = f.total();
    f.orders = [];
    f.rest.clear();
    f.rest.set(cellAt(30, 30), total);
    order(30, 30, "grab");
    run(50);
    order(110, 110, "aim");
    // 80 tiles away: on the road after a second and a half, there in four.
    run(15);
    const share = carried(held());
    const home = f.total() - share;
    expect(near(30, 30, 2)).toBeLessThan(home + share * 0.05);
    expect(near(110, 110, 2)).toBeLessThan(share * 0.05);
    run(25);
    expect(near(110, 110, 3)).toBeGreaterThan(share * 0.95);
  });

  test("the troops nearest the cursor answer first", () => {
    const f = field.field(me);
    const total = f.total();
    f.orders = [];
    f.rest.clear();
    f.rest.set(cellAt(40, 40), total / 2);
    f.rest.set(cellAt(110, 110), total / 2);
    order(44, 44, "grab");
    run(30);
    const gone = (x: number, y: number) =>
      total / 2 - (f.rest.get(cellAt(x, y)) ?? 0);
    expect(gone(40, 40)).toBeGreaterThan(gone(110, 110) * 3);
    // But the others hear the call too.
    expect(gone(110, 110)).toBeGreaterThan(total * 0.01);
    expect(carried(held())).toBeGreaterThan(total * 0.25);
  });

  test("the cursor moves away: the share is set, and those absorbed follow", () => {
    order(40, 40, "grab");
    run(50);
    order(100, 90, "aim");
    run(1);
    const share = carried(held());
    expect(held()!.pull!.phase).toBe(PullPhase.Aim);
    run(60);
    expect(carried(held())).toBeCloseTo(share, 0);
    expect(near(100, 90, 2)).toBeGreaterThan(share * 0.99);
    // Held, they stay in hand.
    expect(field.field(me).stay.size).toBe(0);
  });

  test("let go, they run to the spot and stay there until H", () => {
    order(40, 40, "grab");
    run(50);
    const share = carried(held());
    order(100, 90, "aim");
    run(1);
    // Let go at once: they are still on their way.
    order(100, 90, "drop");
    run(1);
    expect(held()).toBeNull();
    expect(near(100, 90, 1)).toBeLessThan(share * 0.5);
    // 7 cells: there in a couple of seconds.
    run(40);
    const f = field.field(me);
    expect(f.orders.some((o) => o.kind === OrderKind.Pull)).toBe(false);
    expect(near(100, 90, 3)).toBeGreaterThan(share * 0.95);
    run(500);
    expect(near(100, 90, 3)).toBeGreaterThan(share * 0.95);
    game.addExecution(new BorderGarrisonExecution(me, me.troops()));
    run(1000);
    expect(near(100, 90, 1)).toBeLessThan(share * 0.05);
  });

  test("held over a country, the gauge says whom they would face", () => {
    const gauge = () =>
      game
        .executeNextTick()
        [GameUpdateType.ArmyPull].find((u) => u.owner === me.smallID())!.held!;
    order(70, 70, "grab");
    run(40);
    expect(gauge()).toMatchObject({ strike: -1, facing: -1 });
    order(140, 70, "aim");
    run(1);
    const first = gauge();
    const { front } = held()!.pull!;
    const there = crowdForecast(game, me, enemy, front, first.troops)!;
    expect(first.strike).toBe(enemy.smallID());
    expect(first.facing / there.theirs).toBeCloseTo(1, 1);
    expect(first.odds / there.ratio).toBeCloseTo(1, 1);
    // A fort goes up: seen within half a second.
    enemy.buildUnit(UnitType.DefensePost, game.ref(124, 70), {});
    run(FIELD_STEP - 1);
    expect(gauge().odds).toBeLessThan(first.odds * 0.7);
    // Pointed elsewhere, it says so at once.
    order(140, 24, "aim");
    run(1);
    expect(gauge().facing).not.toBe(first.facing);
    // The border they were to cross is gone.
    for (const t of [...enemy.tiles()]) {
      if (game.x(t) < 130) enemy.relinquish(t);
    }
    run(FIELD_STEP - 1);
    expect(gauge()).toMatchObject({ strike: enemy.smallID(), facing: -1 });
  });

  test("let go over a country, exactly those troops attack it", () => {
    order(70, 70, "grab");
    run(40);
    order(140, 70, "aim");
    run(1);
    const share = carried(held());
    expect(held()!.pull!.strike).toBe(enemy.smallID());
    // Held over it, they mass at the front and don't attack yet.
    run(60);
    expect(attacking()).toBe(0);
    expect(near(117, 70, 2)).toBeGreaterThan(share * 0.95);
    const before = me.troops();
    order(140, 70, "drop");
    let peak = 0;
    for (let i = 0; i < 10 && peak === 0; i++) {
      run(1);
      peak = attacking();
    }
    expect(peak).toBeGreaterThan(share * 0.9);
    expect(peak).toBeLessThanOrEqual(share * 1.01);
    expect(me.troops()).toBeLessThan(before - share * 0.85);
    // Nobody else follows them.
    expect(field.field(me).columns).toHaveLength(1);
    expect(field.field(me).columns[0].total()).toBeLessThanOrEqual(
      share * 1.01,
    );
  });

  test("let go over free land, they take it", () => {
    order(70, 100, "grab");
    run(20);
    order(70, 140, "drop");
    run(30);
    expect(me.outgoingAttacks().length).toBe(1);
    expect(me.outgoingAttacks()[0].target().isPlayer()).toBe(false);
  });

  test("over an ally nobody attacks: they stay at the border", () => {
    me.createAllianceRequest(enemy)?.accept();
    expect(me.isFriendly(enemy)).toBe(true);
    order(100, 70, "grab");
    run(20);
    order(140, 70, "aim");
    run(1);
    expect(held()!.pull!.strike).toBe(-1);
    order(140, 70, "drop");
    run(60);
    expect(attacking()).toBe(0);
    expect(Math.abs(field.field(me).total() - me.troops())).toBeLessThan(1);
  });

  test("Esc: they go back to the borders", () => {
    order(70, 70, "grab");
    run(50);
    order(70, 70, "cancel");
    run(1);
    const f = field.field(me);
    expect(held()).toBeNull();
    expect(f.stay.size).toBe(0);
    run(1000);
    expect(near(70, 70, 2)).toBeLessThan(me.troops() * 0.02);
    expect(f.total()).toBeCloseTo(me.troops(), 0);
  });

  test("H cancels G, and a late aim or drop moves nobody", () => {
    order(70, 70, "grab");
    run(50);
    game.addExecution(new BorderGarrisonExecution(me, me.troops()));
    run(1);
    expect(held()).toBeNull();
    order(60, 60, "aim");
    order(60, 60, "drop");
    run(1500);
    expect(near(60, 60, 2)).toBeLessThan(me.troops() * 0.01);
  });

  test("a player who leaves with G held lets go", () => {
    order(70, 70, "grab");
    run(30);
    me.markDisconnected(true);
    run(40);
    expect(field.field(me).orders.some((o) => o.kind === OrderKind.Pull)).toBe(
      false,
    );
  });

  test("land lost under the troops: nobody is lost track of", () => {
    order(100, 70, "grab");
    run(60);
    rect(enemy, 90, 50, 120, 90);
    run(FIELD_STEPS);
    expect(Math.abs(field.field(me).total() - me.troops())).toBeLessThan(1);
    order(100, 70, "drop");
    run(250);
    expect(Math.abs(field.field(me).total() - me.troops())).toBeLessThan(1);
    expect(field.field(me).orders.some((o) => o.kind === OrderKind.Pull)).toBe(
      false,
    );
  });

  test("saved with G held or its troops on the run, the game goes on the same", async () => {
    const same = async (then: (g: Game) => void) => {
      const { restored, bytes, again } = await roundTrip(game, "big_plains");
      expect(diffSnapshots(bytes, again)).toEqual([]);
      for (const g of [game, restored]) {
        then(g);
        for (let i = 0; i < 40; i++) g.executeNextTick();
      }
      expect(Buffer.compare(snapshotGame(game), snapshotGame(restored))).toBe(
        0,
      );
    };
    const give = (x: number, y: number, hold: ArmyHold) => (g: Game) =>
      g.addExecution(
        new ArmyExecution(g.player("me_id"), g.ref(x, y), 0, hold),
      );
    order(70, 70, "grab");
    run(33);
    // Absorbing; then aimed at the enemy; then let go.
    await same(give(140, 70, "aim"));
    expect(held()!.pull!.strike).toBe(enemy.smallID());
    await same(give(140, 70, "drop"));
    expect(attacking()).toBeGreaterThan(0);
    order(40, 40, "grab");
    run(20);
    order(100, 100, "drop");
    run(3);
    // On the run.
    await same(() => {});
    expect(held()).toBeNull();
  });

  test("the client is told every tick, and once when it is over", () => {
    // Enough of them to darken the ground.
    me.addTroops(100 * me.numTilesOwned());
    run(10);
    order(70, 70, "grab");
    const seen: ArmyPullUpdate[] = [];
    const tick = () => {
      const u = game.executeNextTick()[GameUpdateType.ArmyPull];
      seen.push(...u);
    };
    for (let i = 0; i < 20; i++) tick();
    expect(seen.length).toBeGreaterThanOrEqual(19);
    const last = seen[seen.length - 1];
    expect(last.owner).toBe(me.smallID());
    expect(last.held!.phase).toBe(0);
    expect(last.held!.troops / last.held!.total).toBeGreaterThan(0.15);
    expect(last.walking).toBe(true);
    // Over the enemy: who it would attack, and what stands there.
    order(140, 70, "aim");
    tick();
    tick();
    expect(seen[seen.length - 1].held!.strike).toBe(enemy.smallID());
    expect(seen[seen.length - 1].held!.facing).toBeGreaterThan(0);
    order(100, 70, "aim");
    tick();
    order(100, 70, "drop");
    seen.length = 0;
    for (let i = 0; i < 60; i++) tick();
    const landed = seen.flatMap((u) => u.landed);
    expect(landed[0]).toBe(game.ref(100, 70));
    expect(landed[1]).toBeGreaterThan(0);
    expect(seen.filter((u) => u.done)).toHaveLength(1);
    expect(seen[seen.length - 1].done).toBe(true);
    expect(seen[seen.length - 1].walking).toBe(false);
  });

  test("few troops on a vast land still make a crowd, dark under the cursor", () => {
    order(70, 70, "grab");
    let dark = 0;
    for (let i = 0; i < 50; i++) {
      const u = game.executeNextTick()[GameUpdateType.ArmyField];
      for (const { owners, cells, values, walkers } of u ?? []) {
        cells.forEach((c, k) => {
          if (owners[k] === me.smallID() && c === cellAt(70, 70)) {
            dark = values[k];
          }
        });
        // Those who are there are no walkers any more.
        for (let k = 0; k < walkers.length; k += WALKER_FIELDS) {
          expect(walkers[k + 6]).toBeGreaterThan(0);
        }
      }
    }
    // As many of them a tile as the least there is, not three times the few
    // of the whole country.
    expect(me.troops() / me.numTilesOwned()).toBeLessThan(POOL_LEAST / 100);
    expect(near(70, 70, 1)).toBeGreaterThan(carried(held()) * 0.6);
    expect(dark).toBeGreaterThan(60);
  });

  test("told: those who are there, and those on their way, are all of them", () => {
    order(70, 70, "grab");
    for (let i = 0; i < 60; i++) {
      const u = game.executeNextTick();
      const told = u[GameUpdateType.ArmyPull]?.[0]?.held;
      const f = u[GameUpdateType.ArmyField]?.[0];
      if (told === undefined || told === null || f === undefined) continue;
      let walk = 0;
      for (let k = 0; k < f.walkers.length; k += WALKER_FIELDS) {
        walk += f.walkers[k + 5];
      }
      const all = carried(held());
      expect(Math.abs(told.troops - all)).toBeLessThan(2);
      // Drawn walking: those not in the crowd yet, all of them, no one else.
      expect(Math.abs(told.here + walk - all)).toBeLessThan(all * 0.01 + 20);
    }
    expect(near(70, 70, 1)).toBeGreaterThan(0);
  });

  test("the arrived troops make a pool that grows with them", () => {
    const width = () => {
      let r = 0;
      for (const c of held()!.carried.keys()) {
        if (held()!.next.has(c)) continue;
        r = Math.max(r, Math.abs(field.cellX(c) - field.cellX(cellAt(70, 70))));
      }
      return r * CELL;
    };
    order(70, 70, "grab");
    run(15);
    const small = width();
    run(120);
    expect(width()).toBeGreaterThan(small);
    // Densest in the middle.
    const o = held()!;
    expect(o.carried.get(cellAt(70, 70))!).toBeGreaterThan(
      o.carried.get(cellAt(70 + CELL, 70))!,
    );
  });
});

/**
 * By land or by sea: at the strait of Gibraltar on the world test map, me on
 * Spain's tip, the enemy on all the land behind and right across the water.
 */
describe("key G: what letting go over somebody else's land does", () => {
  let world: Game;
  let tip: TileRef;
  let across: TileRef;
  let deep: TileRef;

  /** Land tiles within `radius` steps over land of `start`, nearest first. */
  const around = (start: TileRef, radius: number): TileRef[] => {
    const seen = new Map<TileRef, number>([[start, 0]]);
    const out = [start];
    for (let i = 0; i < out.length; i++) {
      const d = seen.get(out[i])!;
      if (d >= radius) continue;
      for (const n of world.neighbors(out[i])) {
        if (!world.isLand(n) || seen.has(n)) continue;
        seen.set(n, d + 1);
        out.push(n);
      }
    }
    return out;
  };

  beforeAll(async () => {
    world = await setup(
      "world",
      { infiniteGold: true, instantBuild: true },
      [
        new PlayerInfo("me", PlayerType.Human, null, "me_id"),
        new PlayerInfo("enemy", PlayerType.Human, null, "enemy_id"),
      ],
      undefined,
      UseRealAttackLogic,
    );
    const p = world.player("me_id");
    const other = world.player("enemy_id");
    let found: TileRef | null = null;
    for (let x = 895; x < 910 && found === null; x++) {
      for (let y = 280; y < 292 && found === null; y++) {
        const wet = (n: number) => !world.isLand(world.ref(x, y + n));
        if (!wet(0) && wet(1) && wet(2) && !wet(3)) found = world.ref(x, y);
      }
    }
    expect(found).not.toBeNull();
    tip = found!;
    across = world.ref(world.x(tip), world.y(tip) + 3);
    const spain = around(tip, 140);
    expect(spain.includes(across)).toBe(false);
    const mine = new Set(around(tip, 40));
    for (const t of mine) p.conquer(t);
    for (const t of spain) if (!mine.has(t)) other.conquer(t);
    for (const t of around(across, 30)) other.conquer(t);
    p.setSpawnTile(tip);
    other.setSpawnTile(across);
    // Further than the walk that proves two lands touch.
    deep = spain[spain.length - 1];
    p.addTroops(100_000);
    other.addTroops(20_000);
    world.addExecution(new ArmyFieldExecution());
    for (let i = 0; i < 20; i++) world.executeNextTick();
  });

  const aimed = (tile: TileRef): FieldOrder => {
    const p = world.player("me_id");
    world.addExecution(new ArmyExecution(p, tip, 0, "grab"));
    for (let i = 0; i < 10; i++) world.executeNextTick();
    world.addExecution(new ArmyExecution(p, tile, 0, "aim"));
    world.executeNextTick();
    world.executeNextTick();
    const af = armyField(world)!;
    const o = af.pull.held(af.field(p))!;
    world.addExecution(new ArmyExecution(p, tile, 0, "cancel"));
    world.executeNextTick();
    return o;
  };

  test("deep in a neighbour's country: the land front nearest to it", () => {
    const o = aimed(deep);
    expect(o.pull!.strike).toBe(world.player("enemy_id").smallID());
    expect(o.embark).toBe(-1);
  });

  test("the same country's land right across the water: boats", () => {
    const o = aimed(across);
    expect(o.pull!.strike).toBe(-1);
    expect(o.embark).toBe(across);
  });
});

/** A field step of every player. */
const FIELD_STEPS = 10;
