import { PlayerInfo, PlayerType } from "@sovnation/engine-api/game/GameTypes";
import { ArmyExecution } from "@sovnation/engine/execution/ArmyExecution";
import { ArmyFieldExecution } from "@sovnation/engine/execution/ArmyFieldExecution";
import { AttackExecution } from "@sovnation/engine/execution/AttackExecution";
import {
  CellDistances,
  type HeldCells,
} from "@sovnation/engine/game/ArmyCells";
import {
  ArmyField,
  armyField,
  FIELD_STEP,
} from "@sovnation/engine/game/ArmyField";
import { Execution, Game, Player } from "@sovnation/engine/game/Game";
import { setup } from "./util/Setup";
import { UseRealAttackLogic } from "./util/TestConfig";

/**
 * The living army must stay cheap: these pin the fixes for the lag of the
 * first living-army build (an attack reopened for every cell its soldiers
 * arrived on, every step; distances rebuilt on every gain).
 * Same plains as ArmyField.test: "me" holds x,y ∈ [20,120), the enemy the
 * strip x ∈ [120,160).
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

async function start() {
  game = await setup(
    "big_plains",
    { infiniteGold: true, instantBuild: true },
    [
      new PlayerInfo("me", PlayerType.Nation, null, "me_id"),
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
  run(20);
  field = armyField(game)!;
}

/** A surprise attack from the far capital: all of it has to walk. */
function surpriseAttack() {
  const f = field.field(me);
  const total = f.total();
  f.rest.clear();
  f.rest.set(field.cellOf(game.ref(28, 28)), total);
  f.posture = [field.cellOf(game.ref(28, 28))];
  f.postureSpread = false;
  game.addExecution(
    new AttackExecution(50_000, me, enemy.id(), null, true, game.ref(119, 70)),
  );
  run(1);
}

describe("living army load", () => {
  beforeEach(start);

  test("a march of the whole army opens one attack and no other", () => {
    let opened = 0;
    const add = game.addExecution.bind(game);
    surpriseAttack();
    game.addExecution = (...execs: Execution[]) => {
      for (const e of execs) if (e instanceof AttackExecution) opened++;
      add(...execs);
    };
    expect(me.outgoingAttacks()).toHaveLength(1);
    run(300);
    // Those who arrive join it: nobody opens another.
    expect(opened).toBe(0);
    expect(me.outgoingAttacks().length).toBeLessThanOrEqual(1);
    expect(enemy.numTilesOwned()).toBeLessThan(40 * 100);
  });

  test("a front that moved away while they walked: they follow it, or stop", () => {
    surpriseAttack();
    const col = field.field(me).columns[0];
    // The enemy falls back 20 tiles: the front is still near.
    rect(me, 120, 20, 140, 120);
    run(60);
    expect(me.outgoingAttacks()).toHaveLength(1);
    expect(game.x(col.front)).toBeGreaterThanOrEqual(139);
    // Then all of it is ours: nobody is left to fight.
    rect(me, 140, 20, 160, 120);
    run(60);
    expect(me.outgoingAttacks()).toHaveLength(0);
    const f = field.field(me);
    expect(f.columns).toHaveLength(0);
    // Nothing lost or made on the way (soldiers are counted whole).
    expect(Math.abs(f.total() - me.troops())).toBeLessThan(1);
  });

  test("distances extended over gained cells equal fresh ones", () => {
    const extend = CellDistances.prototype.extend;
    const { cw, ch } = field;
    let checks = 0;
    let mismatches = 0;
    CellDistances.prototype.extend = function (
      land: HeldCells,
      cells: readonly number[],
    ) {
      extend.call(this, land, cells);
      const all = Array.from({ length: cw * ch }, (_, c) => c);
      const goals = all.filter((c) => this.get(c) === 0);
      const fresh = CellDistances.from(land, goals, cw);
      checks++;
      if (!all.every((c) => fresh.get(c) === this.get(c))) mismatches++;
    };
    try {
      // A wall cuts our land but for a gap in the south: the march to the
      // north-east goes round it.
      rect(enemy, 64, 20, 72, 112);
      game.addExecution(new ArmyExecution(me, game.ref(100, 30), 90_000));
      run(FIELD_STEP * 2);
      // Gains while the mass marches: the wall back, piece by piece (each
      // one a shortcut), an island, then the strip that joins it.
      for (let y = 104; y >= 20; y -= 12) {
        rect(me, 64, y, 72, y + 12);
        run(FIELD_STEP);
      }
      rect(me, 6, 60, 14, 68);
      run(FIELD_STEP);
      rect(me, 14, 60, 20, 68);
      run(FIELD_STEP);
    } finally {
      CellDistances.prototype.extend = extend;
    }
    expect(checks).toBeGreaterThan(3);
    expect(mismatches).toBe(0);
  });

  test("each player steps once every FIELD_STEP ticks, on its own tick", () => {
    const stepped: number[][] = [];
    const proto = ArmyField.prototype as unknown as {
      stepPhase: (phase: number) => void;
    };
    const stepPhase = proto.stepPhase;
    proto.stepPhase = function (phase) {
      stepped.push([game.ticks(), phase]);
      stepPhase.call(this, phase);
    };
    try {
      run(FIELD_STEP * 3);
    } finally {
      proto.stepPhase = stepPhase;
    }
    // One phase per tick, cycling through all of them.
    expect(stepped).toHaveLength(FIELD_STEP * 3);
    const phases = stepped.map(([, phase]) => phase);
    for (let i = FIELD_STEP; i < phases.length; i++) {
      expect(phases[i]).toBe(phases[i - FIELD_STEP]);
    }
    expect(new Set(phases.slice(0, FIELD_STEP)).size).toBe(FIELD_STEP);
  });
});
