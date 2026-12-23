import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  MessageType,
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  GameUpdateType,
  WALKER_FIELDS,
} from "@sovnation/engine-api/game/GameUpdates";
import { GameMapType } from "@sovnation/engine-api/game/Maps.gen";
import type { ArmyHold } from "@sovnation/engine-api/Schemas";
import type { NukeMagnitude } from "@sovnation/engine-lib/configuration/Config";
import { MARCH_SPEED } from "@sovnation/engine-lib/game/Balance";
import { CLIMATE_CELL } from "@sovnation/engine-lib/game/ClimateCells";
import {
  FLOOD_RANKS,
  Monsoon,
  riversOf,
} from "@sovnation/engine-lib/game/Rivers";
import {
  type ActiveWorldEvent,
  ClosedBy,
  eventCentre,
  FLOOD_RANK,
  scaledRadius,
  WORLD_EVENT_WARNING_TICKS,
  WORLD_EVENTS,
  WorldEventKind,
  worldEventArmySpeed,
} from "@sovnation/engine-lib/game/WorldEvents";
import { EngineConfig } from "@sovnation/engine/configuration/EngineConfig";
import { ArmyExecution } from "@sovnation/engine/execution/ArmyExecution";
import { ArmyFieldExecution } from "@sovnation/engine/execution/ArmyFieldExecution";
import { AttackExecution } from "@sovnation/engine/execution/AttackExecution";
import { NukeExecution } from "@sovnation/engine/execution/NukeExecution";
import { bombImpact, noToll } from "@sovnation/engine/execution/strike/Strike";
import { WorldEventsExecution } from "@sovnation/engine/execution/WorldEventsExecution";
import {
  type ArmyField,
  armyField,
  CELL,
  FIELD_STEP,
  OrderKind,
} from "@sovnation/engine/game/ArmyField";
import { BLAST_MARGIN, BLAST_TICKS } from "@sovnation/engine/game/ArmyPerils";
import type { Game, Player } from "@sovnation/engine/game/Game";
import { worldEvents } from "@sovnation/engine/game/WorldEventState";
import { beforeEach, describe, expect, test } from "vitest";
import { setup } from "./util/Setup";
import { expectSnapshotRoundTrip } from "./util/Snapshot";
import { UseRealAttackLogic } from "./util/TestConfig";
import {
  MONSOON,
  resumed,
  setupSeasons,
  SUMMER,
  tileNear,
  turnTo,
} from "./util/Winter";

/**
 * SovNation: what soldiers do of their own when something happens around them
 * (ArmyPerils): a bomb, a flood, a fire, a storm. All of it is the engine's:
 * where they are here is where the map shows them.
 */
let game: Game;
let me: Player;
let enemy: Player;
let field: ArmyField;

const ME = new PlayerInfo("me", PlayerType.Human, null, "me_id");
const ENEMY = new PlayerInfo("enemy", PlayerType.Human, null, "enemy_id");

/** The real blasts, over the plains. */
class RealBombs extends UseRealAttackLogic {
  nukeMagnitudes(type: UnitType): NukeMagnitude {
    return EngineConfig.prototype.nukeMagnitudes.call(this, type);
  }
}
const ATOM = EngineConfig.prototype.nukeMagnitudes.call(
  { _gameConfig: {} },
  UnitType.AtomBomb,
);

function rect(p: Player, x0: number, y0: number, x1: number, y1: number) {
  for (let x = x0; x < x1; x++) {
    for (let y = y0; y < y1; y++) p.conquer(game.ref(x, y));
  }
}

function run(ticks: number): void {
  for (let i = 0; i < ticks; i++) game.executeNextTick();
}

const cellAt = (x: number, y: number) => field.cellOf(game.ref(x, y));

/** Every soldier of `p` by cell: guard, walkers, attacks. */
function soldiers(p: Player = me): Map<number, number> {
  const f = field.field(p);
  const out = new Map<number, number>();
  const add = (cells: ReadonlyMap<number, number>) =>
    cells.forEach((m, c) => out.set(c, (out.get(c) ?? 0) + m));
  add(new Map(f.rest));
  for (const o of f.orders) add(o.carried);
  for (const col of f.columns) {
    add(col.carried);
    add(col.arrived);
  }
  return out;
}

const sum = (cells: ReadonlyMap<number, number>) =>
  [...cells.values()].reduce((a, b) => a + b, 0);

/** How many of `p` are in the cells that `where` accepts. */
function count(where: (c: number) => boolean, p: Player = me): number {
  let n = 0;
  soldiers(p).forEach((m, c) => (n += where(c) ? m : 0));
  return n;
}

