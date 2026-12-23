import {
  MessageType,
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import { GameMapType } from "@sovnation/engine-api/game/Maps.gen";
import { STRIKE_KNOCKOUT_TICKS } from "@sovnation/engine-lib/game/StrikeRules";
import {
  ActiveWorldEvent,
  WORLD_EVENT_FIRST_SECONDS,
  WORLD_EVENT_WARNING_TICKS,
  WORLD_EVENTS,
  WorldEventKind,
  worldEventArmySpeed,
  worldEventFlagAt,
} from "@sovnation/engine-lib/game/WorldEvents";
import { PlayerExecution } from "@sovnation/engine/execution/PlayerExecution";
import { WorldEventsExecution } from "@sovnation/engine/execution/WorldEventsExecution";
import { Game, Player } from "@sovnation/engine/game/Game";
import { worldEvents } from "@sovnation/engine/game/WorldEventState";
import { setup } from "./util/Setup";
import { diffSnapshots, roundTrip } from "./util/Snapshot";
import { executeTicks } from "./util/utils";

/**
 * World events, on big_plains (200×200, all land) played as the Earth map.
 * Each test plants an event of a given kind in the middle of the map.
 */
let game: Game;
let me: Player;
let exec: WorldEventsExecution;

function plant(kind: WorldEventKind): ActiveWorldEvent {
  const now = game.ticks();
  const info = WORLD_EVENTS[kind];
  const e: ActiveWorldEvent = {
    id: 1000 + kind,
    kind,
    region: 0,
    tile: game.ref(100, 100),
    radius: info.radius === 0 ? 0 : 40,
    warnAt: now,
    startAt: now + WORLD_EVENT_WARNING_TICKS,
    endAt: now + WORLD_EVENT_WARNING_TICKS + info.seconds * 10,
  };
  worldEvents(game).push(e);
  return e;
}

function runUntil(tick: number): void {
  while (game.ticks() < tick) game.executeNextTick();
}

describe("world events", () => {
  beforeEach(async () => {
    game = await setup(
      "big_plains",
      { gameMap: GameMapType.World4000, instantBuild: true },
      [new PlayerInfo("me", PlayerType.Human, null, "me_id")],
    );
    me = game.player("me_id");
    for (let x = 60; x < 140; x++) {
      for (let y = 60; y < 140; y++) me.conquer(game.ref(x, y));
    }
    exec = new WorldEventsExecution(42);
    game.addExecution(exec, new PlayerExecution(me));
    executeTicks(game, 2);
  });

  test("are on for the Earth map unless the host turns them off", () => {
    expect(game.config().worldEvents()).toBe(true);
    expect(exec.isActive()).toBe(true);
  });

  test("the first one is announced, then strikes after the warning", () => {
    const start = game.ticks();
    let first: ActiveWorldEvent | null = null;
    // A draw on all-land big_plains misses when it picks a sea event.
    const limit = start + (WORLD_EVENT_FIRST_SECONDS + 3000) * 10;
    while (first === null && game.ticks() < limit) {
      executeTicks(game, 10);
      first = worldEvents(game)[0] ?? null;
    }
    expect(first).not.toBeNull();
    expect(first!.warnAt).toBeGreaterThanOrEqual(
      start + WORLD_EVENT_FIRST_SECONDS * 10 - 2,
    );
    expect(first!.startAt).toBe(first!.warnAt + WORLD_EVENT_WARNING_TICKS);
    const info = WORLD_EVENTS[first!.kind];
    if (info.surface === "land") expect(game.isLand(first!.tile)).toBe(true);
  });

  test("an update tells the client at each phase", () => {
    const e = plant(WorldEventKind.Heatwave);
    runUntil(e.startAt + 1);
    let sawEnd = false;
    while (game.ticks() <= e.endAt) {
      const u = game.executeNextTick();
      if (
        u[GameUpdateType.WorldEvent].some((x) => x.id === e.id && x.phase === 2)
      ) {
        sawEnd = true;
      }
    }
    expect(sawEnd).toBe(true);
    expect(worldEvents(game)).not.toContain(e);
  });

  test("a heatwave slows troop growth in its zone, mildly", () => {
    // Growth over 30 s without, then with the heatwave, from the same troops.
    me.setTroops(50_000);
    executeTicks(game, 300);
    const calm = me.troops() - 50_000;
    const e = plant(WorldEventKind.Heatwave);
    runUntil(e.startAt + 1);
    me.setTroops(50_000);
    executeTicks(game, 300);
    const grown = me.troops() - 50_000;
    expect(grown).toBeLessThan(calm * 0.9);
    // Noticeable, not crippling: still most of the growth.
    expect(grown).toBeGreaterThan(calm * 0.5);
  });

  test("an epidemic costs a few percent of the troops, no more", () => {
    me.setTroops(100_000);
    const e = plant(WorldEventKind.Epidemic);
    runUntil(e.endAt + 1);
    // Growth offsets part of it; the loss is capped near troopLoss (6%).
    expect(me.troops()).toBeGreaterThan(90_000);
  });

  test("a market crash takes a tenth of everyone's gold", () => {
    me.addGold(1_000_000n);
    const e = plant(WorldEventKind.MarketCrash);
    runUntil(e.startAt - 1);
    const before = me.gold();
    game.executeNextTick();
    game.executeNextTick();
    expect(me.gold()).toBeLessThan(before);
    expect(me.gold()).toBeGreaterThan((before * 85n) / 100n);
  });

  test("a port strike closes ports only in its zone and only while it rages", () => {
    const e = plant(WorldEventKind.PortStrike);
    const inZone = game.ref(110, 100);
    const outside = game.ref(10, 10);
    const now = () => game.ticks();
    expect(
      worldEventFlagAt(game, worldEvents(game), inZone, now(), "closesPorts"),
    ).toBe(false); // still a warning
    runUntil(e.startAt + 1);
    const events = worldEvents(game);
    expect(worldEventFlagAt(game, events, inZone, now(), "closesPorts")).toBe(
      true,
    );
    expect(worldEventFlagAt(game, events, outside, now(), "closesPorts")).toBe(
      false,
    );
    runUntil(e.endAt + 1);
    expect(worldEventFlagAt(game, events, inZone, now(), "closesPorts")).toBe(
      false,
    );
  });

  test("a sandstorm halves army marches inside it", () => {
    const e = plant(WorldEventKind.Sandstorm);
    runUntil(e.startAt + 1);
    expect(
      worldEventArmySpeed(
        game,
        worldEvents(game),
        game.ref(100, 100),
        game.ticks(),
      ),
    ).toBe(0.5);
    expect(
      worldEventArmySpeed(
        game,
        worldEvents(game),
        game.ref(5, 5),
        game.ticks(),
      ),
    ).toBe(1);
  });

  test("a storm damages warships but never sinks them", () => {
    const ship = me.buildUnit(UnitType.Warship, game.ref(100, 100), {
      patrolTile: game.ref(100, 100),
    });
    const max = game.unitInfo(UnitType.Warship).maxHealth!;
    const e = plant(WorldEventKind.SeaStorm);
    runUntil(e.endAt + 1);
    expect(ship.isActive()).toBe(true);
    expect(ship.health()).toBeLessThan(max);
    expect(ship.health()).toBeGreaterThanOrEqual(Math.floor(max * 0.3));
  });

  test("an earthquake takes a level off at most two structures", () => {
    vi.spyOn(game.config(), "structureMinDist").mockReturnValue(3);
    const cities = [0, 1, 2, 3].map((i) => {
      const c = me.buildUnit(UnitType.City, game.ref(90 + i * 6, 100), {});
      c.increaseLevel();
      return c;
    });
    const e = plant(WorldEventKind.Earthquake);
    runUntil(e.startAt + 2);
    const levels = cities.map((c) => c.level());
    expect(levels.filter((l) => l === 1)).toHaveLength(2);
    expect(cities.every((c) => c.isActive())).toBe(true);
  });

  test("an earthquake stops what has no level to lose, and its owner knows", () => {
    vi.spyOn(game.config(), "structureMinDist").mockReturnValue(3);
    const told = vi.spyOn(game, "displayMessage");
    const small = me.buildUnit(UnitType.City, game.ref(90, 100), {});
    const big = me.buildUnit(UnitType.Factory, game.ref(100, 100), {});
    big.increaseLevel();
    executeTicks(game, 5);
    const e = plant(WorldEventKind.Earthquake);
    runUntil(e.startAt + 2);
    for (const unit of [small, big]) {
      expect(unit.isActive()).toBe(true);
      expect(unit.level()).toBe(1);
      expect(unit.isUnderConstruction()).toBe(true);
    }
    expect(told).toHaveBeenCalledExactlyOnceWith(
      "events_display.buildings_shaken",
      MessageType.WORLD_EVENT,
      "me_id",
      undefined,
      { count: 2, broken: 1, seconds: STRIKE_KNOCKOUT_TICKS / 10 },
      undefined,
      undefined,
      expect.any(Number),
    );
    executeTicks(game, STRIKE_KNOCKOUT_TICKS + 1);
    expect(small.isUnderConstruction()).toBe(false);
  });

  test("a coup takes at most 2% of the victim's land", () => {
    const owned = me.numTilesOwned();
    const e = plant(WorldEventKind.Coup);
    runUntil(e.startAt + 2);
    const lost = owned - me.numTilesOwned();
    expect(lost).toBeGreaterThan(0);
    expect(lost).toBeLessThanOrEqual(Math.floor(owned * 0.02));
  });

  test("whoever loses land to a coup is told, buildings included", () => {
    me.buildUnit(UnitType.City, game.ref(100, 100), {});
    const told = vi.spyOn(game, "displayMessage");
    const owned = me.numTilesOwned();
    const e = plant(WorldEventKind.Coup);
    e.radius = 5;
    runUntil(e.startAt + 2);
    const tiles = owned - me.numTilesOwned();
    expect(told.mock.calls.map((c) => [c[0], c[4]])).toEqual([
      ["events_display.coup_lost", { tiles, buildings: 1 }],
    ]);
    told.mockRestore();
  });

  test("events survive a snapshot round trip", async () => {
    const e = plant(WorldEventKind.Heatwave);
    runUntil(e.startAt + 5);
    const { bytes, again, restored } = await roundTrip(game, "big_plains");
    expect(diffSnapshots(bytes, again)).toEqual([]);
    expect(worldEvents(restored).map((x) => x.id)).toEqual([e.id]);
  });
});
