/**
 * What the player is told before a click must be what the click then does,
 * and asking must leave the game untouched: players who point at different
 * things still play the same game.
 */
import {
  type ClickForecast,
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { ColumnState } from "@sovnation/engine-api/game/GameUpdates";
import { FRONTS_MOST, POST_WEIGHT } from "@sovnation/engine-lib/game/Balance";
import { verdictOf } from "@sovnation/engine-lib/game/Contact";
import {
  ClosedBy,
  WorldEventKind,
} from "@sovnation/engine-lib/game/WorldEvents";
import { ArmyFieldExecution } from "@sovnation/engine/execution/ArmyFieldExecution";
import { AttackExecution } from "@sovnation/engine/execution/AttackExecution";
import {
  type ArmyField,
  armyField,
  CELL,
} from "@sovnation/engine/game/ArmyField";
import type { Game, Player } from "@sovnation/engine/game/Game";
import {
  clickForecast,
  groundForecast,
} from "@sovnation/engine/game/GroundForecast";
import { snapshotGame } from "@sovnation/engine/snapshot/GameSnapshot";
import { rageAt } from "./util/Events";
import { setup } from "./util/Setup";
import { diffSnapshots, restoreTestGame } from "./util/Snapshot";
import { UseRealAttackLogic } from "./util/TestConfig";
import { declareWar } from "./util/utils";

/** On big plains (200×200, all land): me x ∈ [0,100), the enemy the rest. */
let game: Game;
let me: Player;
let enemy: Player;
let field: ArmyField;

function rect(p: Player, x0: number, y0: number, x1: number, y1: number) {
  for (let x = x0; x < x1; x++) {
    for (let y = y0; y < y1; y++) p.conquer(game.ref(x, y));
  }
}

function run(ticks: number, each?: () => void) {
  for (let i = 0; i < ticks; i++) {
    game.executeNextTick();
    each?.();
  }
}

/** Puts `each` soldiers, and nobody else, on every cell of a column. */
function line(p: Player, x: number, each: number, y0 = 0, y1 = 200) {
  const f = field.field(p);
  f.rest.clear();
  for (let y = y0; y < y1; y += CELL) {
    f.rest.set(field.cellOf(game.ref(x, y)), each);
  }
  f.posture = [...f.rest.keys()];
  f.postureSpread = false;
  const total = [...f.rest.values()].reduce((a, b) => a + b, 0);
  p.addTroops(Math.max(0, total - p.troops()));
  p.removeTroops(Math.max(0, p.troops() - total));
}

const at = (x: number, y = 100) => game.ref(x, y);
const click = (troops: number, tile = at(99)) =>
  game.addExecution(
    new AttackExecution(troops, me, enemy.id(), null, true, tile),
  );
const ask = (troops: number, tile = at(99)): ClickForecast =>
  clickForecast(game, me, enemy.smallID(), tile, troops)!;
const said = (f: ClickForecast) => verdictOf(f.battle!.ratio);
const column = () => me.outgoingAttacks()[0].column()!;
/** What the battle itself counts at its middle place. */
function counted(): number {
  const ratios = column().fights.filter((_, i) => i % 3 === 1);
  ratios.sort((a, b) => a - b);
  return ratios[ratios.length >> 1];
}

async function start(theirs = PlayerType.Bot, mine = PlayerType.Bot) {
  game = await setup(
    "big_plains",
    { infiniteGold: true, instantBuild: true },
    [
      new PlayerInfo("me", mine, null, "me_id"),
      new PlayerInfo("enemy", theirs, null, "enemy_id"),
    ],
    undefined,
    UseRealAttackLogic,
  );
  me = game.player("me_id");
  enemy = game.player("enemy_id");
  rect(me, 0, 0, 100, 200);
  rect(enemy, 100, 0, 200, 200);
  // Nobody is born meanwhile.
  game.config().troopIncreaseRate = () => 0;
  game.addExecution(new ArmyFieldExecution());
  run(20);
  field = armyField(game)!;
}

describe("before a click", () => {
  beforeEach(async () => {
    await start();
  });

  /** `mine` can go where the enemy has `theirs` on each cell of its border. */
  const face = (mine: number, theirs: number) => {
    line(enemy, 104, theirs);
    line(me, 96, mine / 4, 80, 112);
  };

  test("three to one: who goes, against whom, and the line does advance", () => {
    face(600_000, 50_000);
    const f = ask(600_000);
    expect(f).toMatchObject({ joined: 0, seconds: 0, full: false });
    // Four places wide, and the cells beside them.
    expect(f.battle!.theirs).toBe(6 * 50_000);
    expect(f.battle!.post).toBe(false);
    expect(said(f)).toBe(ColumnState.Advances);
    click(600_000);
    run(2);
    expect(column().total() + column().trapped).toBeCloseTo(f.sent, -4);
    while (column().fights.length === 0) run(1);
    expect(counted() / f.battle!.ratio).toBeCloseTo(1, 1);
    const tiles = me.numTilesOwned();
    run(100);
    expect(me.numTilesOwned() - tiles).toBeGreaterThan(32 * 4);
  });

  test("as many: it holds, and it does", () => {
    face(200_000, 50_000);
    const f = ask(200_000);
    expect(said(f)).toBe(ColumnState.Holds);
    click(200_000);
    run(100);
    expect(me.numTilesOwned()).toBe(20_000);
  });

  test("one to two: not a tile", () => {
    face(100_000, 50_000);
    const f = ask(100_000);
    expect(said(f)).toBe(ColumnState.FallsBack);
    click(100_000);
    run(100);
    expect(me.numTilesOwned()).toBe(20_000);
  });

  test("a fort: they count double, and the click that won no longer does", () => {
    face(400_000, 50_000);
    const bare = ask(400_000);
    enemy.buildUnit(UnitType.DefensePost, at(104), {});
    const held = ask(400_000);
    expect(said(bare)).toBe(ColumnState.Advances);
    expect(said(held)).toBe(ColumnState.Holds);
    expect(held.battle!.post).toBe(true);
    // The soldiers are told as they are.
    expect(held.battle!.theirs).toBe(bare.battle!.theirs);
    expect(bare.battle!.ratio / held.battle!.ratio).toBeCloseTo(POST_WEIGHT);
  });

  test("with those already there, on their front", () => {
    face(400_000, 50_000);
    click(200_000);
    run(3);
    const there = column().total();
    const f = ask(100_000, at(99, 108));
    expect(f.joined).toBeCloseTo(there, 0);
    expect(f.sent).toBeCloseTo(100_000, 0);
    click(100_000, at(99, 108));
    run(1);
    expect(me.outgoingAttacks()).toHaveLength(1);
    expect(column().total() / (f.joined + f.sent)).toBeCloseTo(1, 1);
    // Far down the border: a front of its own.
    expect(ask(100_000, at(99, 8)).joined).toBe(0);
  });

  test("when the last of them is there", () => {
    line(enemy, 104, 50_000);
    line(me, 4, 100_000, 80, 112);
    const f = ask(400_000);
    expect(f.seconds).toBeGreaterThan(3);
    click(400_000);
    run(2);
    let ticks = 0;
    while (column().coming() >= 1) run(1, () => ticks++);
    expect(Math.abs(ticks / 10 - f.seconds)).toBeLessThanOrEqual(1);
  });

  test("deep in their land it is the border nearest to there", () => {
    face(400_000, 50_000);
    expect(ask(400_000, at(180))).toEqual(ask(400_000, at(100)));
  });

  test("free land: how many go, and nothing about a battle", () => {
    face(400_000, 50_000);
    for (let y = 80; y < 112; y++) enemy.relinquish(at(100, y));
    const f = clickForecast(game, me, 0, at(100), 100_000)!;
    expect(f.sent).toBeCloseTo(100_000, 0);
    expect(f.battle).toBeNull();
  });

  test("nobody can walk there", () => {
    face(400_000, 50_000);
    field.field(me).rest.clear();
    expect(ask(400_000).sent).toBe(0);
  });

  test("the dead it tells of are those of the battle's first second", () => {
    face(200_000, 50_000);
    const f = groundForecast(game, me, at(102), 200_000)!;
    click(200_000);
    run(2);
    const ours = () => me.troops() + column().total();
    while (column().fights.length === 0) run(1);
    const [mine, theirs] = [ours(), enemy.troops()];
    run(10);
    expect((mine - ours()) / f.loss).toBeCloseTo(1, 1);
    expect((theirs - enemy.troops()) / f.kill).toBeCloseTo(1, 1);
  });

  test("the card of the corner says what both sides lose, and the pace", () => {
    face(600_000, 50_000);
    const f = groundForecast(game, me, at(102), 600_000)!;
    expect(f).toMatchObject({ open: true, hardships: [] });
    expect(f.troops).toBeCloseTo(600_000, 0);
    // Three to one: they lose more than we do, and the line moves.
    expect(f.kill).toBeGreaterThan(f.loss);
    expect(f.pace).toBeGreaterThan(0.5);
    expect(groundForecast(game, me, at(102), 100_000)!.pace).toBe(0);
    enemy.buildUnit(UnitType.DefensePost, at(104), {});
    expect(groundForecast(game, me, at(102), 600_000)!.hardships).toEqual([
      { what: "post", worth: POST_WEIGHT, slow: 1 },
    ]);
  });
});

describe("ships off that coast", () => {
  beforeEach(async () => {
    await start(PlayerType.Human, PlayerType.Human);
    declareWar(game, me, enemy);
    line(enemy, 104, 50_000);
    line(me, 96, 50_000, 80, 112);
  });

  const ships = (p: Player, n: number) =>
    Array.from({ length: n }, (_, i) =>
      p.buildUnit(UnitType.Warship, at(100 + i), { patrolTile: at(100 + i) }),
    );
  const card = () => groundForecast(game, me, at(102), 200_000)!;

  test("three of ours make each who holds it worth half", () => {
    const bare = ask(200_000);
    const cost = card();
    ships(me, 3);
    const helped = ask(200_000);
    expect(helped.battle!.theirs).toBe(bare.battle!.theirs);
    expect(helped.battle!.ratio / bare.battle!.ratio).toBeCloseTo(2, 5);
    expect(card().hardships).toEqual([{ what: "ships", worth: 0.5, slow: 1 }]);
    expect(card().loss).toBeLessThan(cost.loss);
    click(200_000);
    while (!(me.outgoingAttacks()[0]?.column()?.fights.length ?? 0)) run(1);
    expect(counted() / helped.battle!.ratio).toBeCloseTo(1, 1);
  });

  test("theirs weigh for them, and as many of ours make up for them", () => {
    const bare = ask(200_000);
    ships(enemy, 3);
    expect(ask(200_000).battle!.ratio / bare.battle!.ratio).toBeCloseTo(
      1 / 1.5,
      5,
    );
    expect(card().hardships).toEqual([
      { what: "held_ships", worth: 1.5, slow: 1 },
    ]);
    ships(me, 3);
    expect(ask(200_000).battle!.ratio).toBeCloseTo(bare.battle!.ratio, 5);
    expect(card().hardships).toEqual([]);
  });
});

describe("ground closed to every attack", () => {
  beforeEach(async () => {
    await start();
    line(enemy, 104, 50_000);
    line(me, 96, 150_000, 80, 112);
  });

  const card = () => groundForecast(game, me, at(102), 600_000)!;

  test("the sand over the whole border is told, over a part of it it isn't", () => {
    expect(card()).toMatchObject({ open: true, shut: null });
    const storm = rageAt(game, WorldEventKind.Sandstorm, at(100), 10);
    expect(card().shut).toBe(null);
    storm.radius = 120;
    expect(card()).toMatchObject({ open: false, shut: "sandstorm", troops: 0 });
    expect(clickForecast(game, me, enemy.smallID(), at(99), 1000)).toBe(null);
  });

  test("a click there sends nobody, and starts no war", () => {
    rageAt(game, WorldEventKind.Sandstorm, at(100), 120);
    const troops = me.troops();
    click(600_000);
    run(2);
    expect(me.outgoingAttacks()).toHaveLength(0);
    expect(me.troops()).toBe(troops);
    expect(me.hasEmbargoAgainst(enemy)).toBe(false);
  });

  test("only our side of the line in the sand: nobody walks out of it", () => {
    const { closedGround } = game;
    game.closedGround = (t) => (game.x(t) === 99 ? ClosedBy.Sandstorm : null);
    expect(card()).toMatchObject({ open: false, shut: "sandstorm" });
    click(600_000);
    run(2);
    expect(me.outgoingAttacks()).toHaveLength(0);
    game.closedGround = closedGround;
    click(600_000);
    run(2);
    expect(me.outgoingAttacks()).toHaveLength(1);
  });

  test("the sand that comes up ends the attack where it stands", () => {
    click(600_000);
    run(100);
    const taken = me.numTilesOwned();
    expect(taken).toBeGreaterThan(20_000);
    expect(me.outgoingAttacks()).toHaveLength(1);
    game.closedGround = (t) =>
      game.owner(t) === me ? ClosedBy.Sandstorm : null;
    run(30);
    expect(me.outgoingAttacks()).toHaveLength(0);
    expect(me.numTilesOwned()).toBeLessThanOrEqual(taken + 8);
  });
});

test("one front too many is told before the click", async () => {
  await start(PlayerType.Nation, PlayerType.Human);
  me.addTroops(4_000_000);
  // The truce of the opening goes by.
  run(game.config().spawnImmunityDuration());
  for (let i = 0; i < FRONTS_MOST; i++) {
    const p = game.addPlayer(
      new PlayerInfo(`n${i}`, PlayerType.Nation, null, `n${i}_id`),
    );
    rect(p, 100, i * 28, 128, i * 28 + 28);
    p.addTroops(200_000);
    game.addExecution(
      new AttackExecution(50_000, me, p.id(), null, true, at(99, i * 28 + 14)),
    );
  }
  expect(ask(50_000, at(99, 190)).full).toBe(false);
  run(3);
  expect(me.outgoingAttacks()).toHaveLength(FRONTS_MOST);
  expect(ask(50_000, at(99, 190)).full).toBe(true);
});

test("asking at every tick changes nothing in the game", async () => {
  await start(PlayerType.Nation, PlayerType.Human);
  me.addTroops(1_000_000);
  enemy.addTroops(800_000);
  run(game.config().spawnImmunityDuration());
  const bytes = snapshotGame(game);
  const [asked, left] = await Promise.all(
    [0, 1].map(() => restoreTestGame(bytes, "big_plains", UseRealAttackLogic)),
  );
  const hash = (g: Game) => (g as unknown as { hash(): number }).hash();
  const order = (g: Game, tick: number) => {
    const [mine, his] = [g.player("me_id"), g.player("enemy_id")];
    const send = (p: Player, on: Player, tile: number) =>
      g.addExecution(
        new AttackExecution(p.troops() / 5, p, on.id(), null, true, tile),
      );
    if (tick === 5) send(mine, his, g.ref(99, 60));
    if (tick === 40) send(mine, his, g.ref(99, 70));
    if (tick === 60) send(his, mine, g.ref(100, 150));
  };
  let answers = 0;
  for (let i = 0; i < 200; i++) {
    const [mine, his] = [asked.player("me_id"), asked.player("enemy_id")];
    for (const y of [10, 64, 150]) {
      const tile = asked.ref(98, y);
      const troops = mine.troops() / 3;
      if (clickForecast(asked, mine, his.smallID(), tile, troops)) answers++;
      clickForecast(asked, his, mine.smallID(), tile, troops);
      groundForecast(asked, mine, asked.ref(110, y), troops);
    }
    for (const g of [asked, left]) {
      order(g, i);
      g.executeNextTick();
    }
    expect(hash(asked)).toBe(hash(left));
  }
  expect(answers).toBeGreaterThan(500);
  expect(asked.player("me_id").numTilesOwned()).not.toBe(20_000);
  expect(diffSnapshots(snapshotGame(asked), snapshotGame(left))).toEqual([]);
});

test("sand over the whole border closes it, over a part of it does not", async () => {
  await start();
  line(me, 96, 40_000);
  const front = at(100);
  const shut = () => groundForecast(game, me, front, 60_000)!.shut;
  expect(shut()).toBe(null);
  const storm = rageAt(game, WorldEventKind.Sandstorm, front, 10);
  expect(shut()).toBe(null);
  expect(
    clickForecast(game, me, enemy.smallID(), front, 60_000),
  ).not.toBeNull();
  storm.radius = 150;
  expect(groundForecast(game, me, front, 60_000)).toMatchObject({
    open: false,
    shut: "sandstorm",
  });
  expect(clickForecast(game, me, enemy.smallID(), front, 60_000)).toBeNull();
});