/** Whether the middle of a cell is that near a tile. */
const within = (tile: TileRef, reach: number) => (c: number) =>
  game.euclideanDistSquared(field.cellCentre(c), tile) <= reach * reach;

/** Everyone of `p` at rest there, and nobody else. */
function park(p: Player, at: readonly [x: number, y: number][]): void {
  const f = field.field(p);
  const total = p.troops();
  f.orders = [];
  f.rest.clear();
  for (const [x, y] of at) f.rest.set(cellAt(x, y), total / at.length);
}

/** Everyone of `p` posted there by hand (G): the guard leaves them alone. */
function post(p: Player, x: number, y: number): void {
  park(p, [[x, y]]);
  field.field(p).stay.set(cellAt(x, y), p.troops());
}

/** `p` sends `n` to (x, y). */
function send(p: Player, tile: TileRef, n: number): void {
  game.addExecution(new ArmyExecution(p, tile, n));
}

function begin(kind: WorldEventKind, tile: TileRef, to?: TileRef) {
  const now = game.ticks();
  const { radius, seconds } = WORLD_EVENTS[kind];
  const e: ActiveWorldEvent = {
    id: 1000 + kind,
    kind,
    region: 0,
    tile,
    ...(to === undefined ? {} : { to }),
    radius: Math.min(radius, 30),
    warnAt: now,
    startAt: now + WORLD_EVENT_WARNING_TICKS,
    endAt: now + WORLD_EVENT_WARNING_TICKS + seconds * 10,
  };
  worldEvents(game).push(e);
  return e;
}

/** The event is over. */
function end(e: ActiveWorldEvent): void {
  const events = worldEvents(game);
  events.splice(events.indexOf(e), 1);
}

/** The bomb falls on (x, y) at the end of this: the tick it explodes. */
function bomb(x: number, y: number) {
  const dst = game.ref(x, y);
  game.addExecution(
    new NukeExecution(
      UnitType.AtomBomb,
      enemy,
      dst,
      game.ref(190, 190),
      50,
      0,
      true,
      true,
    ),
  );
  for (let i = 0; i < 50; i++) {
    const flying = game.units(UnitType.AtomBomb).length > 0;
    const updates = game.executeNextTick();
    if (flying && game.units(UnitType.AtomBomb).length === 0) return updates;
  }
  throw new Error("no explosion");
}

/** On the plains: "me" holds x, y in [20, 120), "enemy" the strip beside. */
async function plains(): Promise<void> {
  game = await setup(
    "big_plains",
    {
      gameMap: GameMapType.World4000,
      infiniteGold: true,
      instantBuild: true,
    },
    [ME, ENEMY],
    undefined,
    RealBombs,
  );
  me = game.player("me_id");
  enemy = game.player("enemy_id");
  rect(me, 20, 20, 120, 120);
  me.setSpawnTile(game.ref(28, 28));
  rect(enemy, 120, 20, 160, 120);
  enemy.setSpawnTile(game.ref(150, 70));
  enemy.addTroops(500_000);
  me.addTroops(1_000_000);
  game.addExecution(new ArmyFieldExecution(), new WorldEventsExecution(7));
  run(20);
  field = armyField(game)!;
}

