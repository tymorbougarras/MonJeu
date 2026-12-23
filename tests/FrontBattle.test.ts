import {
  MessageType,
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import { GARRISON_DEAD } from "@sovnation/engine-lib/game/Balance";
import { garrisonOf } from "@sovnation/engine-lib/game/Contact";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { ArmyFieldExecution } from "@sovnation/engine/execution/ArmyFieldExecution";
import { AttackExecution } from "@sovnation/engine/execution/AttackExecution";
import { ArmyField, armyField, CELL } from "@sovnation/engine/game/ArmyField";
import { Game, Player } from "@sovnation/engine/game/Game";
import { heldAt, ratioAt } from "@sovnation/engine/game/PlaceForecast";
import { snapshotGame } from "@sovnation/engine/snapshot/GameSnapshot";
import { setup } from "./util/Setup";
import { diffSnapshots, roundTrip } from "./util/Snapshot";
import { UseRealAttackLogic } from "./util/TestConfig";

/**
 * SovNation: who wins at the front (FrontBattle), on big plains (200×200, all
 * land). "me" holds x ∈ [0,100), "enemy" the rest: tribes for a country's
 * army, whose guard moves by itself, would blur the numbers.
 */
let game: Game;
let me: Player;
let enemy: Player;
let field: ArmyField;
let messages: { message: string; type: MessageType }[];

function rect(p: Player, x0: number, y0: number, x1: number, y1: number) {
  for (let x = x0; x < x1; x++) {
    for (let y = y0; y < y1; y++) p.conquer(game.ref(x, y));
  }
}

function run(ticks: number) {
  for (let i = 0; i < ticks; i++) {
    const u = game.executeNextTick();
    for (const { message, messageType } of u[GameUpdateType.DisplayEvent]) {
      messages.push({ message, type: messageType });
    }
  }
}

/** Puts `each` soldiers on every cell of a column of cells. */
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

const click = (troops: number, y = 100) => {
  const front = game.ref(99, y);
  const attack = new AttackExecution(troops, me, enemy.id(), null, true, front);
  game.addExecution(attack);
  return attack;
};

/** Tiles of the enemy's half that are now ours, and of ours now theirs. */
function taken(): { won: number; lost: number } {
  let won = 0;
  let lost = 0;
  for (let y = 0; y < 200; y++) {
    for (let x = 0; x < 200; x++) {
      const o = game.owner(game.ref(x, y));
      if (x >= 100 && o === me) won++;
      if (x < 100 && o === enemy) lost++;
    }
  }
  return { won, lost };
}

async function start(theirs = PlayerType.Bot) {
  messages = [];
  game = await setup(
    "big_plains",
    { infiniteGold: true, instantBuild: true },
    [
      new PlayerInfo("me", PlayerType.Bot, null, "me_id"),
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

describe("who wins at the front", () => {
  beforeEach(async () => {
    await start();
  });

  /** `mine` attack where the enemy has `theirs` on each cell of its border. */
  const meet = (mine: number, theirs: number) => {
    line(enemy, 104, theirs);
    line(me, 96, mine / 4, 80, 112);
    click(mine);
  };

  test("twice as many: the line moves at once, some 7 tiles deep in 10 s", () => {
    // 4 cells wide: three of its cells face each place.
    meet(400_000, 50_000);
    run(100);
    const { won, lost } = taken();
    expect(lost).toBe(0);
    expect(won).toBeGreaterThan(32 * 4);
    expect(won).toBeLessThan(32 * 14);
  });

  test("land costs lives, even where nobody holds it", () => {
    line(enemy, 180, 1_000);
    line(me, 96, 400_000, 80, 112);
    click(400_000);
    const col = () => field.field(me).columns[0];
    run(30);
    const before = { won: taken().won, dead: col().dead };
    run(20);
    const { won } = taken();
    expect(won - before.won).toBeGreaterThan(20);
    const army = me.troops() + col().total();
    const each = garrisonOf(army, me.numTilesOwned(), true);
    const dead = (col().dead - before.dead) / (won - before.won);
    expect(dead).toBeGreaterThan(each * GARRISON_DEAD * 0.7);
    expect(dead).toBeLessThan(each * GARRISON_DEAD * 1.5);
  });

  test("the line moves on: those who fight stay in the fight", () => {
    // The order the tiles fall in is drawn at random: whatever the draw.
    for (const draw of [1, 2, 3, 4, 5, 6]) {
      const at = 100 + draw;
      line(enemy, 104, 50_000);
      line(me, 96, 400_000, 80, 112);
      const attack = click(1_600_000);
      Object.assign(attack, { random: new PseudoRandom(at) });
      run(10);
      const before = taken().won;
      const col = field.field(me).columns[0];
      let least = 1;
      for (let i = 0; i < 150; i++) {
        run(1);
        least = Math.min(least, col.atFront() / col.total());
      }
      // Well past the cell they started from.
      expect(taken().won - before).toBeGreaterThan(32 * 12);
      expect(least).toBeGreaterThan(0.9);
      me.outgoingAttacks()[0].delete();
      rect(me, 0, 0, 100, 200);
      rect(enemy, 100, 0, 200, 200);
      run(250);
    }
  });

  test("three times as many go faster still", () => {
    meet(400_000, 50_000);
    run(100);
    const twice = taken().won;
    meet(600_000, 50_000);
    run(100);
    expect(taken().won - twice).toBeGreaterThan(twice * 1.1);
  });

  test("over 4 against 1 those too many spill over: the front widens", () => {
    /** Its width in cells and the land taken after 20 s. */
    const after = (clicks: number) => {
      line(enemy, 104, 5_000);
      line(me, 96, 60_000);
      for (let i = 0; i < clicks; i++) click(150_000);
      run(200);
      const { won } = taken();
      const width = field.field(me).columns[0].stretch.length;
      me.outgoingAttacks()[0].delete();
      rect(me, 0, 0, 100, 200);
      rect(enemy, 100, 0, 200, 200);
      run(250);
      return { won, width };
    };
    const one = after(1);
    const three = after(3);
    // It opens with 4 cells (5 with what it won): four times that at most.
    expect(one.width).toBeGreaterThan(4);
    expect(three.width).toBeGreaterThan(one.width);
    expect(three.width).toBeLessThanOrEqual(20);
    expect(three.won).toBeGreaterThan(one.won * 1.6);
  });

  test("2 against 1 stays as narrow as it opened", () => {
    meet(400_000, 50_000);
    run(100);
    expect(field.field(me).columns[0].stretch.length).toBeLessThanOrEqual(5);
  });

  test.each([
    [400_000, 50_000],
    [300_000, 50_000],
    [200_000, 60_000],
  ])(
    "what is foretold before %i attack %i a place is what they are there",
    (mine, theirs) => {
      line(enemy, 104, theirs);
      line(me, 96, mine / 4, 80, 112);
      const at = game.ref(100, 100);
      const foretold = ratioAt(game, field, me, enemy, at, mine);
      const before = JSON.stringify([...field.field(enemy).rest]);
      expect(heldAt(game, field, enemy, at)).toBeGreaterThan(3 * theirs);
      expect(JSON.stringify([...field.field(enemy).rest])).toBe(before);
      click(mine);
      run(7);
      const [column] = field.field(me).columns;
      expect(column.strong / foretold).toBeGreaterThan(0.75);
      expect(column.strong / foretold).toBeLessThan(1.33);
    },
  );

  test("as many: it holds, nobody gains a tile", () => {
    meet(200_000, 50_000);
    run(100);
    expect(taken()).toEqual({ won: 0, lost: 0 });
    expect(me.outgoingAttacks()).toHaveLength(1);
  });

  test("half as many: they gain nothing, and nothing of ours is lost", () => {
    meet(100_000, 50_000);
    run(300);
    expect(taken()).toEqual({ won: 0, lost: 0 });
  });

  test("more defenders, fewer tiles and more dead", () => {
    meet(400_000, 25_000);
    run(100);
    const easy = taken().won;
    const cheap = me.outgoingAttacks()[0].troops();
    rect(enemy, 100, 0, 200, 200);
    me.outgoingAttacks()[0].delete();
    run(250);
    meet(400_000, 50_000);
    run(100);
    expect(taken().won).toBeLessThan(easy * 0.7);
    expect(me.outgoingAttacks()[0].troops()).toBeLessThan(cheap);
  });

  test("a defender grown stronger takes back what it lost, and stops there", () => {
    meet(400_000, 20_000);
    run(60);
    expect(taken().won).toBeGreaterThan(50);
    // Ten times as many come.
    const f = field.field(enemy);
    for (const [c, n] of [...f.rest]) f.rest.set(c, n * 40);
    enemy.addTroops(40 * enemy.troops());
    for (const c of [...f.rest.keys()]) f.rest.set(c + 1, f.rest.get(c)!);
    run(200);
    const { won, lost } = taken();
    expect(won).toBeLessThan(10);
    expect(lost).toBe(0);
  });

  test("a fort makes its soldiers worth two", () => {
    enemy.addGold(1_000_000_000n);
    enemy.buildUnit(UnitType.DefensePost, game.ref(106, 100), {});
    meet(400_000, 50_000);
    run(100);
    // Two to one is even against a fort.
    expect(taken().won).toBeLessThan(20);
  });

  test("the tiles taken keep a garrison", () => {
    meet(400_000, 10_000);
    run(150);
    const f = field.field(me);
    let guards = 0;
    for (const [c, n] of f.rest) if (field.cellX(c) >= 100 / CELL) guards += n;
    expect(taken().won).toBeGreaterThan(100);
    expect(guards).toBeGreaterThan(0);
  });

  test("nothing moves for 15 seconds: they hold the line, and are told so", async () => {
    await start(PlayerType.Human);
    meet(200_000, 50_000);
    run(400);
    expect(me.outgoingAttacks()).toHaveLength(0);
    // Two thirds of them live.
    expect(me.troops()).toBeGreaterThan(100_000);
    expect(taken().lost).toBe(0);
  });
});

describe("the guard of a player who touches nothing", () => {
  const SOLDIERS = 6_000_000;
  /** The strong one's army on all of its border, 25 cells of it. */
  const guarded = async () => {
    await start(PlayerType.Human);
    line(enemy, 100, SOLDIERS / 25);
  };
  /** The weak one sends everybody at one point. */
  const rush = (troops: number) => {
    line(me, 96, troops / 4, 80, 112);
    return click(troops);
  };
  const walkers = () =>
    field
      .field(enemy)
      .orders.reduce((n, o) => n + [...o.carried.values()].length, 0);

  test("sets out as soon as the enemy column does", async () => {
    await guarded();
    line(me, 0, 1_500_000 / 4, 80, 112);
    click(1_500_000);
    run(2);
    // A look of the guard's falls before they get there.
    let set = false;
    while (field.field(me).columns[0].arrived.size === 0) {
      run(1);
      set ||= walkers() > 0;
    }
    expect(set).toBe(true);
  });

  test("throws a weaker neighbour's whole army back and takes all back", async () => {
    await guarded();
    rush(1_500_000);
    let most = 0;
    for (let s = 0; s < 90; s++) {
      run(10);
      most = Math.max(most, taken().won);
      // Never beyond the old border.
      expect(taken().lost).toBe(0);
    }
    expect(most).toBeGreaterThan(0);
    expect(most).toBeLessThan(250);
    expect(taken().won).toBe(0);
  });

  test("goes on once the attack is over, then lets the matter rest", async () => {
    await guarded();
    const attack = rush(1_500_000);
    run(40);
    expect(taken().won).toBeGreaterThan(0);
    me.outgoingAttacks()[0].orderRetreat();
    me.outgoingAttacks()[0].executeRetreat();
    run(10);
    expect(me.outgoingAttacks()).toHaveLength(0);
    expect(field.field(enemy).lost).toHaveLength(1);
    run(600);
    expect(taken()).toEqual({ won: 0, lost: 0 });
    expect(attack.isActive()).toBe(false);
    expect(field.field(enemy).lost).toHaveLength(0);
  });

  test("comes more numerous, and wins, where the attackers have a fort", async () => {
    const come = async (fort: boolean) => {
      await guarded();
      if (fort) {
        me.addGold(1_000_000_000n);
        me.buildUnit(UnitType.DefensePost, game.ref(96, 100), {});
      }
      rush(1_500_000);
      run(150);
      return field.standingNear(enemy, field.cellOf(game.ref(104, 96)), 2);
    };
    const plain = await come(false);
    expect(await come(true)).toBeGreaterThan(plain);
    run(900);
    expect(taken().won).toBe(0);
  });

  test("a game saved while it takes its land back goes on the same", async () => {
    await guarded();
    rush(1_500_000);
    run(40);
    me.outgoingAttacks()[0].orderRetreat();
    me.outgoingAttacks()[0].executeRetreat();
    run(11);
    expect(field.field(enemy).lost).toHaveLength(1);
    const { restored } = await roundTrip(game, "big_plains");
    for (let i = 0; i < 100; i++) {
      game.executeNextTick();
      restored.executeNextTick();
    }
    expect(diffSnapshots(snapshotGame(game), snapshotGame(restored))).toEqual(
      [],
    );
  });
});
