import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { PlayerInfo, PlayerType } from "@sovnation/engine-api/game/GameTypes";
import {
  type ArmyFieldUpdate,
  type ArmyPullUpdate,
  GameUpdateType,
} from "@sovnation/engine-api/game/GameUpdates";
import type { ArmyHold } from "@sovnation/engine-api/Schemas";
import {
  SHADE_WINDOW_TILES,
  shadeOf,
} from "@sovnation/engine-lib/game/ArmyShade";
import { MARCH_SPEED } from "@sovnation/engine-lib/game/Balance";
import { ArmyExecution } from "@sovnation/engine/execution/ArmyExecution";
import { ArmyFieldExecution } from "@sovnation/engine/execution/ArmyFieldExecution";
import { AttackExecution } from "@sovnation/engine/execution/AttackExecution";
import { BorderGarrisonExecution } from "@sovnation/engine/execution/BorderGarrisonExecution";
import {
  type ArmyField,
  armyField,
  CELL,
  FIELD_STEP,
  MAX_ORDERS,
  type PlayerField,
} from "@sovnation/engine/game/ArmyField";
import type { Game, Player } from "@sovnation/engine/game/Game";
import { snapshotGame } from "@sovnation/engine/snapshot/GameSnapshot";
import { setup } from "./util/Setup";
import { diffSnapshots, roundTrip } from "./util/Snapshot";
import { UseRealAttackLogic } from "./util/TestConfig";

/**
 * Key G takes real soldiers: what the gauge counts has left the borders, the
 * borders are told paler as it happens, and H has the same soldiers walk back.
 * On big plains (200×200, all land): "me" holds x,y ∈ [20,120), "enemy" the
 * strip x ∈ [120,160), the rest is free land.
 */
let game: Game;
let me: Player;
let enemy: Player;
let field: ArmyField;
let f: PlayerField;

function rect(p: Player, x0: number, y0: number, x1: number, y1: number) {
  for (let x = x0; x < x1; x++) {
    for (let y = y0; y < y1; y++) p.conquer(game.ref(x, y));
  }
}

/** Runs `n` ticks; `each` gets what the client is told at each of them. */
function run(
  n: number,
  each?: (pull: ArmyPullUpdate | null, step: ArmyFieldUpdate | null) => void,
) {
  for (let i = 0; i < n; i++) {
    const u = game.executeNextTick();
    each?.(
      u[GameUpdateType.ArmyPull].find((x) => x.owner === me.smallID()) ?? null,
      u[GameUpdateType.ArmyField][0] ?? null,
    );
  }
}

const press = (tile: TileRef, hold: ArmyHold) =>
  game.addExecution(new ArmyExecution(me, tile, 0, hold));
const pressH = () =>
  game.addExecution(new BorderGarrisonExecution(me, me.troops()));

const sum = (cells: { values(): Iterable<number> }) => {
  let n = 0;
  for (const m of cells.values()) n += m;
  return n;
};
/** Those G holds, by cell. */
const crowd = () => field.pull.held(f)?.carried ?? new Map<number, number>();

/** Everybody of the country but its attacks, by the cell they are in. */
function everybody(): Map<number, number> {
  const all = new Map(f.rest);
  for (const o of f.orders) {
    for (const [c, m] of o.carried) all.set(c, (all.get(c) ?? 0) + m);
  }
  return all;
}

const MIDDLE: [number, number] = [70, 70];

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
  rect(enemy, 120, 20, 160, 120);
  me.setSpawnTile(game.ref(28, 28));
  enemy.setSpawnTile(game.ref(150, 70));
  me.addTroops(2_000_000);
  enemy.addTroops(500_000);
  game.addExecution(new ArmyFieldExecution());
  run(20); // past the spawn immunity, field built
  field = armyField(game)!;
  f = field.field(me);
});

