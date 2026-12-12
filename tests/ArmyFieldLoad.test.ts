import { PlayerInfo, PlayerType } from "@sovnation/engine-api/game/GameTypes";
import { ArmyExecution } from "@sovnation/engine/execution/ArmyExecution";
import { ArmyFieldExecution } from "@sovnation/engine/execution/ArmyFieldExecution";
import { AttackExecution } from "@sovnation/engine/execution/AttackExecution";
import {
  ArmyField,
  armyField,
  FIELD_STEP,
  OrderKind,
  PlayerField,
} from "@sovnation/engine/game/ArmyField";
import { Execution, Game, Player } from "@sovnation/engine/game/Game";
import { setup } from "./util/Setup";
import { UseRealAttackLogic } from "./util/TestConfig";

/**
 * The living army must stay cheap: these pin the fixes for the lag of the
 * first living-army build (reinforcements reopening an attack for every
 * cell they arrived on, every step; distances rebuilt on every gain).
 * Same plains as ArmyField.test: "me" holds x,y ∈ [20,120), the enemy the
 * strip x ∈ [120,160).
 */
let game: Game;
let me: Player;
let enemy: Player;
let field: ArmyField;
/** AttackExecutions added to the game, by the tick they were added on. */
let launches: number[];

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
      // An AI: only AIs' attacks pull reinforcements (a player brings the
      // army with G first).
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
  launches = [];
  const add = game.addExecution.bind(game);
  game.addExecution = (...execs: Execution[]) => {
    for (const e of execs) {
      if (e instanceof AttackExecution) launches.push(game.ticks());
    }
    add(...execs);
  };
}

/** A surprise attack from the far capital: all of it comes in forced march. */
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
  launches = [];
}

describe("living army load", () => {
  beforeEach(start);

  test("reinforcements open one attack per step, not one per cell", () => {
    surpriseAttack();
    run(700);
    expect(launches.length).toBeGreaterThan(0);
    // Never two openings on the same tick, whatever the number of cells
    // the column arrived on.
    expect(new Set(launches).size).toBe(launches.length);
    // An attack that holds is joined, not reopened: a handful at most.
    expect(launches.length).toBeLessThan(700 / FIELD_STEP / 4);
  });

  test("reinforcements whose front is gone stop instead of attacking", () => {
    surpriseAttack();
    // The enemy falls back 30 tiles: no shared border near the old front.
    rect(me, 120, 20, 150, 120);
    run(700);
    expect(launches).toHaveLength(0);
    const f = field.field(me);
    expect(f.orders.filter((o) => o.kind === OrderKind.Reinforce)).toHaveLength(
      0,
    );
    // Nothing lost or made on the way.
    expect(f.total()).toBeCloseTo(me.troops(), 3);
  });

  test("distances extended over gained cells equal fresh ones", () => {
    const proto = ArmyField.prototype as unknown as {
      extendDistances: (
        f: PlayerField,
        dist: Map<number, number>,
        cells: readonly number[],
      ) => void;
      distances: (f: PlayerField, goals: number[]) => Map<number, number>;
    };
    const extend = proto.extendDistances;
    let checks = 0;
    let mismatches = 0;
    proto.extendDistances = function (f, dist, cells) {
      extend.call(this, f, dist, cells);
      const goals = [...dist].filter(([, d]) => d === 0).map(([c]) => c);
      const fresh = this.distances(f, goals);
      checks++;
      const same =
        fresh.size === dist.size &&
        [...fresh].every(([c, d]) => dist.get(c) === d);
      if (!same) mismatches++;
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
      proto.extendDistances = extend;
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