describe("a bomb", () => {
  beforeEach(plains);

  test("kills those under it in the tick it explodes, and nobody elsewhere", () => {
    // On guard under it, and as many far away.
    park(me, [
      [68, 68],
      [28, 28],
    ]);
    const before = me.troops();
    const detonation = bomb(68, 68);
    const here = within(game.ref(68, 68), ATOM.inner);
    expect(count(here)).toBe(0);
    expect(count(within(game.ref(28, 28), 20))).toBeCloseTo(before / 2, -1);
    expect(me.troops()).toBeCloseTo(before / 2, -1);
    expect(sum(soldiers())).toBeCloseTo(me.troops(), 0);
    // The player is told, and the map at the next tick.
    const next = game.executeNextTick();
    const told = next[GameUpdateType.ArmyField].flatMap((u) =>
      u.cells.map((c, i) => [u.owners[i], c, u.values[i]]),
    );
    expect(told).toContainEqual([me.smallID(), cellAt(68, 68), 0]);
    const message = detonation[GameUpdateType.DisplayEvent].find(
      (m) =>
        m.message === "events_display.bomb_suffered" &&
        m.playerID === me.smallID(),
    );
    expect(message?.params?.lost).toBeCloseTo(before - me.troops(), 0);
  });

  test("kills those on the march, those of G and those at the front alike", () => {
    // A third walks through, a third is posted, a third attacks from there.
    const third = me.troops() / 3;
    post(me, 108, 68);
    const f = field.field(me);
    f.stay.set(cellAt(108, 68), third);
    game.addExecution(
      new AttackExecution(third, me, enemy.id(), null, true, game.ref(121, 68)),
    );
    send(me, game.ref(28, 68), third);
    run(6);
    expect(f.columns.length).toBeGreaterThan(0);
    expect(f.orders.length).toBeGreaterThan(0);
    const under = within(game.ref(108, 68), ATOM.inner - CELL);
    expect(count(under)).toBeGreaterThan(100_000);
    bomb(108, 68);
    expect(count(under)).toBe(0);
    // The attack counts those left of it, and no one it lost.
    const attacking = f.columns.reduce((s, col) => s + col.total(), 0);
    const counted = me.outgoingAttacks().reduce((s, a) => s + a.troops(), 0);
    expect(counted).toBeCloseTo(attacking, 3);
    expect(sum(soldiers())).toBeCloseTo(me.troops() + attacking, 0);
  });

  test("takes only those held by G who stand under it", () => {
    park(me, [[68, 68]]);
    const hold = (x: number, y: number, h: ArmyHold) =>
      game.addExecution(new ArmyExecution(me, game.ref(x, y), 0, h));
    hold(68, 68, "grab");
    run(10);
    const f = field.field(me);
    const held = field.pull.held(f)!;
    expect(sum(held.carried)).toBeGreaterThan(50_000);
    bomb(68, 68);
    expect(count(within(game.ref(68, 68), ATOM.inner))).toBe(0);
    expect(sum(soldiers())).toBeCloseTo(me.troops(), 0);
  });

  test("of a plane hits who walks there as well as who stands there", () => {
    park(me, [
      [68, 68],
      [28, 28],
    ]);
    const f = field.field(me);
    const [here, far] = [cellAt(68, 68), cellAt(28, 28)];
    const half = f.rest.get(here)!;
    f.rest.set(here, half / 2);
    const walkers = new Map([[here, half / 2]]);
    const target = game.ref(68, 28);
    field.addOrder(
      f,
      field.newOrder(OrderKind.Move, target, [cellAt(68, 28)], false, walkers),
    );
    const before = me.troops();
    const toll = noToll();
    bombImpact(game, enemy, game.ref(68, 68), null, toll);
    expect(toll.troops).toBeGreaterThan(1000);
    expect(before - me.troops()).toBeCloseTo(toll.troops, -1);
    // The same share of both; those who are elsewhere never notice.
    expect(f.rest.get(here)).toBeLessThan(half / 2 - 100);
    expect(walkers.get(here)).toBeCloseTo(f.rest.get(here)!, 5);
    expect(f.rest.get(far)).toBe(half);
  });

  test("scatters those just around, who then come back to their posts", () => {
    const at = game.ref(110, 64);
    const ring = (c: number) =>
      within(at, ATOM.outer + BLAST_MARGIN)(c) &&
      !within(at, ATOM.outer + CELL / 2)(c);
    const before = count(ring);
    expect(before).toBeGreaterThan(1000);
    bomb(110, 64);
    const dead = me.troops();
    run(30);
    // Nobody stands around it while it burns, and nobody more died.
    expect(count(ring)).toBeLessThan(before * 0.02);
    expect(me.troops()).toBe(dead);
    run(BLAST_TICKS + 400);
    expect(count(ring)).toBeGreaterThan(before * 0.5);
    expect(sum(soldiers())).toBeCloseTo(me.troops(), 0);
  });

  test("beside a front only holds the attack up for a moment", () => {
    const f = field.field(me);
    game.addExecution(
      new AttackExecution(
        me.troops() / 4,
        me,
        enemy.id(),
        null,
        true,
        game.ref(121, 68),
      ),
    );
    run(5);
    const [col] = f.columns;
    const ring = within(game.ref(159, 68), ATOM.outer + BLAST_MARGIN);
    expect(count(ring)).toBeGreaterThan(10_000);
    bomb(159, 68);
    run(15);
    // They have run from it, and are still an attack.
    expect(count(ring)).toBeLessThan(1);
    expect(col.total()).toBeGreaterThan(10_000);
    run(BLAST_TICKS);
    expect(me.outgoingAttacks()).toHaveLength(1);
    // Back where they were, or at the border beside where nothing burnt.
    const by = cellAt(118, 68);
    const back = [...col.arrived].filter(([c]) => field.cheb(c, by) <= 6);
    expect(sum(new Map(back))).toBeGreaterThan(col.total() / 2);
  });

  test("those whom a hand posted beside it are back at their post after", () => {
    // Just out of the blast, on its burning edge.
    post(me, 108, 28);
    const n = me.troops();
    bomb(108, 72);
    run(15);
    const f = field.field(me);
    expect(count((c) => c === cellAt(108, 28))).toBeLessThan(1);
    expect(sum(new Map([...f.posts].map(([c, p]) => [c, p.soldiers])))).toBe(n);
    run(BLAST_TICKS + 60);
    expect(f.posts.size).toBe(0);
    // As G puts them: on that cell and those that touch it.
    const back = (c: number) => field.cheb(c, cellAt(108, 28)) <= 1;
    expect(count(back)).toBeCloseTo(n, 0);
    let posted = 0;
    f.stay.forEach((m) => {
      expect(m).toBeGreaterThan(0);
      posted += m;
    });
    expect(posted).toBeCloseTo(n, 0);
    expect(me.troops()).toBe(n);
  });

  test("a game saved while it burns goes on the same", async () => {
    post(me, 108, 28);
    send(me, game.ref(28, 100), me.troops() / 2);
    bomb(108, 72);
    run(8);
    expect(field.field(me).posts.size).toBeGreaterThan(0);
    await expectSnapshotRoundTrip(game, "big_plains", BLAST_TICKS + 60);
  });
});