describe("key G takes real soldiers", () => {
  test("at every tick each one is in one place: G, aim, drop, H, an attack", () => {
    /** Those who died or stayed on taken land aside, nobody comes or goes. */
    const book = () => {
      const home = f.total() - f.owed;
      expect(Math.abs(home - me.troops())).toBeLessThan(home / 1e9);
      for (const a of me.outgoingAttacks()) {
        const column = field.columns.of(me.smallID(), a.id());
        expect(a.troops()).toBeCloseTo(column?.total() ?? 0, 3);
      }
    };
    run(10, book);
    press(game.ref(...MIDDLE), "grab");
    run(10, book);
    game.addExecution(
      new AttackExecution(
        400_000,
        me,
        enemy.id(),
        null,
        true,
        game.ref(119, 40),
      ),
    );
    run(30, book);
    expect(me.outgoingAttacks()).toHaveLength(1);
    press(game.ref(40, 100), "aim");
    run(15, book);
    press(game.ref(40, 100), "drop");
    run(40, book);
    pressH();
    run(80, book);
  });

  test("what the crowd gains has left the guard, cell by cell, and is what the gauge says", () => {
    const before = new Map(f.rest);
    press(game.ref(...MIDDLE), "grab");
    run(1);
    // Pressed: nobody has walked yet, those called are where they stood.
    expect(crowd().size).toBeGreaterThan(20);
    for (const [c, m] of before) {
      expect(m - (f.rest.get(c) ?? 0)).toBeCloseTo(crowd().get(c) ?? 0, 6);
    }
    // Held: at each tick the guard is short of those who join, no one else's
    // cell gains any, and the gauge counts them all.
    let guard = new Map(f.rest);
    let held = sum(crowd());
    run(60, (pull) => {
      for (const [c, m] of f.rest) {
        expect(m).toBeLessThanOrEqual((guard.get(c) ?? 0) + 1e-6);
      }
      const gone = sum(guard) - sum(f.rest);
      expect(gone).toBeGreaterThan(0);
      expect(sum(crowd()) - held).toBeCloseTo(gone, 3);
      expect(pull!.held!.troops).toBe(Math.round(sum(crowd())));
      guard = new Map(f.rest);
      held = sum(crowd());
    });
    expect(held).toBeGreaterThan(me.troops() / 2);
  });

  test("G also takes those H had set walking home", () => {
    press(game.ref(...MIDDLE), "grab");
    run(130);
    press(game.ref(...MIDDLE), "drop");
    run(30);
    pressH();
    run(6);
    const walking = () =>
      f.orders.reduce((n, o) => n + (o.pull === null ? sum(o.carried) : 0), 0);
    expect(walking()).toBeGreaterThan(me.troops() / 2);
    press(game.ref(...MIDDLE), "grab");
    let before = everybody();
    run(1);
    for (let i = 0; i < 125; i++) {
      const [guard, held, home] = [sum(f.rest), sum(crowd()), walking()];
      run(1);
      expect(sum(crowd()) - held).toBeCloseTo(
        guard - sum(f.rest) + home - walking(),
        3,
      );
      // Nobody is where he can't have walked (H's set off two cells a step).
      for (const [c, m] of everybody()) {
        let near = 0;
        field.forCellsAround(c, 2, (n) => (near += before.get(n) ?? 0));
        expect(m).toBeLessThanOrEqual(near + 1e-3);
      }
      before = everybody();
    }
    // Twelve seconds: everybody.
    expect(sum(crowd())).toBeGreaterThan(me.troops() * 0.999);
  });

  /** How dark each cell of mine is at this very tick (ArmyShade). */
  function shadesNow(): Map<number, number> {
    const standing = new Map(f.rest);
    for (const o of f.orders) {
      for (const [c, m] of o.carried) {
        if (!o.next.has(c)) standing.set(c, (standing.get(c) ?? 0) + m);
      }
    }
    const theirs = field.field(enemy).land;
    const out = new Map<number, number>();
    for (const c of f.land.keys()) {
      const beside = [c - 1, c + 1, c - field.cw, c + field.cw];
      const border =
        theirs.has(c) || beside.some((n) => theirs.has(n) && !f.land.has(n));
      let men = 0;
      field.forCellsAround(c, border ? 1 : 0, (n) => {
        men += standing.get(n) ?? 0;
      });
      const v = shadeOf(men / (border ? SHADE_WINDOW_TILES : CELL * CELL));
      if (v > 0) out.set(c, v);
    }
    return out;
  }

  test("the borders are told paler as they empty: at once, then never 0.3 s late", () => {
    const at = field.cellOf(game.ref(...MIDDLE));
    for (let phase = 0; phase < FIELD_STEP; phase++) {
      const told = new Map<number, number>();
      const recent: Map<number, number>[] = [];
      const listen = (
        pull: ArmyPullUpdate | null,
        step: ArmyFieldUpdate | null,
      ) => {
        step?.cells.forEach((c, i) => {
          if (step.owners[i] === me.smallID()) told.set(c, step.values[i]);
        });
        pull?.army?.cells.forEach((c, i) => told.set(c, pull.army!.values[i]));
        recent.push(shadesNow());
        if (recent.length > 3) recent.shift();
      };
      for (const [c, v] of shadesNow()) told.set(c, v);
      run(phase, listen);
      const full = new Map(told);
      // Pressed: told at the very next tick.
      press(game.ref(...MIDDLE), "grab");
      run(1, listen);
      run(1, (pull, step) => {
        listen(pull, step);
        expect((pull!.army ?? step!).walkers.length).toBeGreaterThan(0);
      });
      run(60, (pull, step) => {
        listen(pull, step);
        for (const c of f.land.keys()) {
          const was = recent.map((r) => r.get(c) ?? 0);
          expect(was).toContain(told.get(c) ?? 0);
        }
      });
      // More than half of those who stood there have gone: a doubling.
      for (const c of f.posture) {
        expect(told.get(c) ?? 0).toBeLessThanOrEqual(full.get(c)! - 32);
      }
      expect(told.get(at)).toBeGreaterThan(full.get(at) ?? 0);
      // Let go: told to the end at the tick it ends, and nothing after.
      press(game.ref(...MIDDLE), "drop");
      let done = false;
      for (let i = 0; i < 200 && !done; i++) {
        run(1, (pull, step) => {
          listen(pull, step);
          done = pull!.done;
        });
      }
      expect(done).toBe(true);
      const now = shadesNow();
      for (const c of f.land.keys()) {
        expect(told.get(c) ?? 0).toBe(now.get(c) ?? 0);
      }
      pressH();
      run(300);
    }
  });

  test("H: the same soldiers walk home, nobody is there before he has walked there", () => {
    press(game.ref(...MIDDLE), "grab");
    run(130);
    press(game.ref(...MIDDLE), "drop");
    run(30);
    // Everybody is around the middle, the borders are bare.
    const middle = field.cellOf(game.ref(...MIDDLE));
    let far = 0;
    for (const [c, m] of everybody()) {
      if (m >= 1) far = Math.max(far, field.cheb(c, middle));
    }
    expect(far).toBeLessThan(5);
    const all = sum(everybody());
    pressH();
    run(1);
    /** Cells one walks in a step, whoever has just entered his cell too. */
    const most = Math.ceil((MARCH_SPEED * FIELD_STEP) / 10 / CELL);
    let before = everybody();
    for (let step = 0; step < 60; step++) {
      run(FIELD_STEP);
      const now = everybody();
      for (const [c, m] of now) {
        let near = 0;
        field.forCellsAround(c, most, (n) => (near += before.get(n) ?? 0));
        expect(m).toBeLessThanOrEqual(near + 1e-3);
      }
      expect(sum(now)).toBeCloseTo(all, 1);
      before = now;
    }
    // All of them home, each cell with its due.
    expect(f.orders).toHaveLength(0);
    const border = new Set(f.posture);
    let least = Infinity;
    for (const c of border) {
      least = Math.min(least, (f.rest.get(c) ?? 0) / f.land.get(c)!);
    }
    let home = 0;
    for (const [c, m] of f.rest) if (border.has(c)) home += m;
    expect(home).toBeGreaterThan(all * 0.99);
    expect(least).toBeGreaterThan((all / f.land.size / 64) * 0.5);
  });

  test("H in a country in many pieces: nobody is lost, or crosses the sea", () => {
    // Islets, and three long winding strips, a dozen stretches of border
    // each: more of them than a country may have orders.
    rect(enemy, 0, 0, 200, 200);
    const piece = (cells: [number, number][]) => {
      for (const [x, y] of cells) rect(me, x * 8, y * 8, x * 8 + 8, y * 8 + 8);
      return cells.map(([x, y]) => y * field.cw + x);
    };
    const pieces: number[][] = [];
    for (let x = 0; x < 25; x += 2) pieces.push(piece([[x, 0]]));
    for (const top of [2, 10, 18]) {
      const strip: [number, number][] = [];
      for (let row = 0; row < 7; row++) {
        if (row % 2 === 1) strip.push([row % 4 === 1 ? 24 : 0, top + row]);
        else for (let x = 0; x < 25; x++) strip.push([x, top + row]);
      }
      pieces.push(piece(strip));
    }
    // On each, everybody stands in one cell: on the strips, the end of the
    // third row, in the last of their stretches.
    f.rest.clear();
    for (const p of pieces) {
      f.rest.set(p[50] ?? p[0], me.troops() / pieces.length);
    }
    const has = () => {
      const all = everybody();
      return pieces.map((p) => p.reduce((n, c) => n + (all.get(c) ?? 0), 0));
    };
    const before = has();
    pressH();
    run(1);
    expect(f.orders).toHaveLength(MAX_ORDERS);
    has().forEach((m, i) => expect(m).toBeCloseTo(before[i], 3));
    run(200);
    has().forEach((m, i) => expect(m / before[i]).toBeCloseTo(1, 2));
  });

  test("saved while H walks them home, the game goes on the same", async () => {
    press(game.ref(...MIDDLE), "grab");
    run(130);
    press(game.ref(...MIDDLE), "drop");
    run(30);
    pressH();
    // Those farthest still walk, the first ones look for room at the border.
    run(20);
    expect(f.orders.some((o) => (o.due?.size ?? 0) > 0)).toBe(true);
    const { restored, bytes, again } = await roundTrip(game, "big_plains");
    expect(diffSnapshots(bytes, again)).toEqual([]);
    for (let i = 0; i < 5; i++) {
      for (let k = 0; k < 24; k++) {
        game.executeNextTick();
        restored.executeNextTick();
      }
      expect(Buffer.compare(snapshotGame(game), snapshotGame(restored))).toBe(
        0,
      );
    }
  });
});
