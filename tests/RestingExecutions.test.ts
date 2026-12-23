import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { structureExecution } from "@sovnation/engine/execution/ConstructionExecution";
import { NukeExecution } from "@sovnation/engine/execution/NukeExecution";
import { Execution, Game, Player, Unit } from "@sovnation/engine/game/Game";
import { setup } from "./util/Setup";
import { executeTicks } from "./util/utils";

/**
 * SovNation: a building with nothing to do isn't ticked (Game.rest). It must
 * never show: neither who is ticked when, nor what comes of a game.
 */
async function twoCountries(): Promise<[Game, Player, Player]> {
  const game = await setup(
    "big_plains",
    { infiniteGold: true, instantBuild: true, seasons: true },
    [
      new PlayerInfo("alice", PlayerType.Human, null, "alice"),
      new PlayerInfo("bob", PlayerType.Human, null, "bob"),
    ],
  );
  const [a, b] = [game.player("alice"), game.player("bob")];
  for (let x = 0; x < 160; x++) {
    for (let y = 0; y < 80; y++) (x < 80 ? a : b).conquer(game.ref(x, y));
  }
  return [game, a, b];
}

/** Notes its ticks, and rests `nap` ticks after each. */
class Sleeper implements Execution {
  readonly ticks: number[] = [];
  private mg: Game;
  constructor(
    private nap: number,
    private also?: (tick: number) => void,
  ) {}
  init(mg: Game): void {
    this.mg = mg;
  }
  tick(tick: number): void {
    this.ticks.push(tick);
    this.also?.(tick);
    if (this.nap > 0) this.mg.rest(this, tick + this.nap);
  }
  isActive(): boolean {
    return true;
  }
  activeDuringSpawnPhase(): boolean {
    return false;
  }
  snapshot(): never {
    throw new Error("not saved");
  }
}

describe("executions at rest", () => {
  test("one is ticked again when it said, those beside it all along", async () => {
    const [game] = await twoCountries();
    const early = new Sleeper(0);
    const sleeper = new Sleeper(4);
    const late = new Sleeper(0);
    game.addExecution(early, sleeper, late);
    executeTicks(game, 14);
    const first = early.ticks[0];
    expect(early.ticks).toHaveLength(13);
    expect(late.ticks).toEqual(early.ticks);
    expect(sleeper.ticks.map((t) => t - first)).toEqual([0, 4, 8, 12]);
  });

  test("a building that comes or changes wakes the ones after it at once", async () => {
    const [game, a, b] = await twoCountries();
    let post: Unit | undefined;
    let first = 0;
    const acts: Record<number, () => void> = {
      2: () => (post = a.buildUnit(UnitType.DefensePost, game.ref(9, 9), {})),
      4: () => post!.increaseLevel(),
      6: () => b.captureUnit(post!),
      8: () => post!.disable(900),
      10: () => post!.delete(false),
      // Neither a building nor a nuke.
      12: () => a.buildUnit(UnitType.TransportShip, game.ref(9, 9), {}),
    };
    const before = new Sleeper(Infinity);
    const builder = new Sleeper(0, (tick) => {
      if (first === 0) first = tick;
      acts[tick - first]?.();
    });
    const after = new Sleeper(Infinity);
    game.addExecution(before, builder, after);
    executeTicks(game, 16);
    expect(before.ticks.map((t) => t - first)).toEqual([0, 3, 5, 7, 9, 11]);
    expect(after.ticks.map((t) => t - first)).toEqual([0, 2, 4, 6, 8, 10]);
  });

  test("one that goes away leaves the others at their own pace", async () => {
    const [game] = await twoCountries();
    const gone = new Sleeper(0);
    const naps = [3, 0, 5];
    const sleepers = naps.map((nap) => new Sleeper(nap));
    game.addExecution(gone, ...sleepers);
    executeTicks(game, 3);
    game.removeExecution(gone);
    executeTicks(game, 12);
    const first = sleepers[1].ticks[0];
    // All awake once when it went, then as before.
    expect(sleepers.map((s) => s.ticks.map((t) => t - first))).toEqual([
      [0, 2, 5, 8, 11],
      [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13],
      [0, 2, 7, 12],
    ]);
  });

  test("a game plays on the same as if nobody ever rested", async () => {
    const play = async (resting: boolean) => {
      const [game, a, b] = await twoCountries();
      if (!resting) game.rest = () => {};
      const built = new Map<string, Unit>();
      const place = (p: Player, type: UnitType, x: number, y: number) => {
        const unit = p.buildUnit(type, game.ref(x, y), {});
        built.set(`${type} ${x}`, unit);
        game.addExecution(structureExecution(unit));
      };
      for (const [p, x] of [
        [a, 10],
        [b, 100],
      ] as const) {
        place(p, UnitType.City, x, 10);
        place(p, UnitType.Farm, x + 10, 10);
        place(p, UnitType.Factory, x + 20, 10);
        place(p, UnitType.City, x + 30, 30);
        place(p, UnitType.Airport, x, 30);
        place(p, UnitType.DefensePost, x + 10, 30);
        place(p, UnitType.SAMLauncher, x + 20, 30);
        place(p, UnitType.MissileSilo, x, 50);
        place(p, UnitType.GoldMine, x + 10, 50);
        place(p, UnitType.Port, x + 20, 50);
        place(p, UnitType.CoastalBattery, x + 30, 50);
      }
      const acts: Record<number, () => void> = {
        40: () => built.get("Farm 20")!.delete(false),
        60: () =>
          game.addExecution(
            new NukeExecution(UnitType.AtomBomb, a, game.ref(120, 34)),
          ),
        61: () =>
          game.addExecution(
            new NukeExecution(UnitType.AtomBomb, b, game.ref(30, 34)),
          ),
        150: () => built.get("SAM Launcher 120")?.increaseLevel(),
        160: () => b.captureUnit(built.get("Factory 30")!),
        200: () => built.get("Airport 100")!.knockOut(30),
        220: () => place(a, UnitType.City, 44, 12),
        300: () =>
          game.addExecution(
            new NukeExecution(UnitType.HydrogenBomb, a, game.ref(110, 60)),
          ),
      };
      const story: unknown[] = [];
      let ticked = 0;
      for (let tick = 0; tick < 700; tick++) {
        acts[tick]?.();
        story.push([
          game.executeNextTick(),
          a.gold(),
          b.gold(),
          game.executions().map((e) => e.constructor.name),
        ]);
        ticked = game.executions().length;
      }
      expect(ticked).toBeGreaterThan(10);
      return { story, planes: game.unitCount(UnitType.CargoPlane) };
    };
    const awake = await play(false);
    const rested = await play(true);
    expect(rested.story).toEqual(awake.story);
    expect(rested.planes).toBe(awake.planes);
  }, 60_000);
});