/** The walkers the map is told of in one tick: cell, next cell, pace. */
function walkers(updates: ReturnType<Game["executeNextTick"]>) {
  const out: { cell: number; next: number; pace: number }[] = [];
  for (const { walkers: w } of updates[GameUpdateType.ArmyField]) {
    for (let i = 0; i < w.length; i += WALKER_FIELDS) {
      out.push({ cell: w[i + 2], next: w[i + 3], pace: w[i + 6] });
    }
  }
  return out;
}

describe("a fire", () => {
  const AT = [68, 68] as const;

  beforeEach(plains);

  test("finds nobody there: they leave when it is announced, and come back", () => {
    // Half of them the guard's, half posted by hand.
    park(me, [[...AT]]);
    const f = field.field(me);
    f.stay.set(cellAt(...AT), me.troops() / 2);
    const n = me.troops();
    const e = begin(WorldEventKind.ForestFire, game.ref(...AT));
    const inside = within(e.tile, e.radius);
    while (game.ticks() < e.startAt) game.executeNextTick();
    expect(count(inside)).toBeLessThan(1);
    run(200);
    expect(count(inside)).toBeLessThan(1);
    expect(me.troops()).toBe(n);
    end(e);
    run(120);
    const post = (c: number) => field.cheb(c, cellAt(...AT)) <= 1;
    expect(count(post)).toBeCloseTo(n / 2, 0);
  });

  test("is left at once, wherever else the guard is on its way to", () => {
    // Two lands with the enemy's between them; the guard walks in the other.
    rect(enemy, 60, 20, 76, 120);
    run(1);
    park(me, [[100, 68]]);
    const f = field.field(me);
    f.rest.set(cellAt(100, 68), me.troops() - 1000);
    field.addOrder(
      f,
      field.newOrder(
        OrderKind.Line,
        game.ref(28, 28),
        [cellAt(28, 28)],
        false,
        new Map([[cellAt(52, 108), 1000]]),
      ),
    );
    const e = begin(WorldEventKind.ForestFire, game.ref(100, 68));
    run(20);
    expect(count(within(e.tile, e.radius))).toBeLessThan(1);
  });

  test("is gone round by those on the march", () => {
    park(me, [[28, 68]]);
    const e = begin(WorldEventKind.ForestFire, game.ref(...AT));
    const inside = within(e.tile, e.radius);
    run(1);
    send(me, game.ref(112, 68), me.troops());
    for (let i = 0; i < 200; i++) {
      run(1);
      expect(count(inside)).toBe(0);
    }
    expect(game.ticks()).toBeLessThan(e.endAt);
    expect(count((c) => field.cheb(c, cellAt(112, 68)) <= 2)).toBeGreaterThan(
      me.troops() * 0.8,
    );
  });

  test("stops those who have no way round, until it is over", () => {
    // Only a strip two cells wide leads there.
    rect(enemy, 40, 20, 100, 64);
    rect(enemy, 40, 80, 100, 120);
    run(1);
    post(me, 28, 68);
    const n = me.troops();
    const e = begin(WorldEventKind.ForestFire, game.ref(...AT));
    run(1);
    send(me, game.ref(112, 68), n);
    run(200);
    const inside = within(e.tile, e.radius);
    const there = (c: number) => field.cheb(c, cellAt(112, 68)) <= 3;
    expect(count(inside)).toBe(0);
    expect(count(there)).toBe(0);
    // They stand before it, and the map says so.
    const told = [];
    for (let i = 0; i < FIELD_STEP; i++) {
      told.push(...walkers(game.executeNextTick()));
    }
    const waiting = told.filter((w) => inside(w.next));
    expect(waiting.length).toBeGreaterThan(0);
    expect(waiting.every((w) => w.pace === 0 && !inside(w.cell))).toBe(true);
    expect(me.troops()).toBe(n);
    end(e);
    run(150);
    expect(count(there)).toBeGreaterThan(n * 0.9);
  });

  test("holds up an attack that has to cross it, without calling it off", () => {
    rect(enemy, 40, 20, 100, 64);
    rect(enemy, 40, 80, 100, 120);
    run(1);
    // Everyone is at the far end of the strip from the front.
    post(me, 28, 68);
    const f = field.field(me);
    const n = me.troops() / 2;
    const e = begin(WorldEventKind.ForestFire, game.ref(...AT));
    const inside = within(e.tile, e.radius);
    run(1);
    game.addExecution(
      new AttackExecution(n, me, enemy.id(), null, true, game.ref(121, 68)),
    );
    run(150);
    const [col] = f.columns;
    expect(col.atFront()).toBe(0);
    expect(col.coming()).toBeCloseTo(n, 0);
    expect(count(inside)).toBe(0);
    end(e);
    run(60);
    expect(me.outgoingAttacks()).toHaveLength(1);
    expect(col.atFront()).toBeGreaterThan(n * 0.5);
  });

  test("keeps those G calls out of it", () => {
    const e = begin(WorldEventKind.ForestFire, game.ref(...AT));
    const inside = within(e.tile, e.radius);
    run(20);
    // The cursor is in the middle of it, then beyond.
    const hold = (x: number, y: number, h: ArmyHold) =>
      game.addExecution(new ArmyExecution(me, game.ref(x, y), 0, h));
    hold(...AT, "grab");
    for (let i = 0; i < 80; i++) {
      run(1);
      expect(count(inside)).toBeLessThan(1);
    }
    const f = field.field(me);
    const held = () => field.pull.held(f)!;
    const called = sum(held().carried);
    expect(called).toBeGreaterThan(me.troops() / 4);
    const beside = [...held().carried].filter(([c]) =>
      field.cellsBeside(c).some(inside),
    );
    expect(sum(new Map(beside))).toBeGreaterThan(called / 4);
    hold(112, 68, "aim");
    for (let i = 0; i < 80; i++) {
      run(1);
      expect(count(inside)).toBeLessThan(1);
    }
    const there = (c: number) => field.cheb(c, cellAt(112, 68)) <= 4;
    expect(
      sum(new Map([...held().carried].filter(([c]) => there(c)))),
    ).toBeGreaterThan(called / 2);
  });

  test("leaves those G posts meanwhile at their new post", () => {
    post(me, 100, 68);
    const e = begin(WorldEventKind.ForestFire, game.ref(100, 68));
    run(60);
    const f = field.field(me);
    // G takes everyone from where they wait to a place right beside.
    const [{ at }] = f.posts.values();
    const to = field.cellCentre(at - 2);
    const hold = (h: ArmyHold) =>
      game.addExecution(new ArmyExecution(me, to, 0, h));
    hold("grab");
    run(130);
    hold("drop");
    run(30);
    const there = count((c) => f.stay.has(c));
    expect(there).toBeCloseTo(me.troops(), 0);
    end(e);
    run(150);
    expect(count((c) => field.cheb(c, at - 2) <= 3)).toBeCloseTo(there, 0);
  });

  test("stops nobody of a country that has no other land", () => {
    rect(enemy, 60, 20, 120, 120);
    rect(enemy, 20, 60, 60, 120);
    run(1);
    post(me, 28, 28);
    const e = begin(WorldEventKind.ForestFire, game.ref(40, 40));
    e.radius = 40;
    run(1);
    expect(field.field(me).threat.out.size).toBe(0);
    send(me, game.ref(52, 52), me.troops());
    run(40);
    // They have all left for where they are sent.
    expect(count((c) => field.cheb(c, cellAt(28, 28)) <= 1)).toBe(0);
  });

  test("keeps the guard's line and new soldiers behind it", () => {
    // On the border with the enemy.
    const e = begin(WorldEventKind.ForestFire, game.ref(112, 68));
    const inside = within(e.tile, e.radius);
    run(60);
    me.addTroops(400_000);
    run(100);
    expect(count(inside)).toBeLessThan(1);
    const f = field.field(me);
    const beside = (c: number) =>
      !inside(c) &&
      field.cellsBeside(c).some((n) => inside(n) && f.land.has(n));
    expect(count(beside)).toBeGreaterThan(10_000);
    end(e);
    run(400);
    expect(count(inside)).toBeGreaterThan(10_000);
  });

  test("moves the soldiers of a tribe out, and back", () => {
    rect(enemy, 20, 20, 120, 120);
    const tribe = game.addPlayer(
      new PlayerInfo("tribe", PlayerType.Bot, null, "tribe_id"),
    );
    rect(tribe, 20, 20, 120, 120);
    tribe.addTroops(100_000);
    run(10);
    const e = begin(WorldEventKind.ForestFire, game.ref(112, 68));
    const inside = within(e.tile, e.radius);
    const before = count(inside, tribe);
    expect(before).toBeGreaterThan(1000);
    run(WORLD_EVENT_WARNING_TICKS);
    expect(count(inside, tribe)).toBeLessThan(1);
    end(e);
    run(120);
    expect(count(inside, tribe)).toBeGreaterThan(before * 0.9);
  });

  test("a game saved during it goes on the same", async () => {
    post(me, ...AT);
    begin(WorldEventKind.ForestFire, game.ref(...AT));
    run(6);
    send(me, game.ref(28, 100), me.troops() / 2);
    run(2);
    const f = field.field(me);
    expect(f.posts.size).toBe(1);
    expect(f.orders.length).toBeGreaterThan(0);
    await expectSnapshotRoundTrip(game, "big_plains", 100, (g, tick) => {
      if (tick === 60) worldEvents(g).length = 0;
    });
  });
});

