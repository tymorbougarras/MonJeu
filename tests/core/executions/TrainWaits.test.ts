import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { unpackMotionPlans } from "@sovnation/engine-lib/game/MotionPlans";
import { WorldEventKind } from "@sovnation/engine-lib/game/WorldEvents";
import { TrainExecution } from "@sovnation/engine/execution/TrainExecution";
import type { Game, Unit } from "@sovnation/engine/game/Game";
import { Railroad } from "@sovnation/engine/game/Railroad";
import { railShutUntil } from "@sovnation/engine/game/ShutRails";
import { TrainStation } from "@sovnation/engine/game/TrainStation";
import { worldEvents } from "@sovnation/engine/game/WorldEventState";
import { snapshotGame } from "@sovnation/engine/snapshot/GameSnapshot";
import { beforeEach, describe, expect, it } from "vitest";
import { MotionPlanResolver } from "../../../src/client/view/MotionPlanResolver";
import { rageAt } from "../../util/Events";
import { setup } from "../../util/Setup";
import { restoreTestGame } from "../../util/Snapshot";

/**
 * SovNation: a flood or a fire across the rails. Trains wait in the station
 * before, and the screens know it before they brake.
 */
let game: Game;
let stations: TrainStation[];
/** Where on the row the four towns are, and where the railroads begin. */
const TOWNS = [2, 40, 62, 92];
const ROW = 50;

beforeEach(async () => {
  game = await setup("plains", { instantBuild: true }, [
    new PlayerInfo("p1", PlayerType.Human, null, "p1"),
  ]);
  const player = game.player("p1")!;
  for (let x = 0; x < 100; x++) player.conquer(game.ref(x, ROW));
  stations = TOWNS.map((x) => {
    const city = player.buildUnit(UnitType.City, game.ref(x, ROW), {});
    const station = new TrainStation(game, city);
    game.railNetwork().stationManager().addStation(station);
    return station;
  });
  TOWNS.slice(1).forEach((x, i) => {
    const from = i === 0 ? TOWNS[0] : TOWNS[i] + 1;
    const tiles = Array.from({ length: x - from + 1 }, (_, k) =>
      game.ref(from + k, ROW),
    );
    const rail = new Railroad(stations[i], stations[i + 1], tiles, i + 1);
    stations[i].addRailroad(rail);
    stations[i + 1].addRailroad(rail);
  });
  game.executeNextTick();
  game.drainPackedMotionPlans();
});

/** What a screen makes of what it is told. */
class Screen {
  private readonly plans = new MotionPlanResolver();
  readonly pos = new Map<number, number>();
  told = 0;

  constructor(private readonly of: Game) {}

  see(): void {
    const packed = this.of.drainPackedMotionPlans();
    if (packed !== null) {
      const records = unpackMotionPlans(packed);
      this.told += records.filter((r) => r.kind === "holds").length;
      this.plans.applyRecords(records);
    }
    for (const id of this.plans.plannedUnitIds()) {
      const unit = this.of.unit(id);
      if (!unit) this.pos.delete(id);
      else if (!this.pos.has(id)) this.pos.set(id, unit.lastTile());
    }
    this.plans.advance(this.of.ticks(), {
      tileOf: (id) => (this.of.unit(id) ? this.pos.get(id) : undefined),
      move: (id, tile) => void this.pos.set(id, tile),
      rest: () => {},
    });
  }
}

function send(from = 0, to = 3): TrainExecution {
  const run = new TrainExecution(
    ...([game.railNetwork(), game.player("p1")!] as const),
    ...([stations[from], stations[to], 2] as const),
  );
  game.addExecution(run);
  return run;
}
const engines = (g = game): Unit[] =>
  g.units(UnitType.Train).filter((u) => u.trainType() === "Engine");
const column = (u: Unit, g = game) => g.x(u.tile());

/** Plays on, and checks that the screen has each train where it is. */
function play(ticks: number, screen: Screen, g = game) {
  for (let i = 0; i < ticks; i++) {
    g.executeNextTick();
    screen.see();
    for (const u of engines(g)) {
      expect(screen.pos.get(u.id()), `tick ${g.ticks()}`).toBe(u.tile());
    }
  }
}
/** A fire over the last railroad alone. */
const burns = (ticks: number) =>
  rageAt(game, WorldEventKind.ForestFire, game.ref(80, ROW), 10, ticks);