describe("a sandstorm", () => {
  beforeEach(plains);

  test("slows them as much as the map is told, and nothing more", () => {
    const e = begin(WorldEventKind.Sandstorm, game.ref(60, 68));
    while (game.ticks() <= e.startAt) run(1);
    const [a, b] = [cellAt(60, 68), cellAt(68, 68)];
    const pace = field.paceOf(a, b);
    const speed = worldEventArmySpeed(
      game.map(),
      worldEvents(game),
      field.cellCentre(b),
      game.ticks(),
    );
    expect(speed).toBe(WORLD_EVENTS[WorldEventKind.Sandstorm].armySpeed);
    const clear = field.paceOf(cellAt(100, 68), cellAt(108, 68));
    expect(pace).toBeCloseTo(clear * speed, 5);
    // Nobody leaves it, and they cross it at that pace.
    post(me, 44, 68);
    const n = me.troops();
    send(me, game.ref(84, 68), n);
    const from = game.ticks();
    while (count((c) => field.cellX(c) >= 10) < n * 0.5) run(1);
    const crossing = (5 * CELL) / (game.ticks() - from);
    expect(crossing).toBeGreaterThan(pace * 0.7);
    expect(crossing).toBeLessThan(pace * 1.1);
    expect(me.troops()).toBe(n);
  });
});

/** On the real Earth, half size: "me" holds what land lies within `reach` of
 *  a place. */
async function earth(
  lon: number,
  lat: number,
  reach: number,
  minute = SUMMER,
): Promise<TileRef> {
  game = await setupSeasons([ME, ENEMY], minute);
  me = game.player("me_id");
  enemy = game.player("enemy_id");
  const at = tileNear(game, lon, lat, (t) => game.isLand(t));
  const x0 = game.x(at);
  const y0 = game.y(at);
  for (let y = y0 - reach; y <= y0 + reach; y++) {
    for (let x = x0 - reach; x <= x0 + reach; x++) {
      const t = game.ref(x, y);
      if (game.isLand(t) && !game.isImpassable(t)) me.conquer(t);
    }
  }
  me.addTroops(1_000_000);
  game.addExecution(new ArmyFieldExecution());
  run(20);
  field = armyField(game)!;
  return at;
}

/** The cells of "me" most of whose land a flood up to that rank covers, that of
 *  the monsoon or any other. */
function banks(rank: number, monsoon = Monsoon.None): number[] {
  const rivers = riversOf(game.map());
  return [...field.field(me).land.keys()].filter((c) => {
    let wet = 0;
    let dry = 0;
    for (let y = 0; y < CELL; y += CLIMATE_CELL) {
      for (let x = 0; x < CELL; x += CLIMATE_CELL) {
        const t = game.ref(
          field.cellX(c) * CELL + x,
          field.cellY(c) * CELL + y,
        );
        const at = rivers.cellOf(t);
        const rises = monsoon === 0 || rivers.monsoon(at) === monsoon;
        const r = rises ? rivers.rank(at) : 0;
        if (r > 0 && r <= rank) wet++;
        else if (!rivers.isRiver(at)) dry++;
      }
    }
    return wet > dry;
  });
}

const GANGES = [82, 25.5] as const;
const MISSISSIPPI = [-91, 34.5] as const;