describe("a railroad that a fire cuts", () => {
  it("is shut from the first word of it until it is over", () => {
    const [first, , last] = TOWNS.slice(1).map((_, i) =>
      stations[i].getRailroadTo(stations[i + 1])!,
    );
    expect(railShutUntil(game, last)).toBe(0);
    const fire = burns(30);
    fire.startAt = game.ticks() + 20;
    expect(railShutUntil(game, last)).toBe(fire.endAt);
    expect(railShutUntil(game, first)).toBe(0);
    for (let i = 0; i < 30; i++) game.executeNextTick();
    expect(railShutUntil(game, last)).toBe(0);
  });

  it("sends no train until then", () => {
    burns(20);
    send();
    game.executeNextTick();
    game.executeNextTick();
    expect(engines()).toHaveLength(0);
    // Elsewhere they go.
    send(0, 2);
    game.executeNextTick();
    game.executeNextTick();
    expect(engines()).toHaveLength(1);
    for (let i = 0; i < 20; i++) game.executeNextTick();
    send();
    game.executeNextTick();
    game.executeNextTick();
    expect(engines()).toHaveLength(2);
  });
});

describe("a train under way", () => {
  it("waits in the station before, and goes on after", () => {
    const screen = new Screen(game);
    const run = send();
    play(5, screen);
    const { endAt } = burns(100);
    play(60, screen);
    expect(screen.told).toBe(1);
    const [engine] = engines();
    // At the very start of the railroad that burns: it has seen its station.
    expect(column(engine)).toBe(TOWNS[2] + 1);
    expect(run.tradeStopsVisited()).toBe(2);
    play(endAt - game.ticks(), screen);
    expect(column(engine)).toBe(TOWNS[2] + 1);
    play(3, screen);
    expect(column(engine)).toBe(TOWNS[2] + 7);
    play(20, screen);
    expect(run.isActive()).toBe(false);
    expect(run.tradeStopsVisited()).toBe(3);
  });

  it("goes on when it is too near to stop", () => {
    const screen = new Screen(game);
    const run = send();
    // Ten tiles or so before that station.
    play(29, screen);
    expect(column(engines()[0])).toBeGreaterThan(TOWNS[2] - 14);
    burns(100);
    play(30, screen);
    expect(screen.told).toBe(0);
    expect(run.isActive()).toBe(false);
  });

  it("waits for longer when another fire follows", () => {
    const screen = new Screen(game);
    send();
    play(5, screen);
    burns(60);
    play(50, screen);
    const { endAt } = burns(80);
    play(endAt - game.ticks(), screen);
    expect(screen.told).toBe(2);
    expect(column(engines()[0])).toBe(TOWNS[2] + 1);
    play(2, screen);
    expect(column(engines()[0])).toBe(TOWNS[2] + 5);
  });

  it("stands behind the one that waits already", () => {
    const screen = new Screen(game);
    send();
    play(12, screen);
    send();
    play(4, screen);
    const { endAt } = burns(120);
    play(60, screen);
    const [first, second] = engines();
    expect(column(first)).toBe(TOWNS[2] + 1);
    expect(column(second)).toBe(TOWNS[2] + 1 - 20);
    play(endAt - game.ticks() + 5, screen);
    expect(column(first) - column(second)).toBe(20);
    expect(column(second)).toBeGreaterThan(TOWNS[2] - 12);
  });

  it("still waits when the game is saved and resumed", async () => {
    const screen = new Screen(game);
    send();
    play(5, screen);
    const { endAt } = burns(100);
    play(10, screen);
    for (const ticks of [0, 50]) {
      play(ticks, screen);
      const again = await restoreTestGame(snapshotGame(game), "plains");
      again.queueViewResync();
      const other = new Screen(again);
      play(endAt - game.ticks(), other, again);
      expect(column(engines(again)[0], again)).toBe(TOWNS[2] + 1);
      play(4, other, again);
      expect(column(engines(again)[0], again)).toBe(TOWNS[2] + 9);
    }
    expect(worldEvents(game)).toHaveLength(1);
  });
});