describe("a flood", () => {
  /** As many soldiers posted by hand (G) on each of these cells: the guard
   *  neither takes them away nor calls them back. */
  function stand(cells: readonly number[]): void {
    const f = field.field(me);
    f.orders = [];
    f.rest.clear();
    for (const c of cells) {
      f.rest.set(c, me.troops() / cells.length);
      f.stay.set(c, me.troops() / cells.length);
    }
  }

  test("finds nobody on the banks, only the banks are left", async () => {
    const at = await earth(...MISSISSIPPI, 48);
    const e = begin(WorldEventKind.Flood, at);
    const near = within(at, e.radius);
    const wet = banks(FLOOD_RANK).filter(near);
    const dry = [...field.field(me).land.keys()].filter(
      (c) => near(c) && !wet.includes(c),
    );
    expect(wet.length).toBeGreaterThan(5);
    stand([...wet, ...dry]);
    const n = me.troops();
    const before = count((c) => dry.includes(c));
    while (game.ticks() < e.startAt) run(1);
    expect(count((c) => wet.includes(c))).toBeLessThan(1);
    expect(count((c) => dry.includes(c))).toBeGreaterThan(before * 1.1);
    expect(me.troops()).toBe(n);
  });

  test("doesn't drive off those who came by boat, who alone cross it", async () => {
    const at = await earth(...MISSISSIPPI, 48);
    const [x0, y0] = [game.x(at), game.y(at)];
    const rivers = riversOf(game.map());
    // The enemy holds the other side of the river.
    for (let y = y0 - 40; y <= y0 + 40; y++) {
      const row = Array.from({ length: 89 }, (_, i) =>
        game.ref(x0 - 40 + i, y),
      );
      const river = row.findIndex(
        (t) => !game.isLand(t) && rivers.isRiver(rivers.cellOf(t)),
      );
      for (const t of row.slice(river < 0 ? 40 : river)) {
        if (game.isLand(t) && !game.isImpassable(t)) enemy.conquer(t);
      }
    }
    enemy.addTroops(200_000);
    const e = begin(WorldEventKind.Flood, at);
    e.startAt = e.warnAt;
    run(30);
    const shore = [...enemy.tiles()].filter(
      (t) =>
        within(at, 22)(field.cellOf(t)) &&
        rivers.rank(rivers.cellOf(t)) > 0 &&
        game.neighbors(t).some((n) => !game.isLand(n)),
    );
    const beach = shore[shore.length >> 1];
    expect(game.closedGround(beach)).toBe(ClosedBy.Flood);
    const n = me.troops() / 4;
    me.removeTroops(n);
    me.conquer(beach);
    game.addExecution(new AttackExecution(n, me, enemy.id(), beach, false));
    const before = me.numTilesOwned();
    for (let i = 0; i < 10; i++) {
      run(10);
      const [landing] = me.outgoingAttacks();
      expect(landing.atFront()).toBeGreaterThan(landing.troops() / 2);
    }
    expect(me.numTilesOwned() - before).toBeGreaterThan(100);
  });

  test("of the monsoon empties its banks as it rises, then they fill again", async () => {
    // The third year, just before it rises.
    await earth(...GANGES, 48, MONSOON - 2);
    const wet = banks(FLOOD_RANKS, Monsoon.Asia);
    expect(wet.length).toBeGreaterThan(10);
    stand(wet);
    const n = me.troops();
    turnTo(game, MONSOON);
    run(1 + WORLD_EVENT_WARNING_TICKS);
    const high = game.config().seasonAt(game.ticks())!.flood[Monsoon.Asia];
    expect(high).toBeGreaterThan(0);
    const under = banks(high, Monsoon.Asia);
    expect(under.length).toBeGreaterThan(5);
    expect(count((c) => under.includes(c))).toBeLessThan(1);
    expect(me.troops()).toBe(n);
    turnTo(game, MONSOON + 5);
    run(120);
    expect(game.config().seasonAt(game.ticks())!.flood[Monsoon.Asia]).toBe(0);
    expect(count((c) => wet.includes(c))).toBeGreaterThan(n * 0.8);
    expect(me.troops()).toBe(n);
  });

  test("of the monsoon: a game saved during it goes on the same", async () => {
    await earth(...GANGES, 48, MONSOON);
    run(7);
    const again = await resumed(game);
    const theirs = armyField(again)!;
    for (let i = 0; i < 60; i++) {
      run(1);
      again.executeNextTick();
      expect(theirs.hash()).toBe(field.hash());
    }
  });

  test("of the monsoon is waded through by those with no way round", async () => {
    // Nobody waits for the end of it: it lasts for months.
    await earth(...GANGES, 48, MONSOON);
    run(WORLD_EVENT_WARNING_TICKS);
    const f = field.field(me);
    const high = game.config().seasonAt(game.ticks())!.flood[Monsoon.Asia];
    const under = banks(high, Monsoon.Asia);
    // Two dry cells in a row, with nothing but banks between them.
    const firm = (c: number) => f.land.has(c) && !under.includes(c);
    const across = (from: number): number[] => {
      let to = from + 1;
      while (under.includes(to) && f.land.get(to)! >= 40) to++;
      return firm(from) && firm(to) && to > from + 2
        ? Array.from({ length: to - from + 1 }, (_, i) => from + i)
        : [];
    };
    const way = [...f.land.keys()].map(across).find((w) => w.length > 0)!;
    for (const t of [...me.tiles()]) {
      if (!way.includes(field.cellOf(t))) enemy.conquer(t);
    }
    const [from, to] = [way[0], way[way.length - 1]];
    const n = me.troops();
    const waded = way.slice(1, -1);
    const pace = field.paceOf(waded[0], waded[1]);
    expect(pace).toBeGreaterThan(0);
    expect(pace).toBeLessThan(MARCH_SPEED / 10 / 2);
    f.orders = [];
    f.rest.clear();
    const all = new Map([[from, n]]);
    const target = field.cellCentre(to);
    field.addOrder(f, field.newOrder(OrderKind.Move, target, [to], false, all));
    let wading = 0;
    for (let i = 0; i < 40; i++) {
      run(1);
      if (count((c) => waded.includes(c)) > n / 2) wading++;
    }
    expect(wading).toBeGreaterThanOrEqual(10);
    expect(count((c) => c === to)).toBeCloseTo(n, 0);
    expect(me.troops()).toBe(n);
  });
});

describe("the eye of a storm", () => {
  const KANSAS = [-98, 38.5] as const;

  /** A hurricane over the middle of "me", which hardly moves. */
  const storm = (at: TileRef) => {
    const e = begin(WorldEventKind.Hurricane, at, at + 1);
    e.startAt = e.warnAt;
    e.radius = 40;
    return e;
  };
  /** The cells it is over in the coming tick (it is looked at once a second). */
  const eye = (e: ActiveWorldEvent) => {
    const now = game.ticks();
    return within(
      eventCentre(game.map(), e, now - (now % 10)),
      scaledRadius(game.map(), WORLD_EVENTS[e.kind].eye!),
    );
  };
  /** One tick, in which nobody walks into it. */
  const tick = (e: ActiveWorldEvent) => {
    const inside = eye(e);
    const before = count(inside);
    const updates = game.executeNextTick();
    expect(count(inside)).toBeLessThan(before + 1);
    return updates;
  };

  test("shelters who stands there, and nobody walks into it", async () => {
    const at = await earth(...KANSAS, 48);
    const west = at - 40;
    const f = field.field(me);
    f.orders = [];
    f.rest.clear();
    // A quarter are caught in it, the others go to the other side.
    const n = me.troops();
    for (const [t, m] of [
      [at, n / 4],
      [west, (3 * n) / 4],
    ]) {
      f.rest.set(field.cellOf(t), m);
      f.stay.set(field.cellOf(t), m);
    }
    const e = storm(at);
    run(1);
    const caught = count(eye(e));
    expect(caught).toBeCloseTo(n / 4, 0);
    send(me, at + 40, n / 2);
    for (let i = 0; i < 100; i++) tick(e);
    expect(count(eye(e))).toBeCloseTo(caught, 0);
    expect(
      count((c) => field.cheb(c, field.cellOf(at + 40)) <= 2),
    ).toBeGreaterThan(n / 6);
    expect(me.troops()).toBe(n);
  });

  test("goes by while those who have no way round wait", async () => {
    const at = await earth(...KANSAS, 48);
    const f = field.field(me);
    // A strip two cells wide.
    const y0 = field.cellY(field.cellOf(at)) * CELL;
    for (const t of [...me.tiles()]) {
      const y = game.y(t);
      if (y < y0 || y >= y0 + 2 * CELL) enemy.conquer(t);
    }
    run(5);
    const n = me.troops();
    f.orders = [];
    f.rest.clear();
    f.rest.set(field.cellOf(at - 40), n);
    f.stay.set(field.cellOf(at - 40), n);
    // It leaves northwards.
    const e = begin(WorldEventKind.Hurricane, at, at - 150 * game.width());
    e.startAt = e.warnAt;
    run(1);
    send(me, at + 40, n);
    const there = (c: number) => field.cheb(c, field.cellOf(at + 40)) <= 3;
    let waited = 0;
    while (game.ticks() < e.endAt && count(there) < n / 2) {
      if (walkers(tick(e)).some((w) => w.pace === 0)) waited++;
    }
    expect(waited).toBeGreaterThan(5);
    expect(game.ticks()).toBeLessThan(e.endAt - 300);
    expect(me.troops()).toBe(n);
  });
});
