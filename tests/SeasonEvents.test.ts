import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  Difficulty,
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  GameUpdateType,
  type GameUpdateViewData,
} from "@sovnation/engine-api/game/GameUpdates";
import { HARVEST_GOLD, harvestDay } from "@sovnation/engine-lib/game/Harvest";
import { Monsoon, riversOf } from "@sovnation/engine-lib/game/Rivers";
import {
  Ground,
  isFlooded,
  seasonAt,
  YEAR_TICKS,
  yearTickAt,
} from "@sovnation/engine-lib/game/Seasons";
import {
  type ActiveWorldEvent,
  ClosedBy,
  eventCentre,
  inSeason,
  inWorldEvent,
  WATER_TURNS_TICKS,
  waterOf,
  WORLD_EVENT_WARNING_TICKS,
  WORLD_EVENTS,
  WorldEventKind,
} from "@sovnation/engine-lib/game/WorldEvents";
import { AircraftCarrierExecution } from "@sovnation/engine/execution/air/AircraftCarrierExecution";
import { AttackExecution } from "@sovnation/engine/execution/AttackExecution";
import { FarmExecution } from "@sovnation/engine/execution/FarmExecution";
import { MoveWarshipExecution } from "@sovnation/engine/execution/MoveWarshipExecution";
import { SeasonExecution } from "@sovnation/engine/execution/SeasonExecution";
import { TransportShipExecution } from "@sovnation/engine/execution/TransportShipExecution";
import { WarshipExecution } from "@sovnation/engine/execution/WarshipExecution";
import { WorldEventsExecution } from "@sovnation/engine/execution/WorldEventsExecution";
import type { Game, Player } from "@sovnation/engine/game/Game";
import { Railroad } from "@sovnation/engine/game/Railroad";
import { railShutUntil } from "@sovnation/engine/game/ShutRails";
import { worldEvents } from "@sovnation/engine/game/WorldEventState";
import { beforeEach, describe, expect, test } from "vitest";
import { LiveWorldEvents } from "../src/client/view/LiveWorldEvents";
import { SeaIce } from "../src/client/view/SeaIce";
import { seasonEventAt } from "../src/client/view/SeasonEvents";
import { rageAt } from "./util/Events";
import { executeTicks } from "./util/utils";
import {
  AMAZON_RAINS,
  type CalendarConfig,
  DEEP_WINTER,
  MONSOON,
  resumed,
  setupSeasons,
  SUMMER,
  tileNear,
  turnTo,
} from "./util/Winter";

/**
 * SovNation: what the seasons do besides ice and snow (monsoons, harvests)
 * and the weather that comes with them, on the real Earth.
 */
let game: Game;
let me: Player;
let them: Player;
let events: WorldEventsExecution;

beforeEach(async () => {
  game = await setupSeasons([
    new PlayerInfo("me", PlayerType.Human, "me_client", "me_id"),
    new PlayerInfo("them", PlayerType.Human, "them_client", "them_id"),
  ]);
  me = game.player("me_id");
  them = game.player("them_id");
  events = new WorldEventsExecution(7);
  game.addExecution(events, new SeasonExecution());
  executeTicks(game, 2);
});

const rivers = () => riversOf(game.map());
/** Which row of the banks that land is in, 0 for the rest of the land. */
const rank = (t: TileRef) =>
  game.isLand(t) ? rivers().rank(rivers().cellOf(t)) : 0;
const isRiver = (t: TileRef) =>
  game.isWater(t) && rivers().isRiver(rivers().cellOf(t));

const MISSISSIPPI: [number, number] = [-91, 34.5];
const GANGES: [number, number] = [82, 25.5];

/** Every land tile within `radius` of a place, by hand: `whose` says to whom
 *  it goes. */
function share(
  [lon, lat]: [number, number],
  radius: number,
  whose: (t: TileRef) => Player | null,
): TileRef {
  const centre = tileNear(game, lon, lat, isRiver);
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const x = game.x(centre) + dx;
      const y = game.y(centre) + dy;
      if (dx * dx + dy * dy > radius * radius) continue;
      if (!game.isValidCoord(x, y)) continue;
      const t = game.ref(x, y);
      if (game.isLand(t)) whose(t)?.conquer(t);
    }
  }
  return centre;
}

function attack(troops: number) {
  me.setTroops(troops * 2);
  them.setTroops(1000);
  game.addExecution(
    new AttackExecution(troops, me, them.id(), null, true, null),
  );
}

/** What people were told while `ticks` went by. */
function heard(ticks: number): string[] {
  const words: string[] = [];
  for (let i = 0; i < ticks; i++) {
    for (const m of game.executeNextTick()[GameUpdateType.DisplayEvent]) {
      const who = game.playerBySmallID(m.playerID!) as Player;
      words.push(`${who.id()}:${m.message}`);
    }
  }
  return words;
}

/** Launches an event there, and waits until it rages. */
function rage(kind: WorldEventKind, at: TileRef): ActiveWorldEvent {
  expect(events.force(kind, game.ticks(), at)).toBe(null);
  const e = worldEvents(game).find((x) => x.kind === kind)!;
  executeTicks(game, WORLD_EVENT_WARNING_TICKS + WATER_TURNS_TICKS + 2);
  return e;
}

const finish = (e: ActiveWorldEvent) =>
  executeTicks(game, e.endAt - game.ticks() + WATER_TURNS_TICKS + 2);

const troopsAll = (p: Player) =>
  p.troops() + p.outgoingAttacks().reduce((sum, a) => sum + a.troops(), 0);

describe("the rivers", () => {
  test("are told from the seas, and their banks from the land around", () => {
    for (const [lon, lat] of [MISSISSIPPI, GANGES, [-60, -3.2], [31, 27]]) {
      const river = tileNear(game, lon, lat, isRiver, 12);
      expect(
        game.map().neighbors(river).length,
        `river at ${lon}, ${lat}`,
      ).toBe(4);
      const bank = tileNear(game, lon, lat, (t) => rank(t) === 1, 12);
      expect(game.isLand(bank)).toBe(true);
    }
    for (const [lon, lat] of [
      [0, 45.5],
      [-30, 40],
      [18, 35],
      [70, 15],
    ]) {
      const near = tileNear(game, lon, lat, (t) => game.magnitude(t) > 5);
      expect(isRiver(near), `sea at ${lon}, ${lat}`).toBe(false);
    }
  });
});

describe("the rails along a river", () => {
  /** Forty tiles across it. */
  const across = ([lon, lat]: [number, number]) => {
    const river = tileNear(game, lon, lat, isRiver);
    const [x, y] = [game.x(river), game.y(river)];
    const tiles = Array.from({ length: 40 }, (_, i) => game.ref(x - 20 + i, y));
    return new Railroad(null!, null!, tiles, 1);
  };

  test("are shut by a flood, from the first word of it on", () => {
    const river = tileNear(game, ...MISSISSIPPI, isRiver);
    const rail = across(MISSISSIPPI);
    expect(railShutUntil(game, rail)).toBe(0);
    expect(events.force(WorldEventKind.Flood, game.ticks(), river)).toBe(null);
    const [flood] = worldEvents(game);
    expect(flood.startAt).toBeGreaterThan(game.ticks());
    expect(railShutUntil(game, rail)).toBe(flood.endAt);
    expect(railShutUntil(game, across(GANGES))).toBe(0);
    finish(flood);
    expect(railShutUntil(game, rail)).toBe(0);
  });

  test("stay open in a monsoon, which lasts for months", () => {
    turnTo(game, MONSOON);
    const bank = tileNear(game, ...GANGES, (t) => rank(t) === 1);
    expect(game.closedGround(bank)).toBe(ClosedBy.Flood);
    expect(railShutUntil(game, across(GANGES))).toBe(0);
  });
});

describe("the monsoons", () => {
  const banks = (lon: number, lat: number) =>
    tileNear(game, lon, lat, (t) => rank(t) === 1);

  test("drown the banks each in its months, and nobody's first year", () => {
    const wet = (lon: number, lat: number, minute: number, shift = 1) =>
      isFlooded(
        game.map(),
        banks(lon, lat),
        seasonAt(Math.round(minute * 600), shift),
      );
    expect(wet(...GANGES, MONSOON)).toBe(true);
    expect(wet(...GANGES, AMAZON_RAINS)).toBe(false);
    expect(wet(-60, -3.2, AMAZON_RAINS)).toBe(true);
    expect(wet(-60, -3.2, MONSOON)).toBe(false);
    // The same months of the year before.
    expect(wet(...GANGES, MONSOON - 20, 0)).toBe(false);
    expect(wet(...GANGES, MONSOON, 0)).toBe(true);
    // Never where no monsoon blows.
    for (let minute = 0; minute < 40; minute += 0.4) {
      if (wet(...MISSISSIPPI, minute)) expect.unreachable(`minute ${minute}`);
    }
  });

  test("leave no way along the water, on the land of a cell half river", () => {
    const map = game.map();
    const season = seasonAt(Math.round(MONSOON * 600), 1);
    let banksSeen = 0;
    let open = 0;
    const [cx, cy] = [map.x(banks(...GANGES)), map.y(banks(...GANGES))];
    for (let y = cy - 40; y <= cy + 40; y++) {
      for (let x = cx - 60; x <= cx + 60; x++) {
        const t = map.ref(x, y);
        // The plain at the water's edge.
        if (!map.isLand(t) || map.magnitude(t) >= 10) continue;
        if (rivers().monsoonAt(t) !== Monsoon.Asia) continue;
        if (!map.neighbors(t).some(isRiver)) continue;
        banksSeen++;
        if (!isFlooded(map, t, season)) open++;
      }
    }
    expect(banksSeen).toBeGreaterThan(50);
    expect(open).toBe(0);
  });

  test("rise little by little, and go down the same way", () => {
    const map = game.map();
    let last = 0;
    let top = 0;
    let steps = 0;
    const deep = tileNear(game, ...GANGES, (t) => rank(t) === 4);
    for (let tick = 20 * 600; tick < 40 * 600; tick += 50) {
      const now = seasonAt(tick, 1).flood[Monsoon.Asia];
      expect(Math.abs(now - last)).toBeLessThanOrEqual(1);
      if (now !== last) steps++;
      top = Math.max(top, now);
      expect(isFlooded(map, deep, seasonAt(tick, 1))).toBe(now === 4);
      last = now;
    }
    expect(top).toBe(4);
    expect(steps).toBe(8);
  });

  test("keep attacks on foot away until the water has gone", () => {
    turnTo(game, MONSOON);
    executeTicks(game, 1);
    // Mine as far as the water, theirs under it.
    share(GANGES, 14, (t) => (rank(t) > 0 ? them : me));
    executeTicks(game, 1);
    const theirs = them.numTilesOwned();
    const bank = tileNear(game, ...GANGES, (t) => rank(t) === 1);
    expect(game.closedGround(bank)).toBe(ClosedBy.Flood);
    expect(game.config().groundAt(game.map(), bank, game.ticks())).toBe(
      Ground.Flood,
    );
    attack(20_000);
    const before = me.troops();
    expect(heard(5)).toContain("me_id:events_display.attack_closed_flood");
    expect(them.numTilesOwned()).toBe(theirs);
    expect(me.outgoingAttacks()).toEqual([]);
    // Nobody died of it.
    expect(me.troops()).toBeGreaterThanOrEqual(before);

    turnTo(game, MONSOON + 6);
    executeTicks(game, 1);
    expect(game.closedGround(bank)).toBe(null);
    attack(20_000);
    executeTicks(game, 10);
    expect(them.numTilesOwned()).toBeLessThan(theirs);
  });

  test("stop an attack where the water begins, not on dry land", () => {
    turnTo(game, MONSOON);
    executeTicks(game, 1);
    const [lon, lat] = GANGES;
    const river = tileNear(game, lon, lat, isRiver);
    // All theirs but a corner; what isn't a bank falls.
    share(GANGES, 14, () => them);
    const corner = tileNear(
      game,
      lon + 3,
      lat + 3,
      (t) => game.owner(t) === them && rank(t) === 0,
    );
    me.conquer(corner);
    attack(60_000);
    executeTicks(game, 600);
    let dryLeft = 0;
    let taken = 0;
    for (const t of me.tiles()) if (rank(t) > 0) taken++;
    for (const t of them.tiles()) {
      if (
        rank(t) === 0 &&
        game
          .map()
          .neighbors(t)
          .some((n) => game.owner(n) === me)
      ) {
        dryLeft++;
      }
    }
    expect(taken).toBe(0);
    expect(dryLeft).toBe(0);
    expect(game.isWater(river)).toBe(true);
  });

  test("let troops land from the water", () => {
    turnTo(game, MONSOON);
    executeTicks(game, 1);
    share([90.5, 23.5], 10, (t) => (rank(t) > 0 ? them : null));
    const beach = tileNear(
      game,
      90.5,
      23.5,
      (t) =>
        game.owner(t) === them &&
        rank(t) > 0 &&
        game.isShore(t) &&
        game.neighbors(t).some((n) => game.isWater(n)),
    );
    const from = tileNear(
      game,
      89,
      21.5,
      (t) => game.isShore(t) && !game.hasOwner(t) && game.isOceanShore(t),
    );
    me.conquer(from);
    me.setTroops(50_000);
    them.setTroops(100);
    expect(me.canBuild(UnitType.TransportShip, beach)).not.toBe(false);
    game.addExecution(new TransportShipExecution(me, beach, 20_000, true));
    let landed = false;
    for (let i = 0; i < 900 && !landed; i++) {
      game.executeNextTick();
      landed = [...me.tiles()].some((t) => t !== from && rank(t) > 0);
    }
    expect(landed).toBe(true);
    const held = me.numTilesOwned();
    executeTicks(game, 20);
    expect(me.numTilesOwned()).toBeGreaterThan(held);
  });

  test("are told to whom they drown, as they come and as they go", () => {
    share(GANGES, 6, () => me);
    share(MISSISSIPPI, 6, () => them);
    /** Around the first day of that month, or `early` ticks before. */
    const told = (month: number, early = 0) => {
      const config = game.config() as CalendarConfig;
      config.shift +=
        (month - 1) * 1_000 -
        early -
        3 -
        yearTickAt(game.ticks(), config.shift);
      // Of any year but the first.
      config.shift += 2 * YEAR_TICKS;
      return heard(6).filter((w) => w.includes("monsoon"));
    };
    // Half a minute ahead: time to finish an attack or to throw a bridge.
    expect(told(6, 300)).toEqual(["me_id:events_display.monsoon_soon_asia"]);
    expect(told(6)).toEqual(["me_id:events_display.monsoon"]);
    expect(told(8)).toEqual([]);
    expect(told(10)).toEqual(["me_id:events_display.monsoon_ends"]);
  });
});

describe("a drought", () => {
  test("empties the river: armies cross, ships wait, then the water comes back", () => {
    const river = tileNear(game, ...MISSISSIPPI, isRiver);
    // Each a shore, with land between them nowhere.
    const shore = (p: Player, dx: number) => {
      const from = tileNear(game, MISSISSIPPI[0] + dx, MISSISSIPPI[1], (t) =>
        game.isLand(t),
      );
      const queue = [from];
      const seen = new Set(queue);
      for (const t of queue) {
        p.conquer(t);
        for (const n of game.neighbors(t)) {
          if (seen.has(n) || !game.isLand(n)) continue;
          if (game.euclideanDistSquared(river, n) > 12 ** 2) continue;
          seen.add(n);
          queue.push(n);
        }
      }
    };
    shore(me, 1);
    shore(them, -1);
    expect(me.sharesBorderWith(them)).toBe(false);
    const ship = me.buildUnit(UnitType.TradeShip, river, {
      targetUnit: them.buildUnit(
        UnitType.Port,
        tileNear(game, ...MISSISSIPPI, (t) => game.owner(t) === them),
        {},
      ),
    });
    const ways = () => {
      let n = 0;
      me.borderTiles().forEach((t) => {
        for (const far of game.crossings(t)) {
          if (game.owner(far) === them) n++;
        }
      });
      return n;
    };
    expect(ways()).toBe(0);
    expect(game.isClosedWater(ship.tile())).toBe(false);
    expect(events.force(WorldEventKind.Drought, game.ticks(), river)).toBe(
      null,
    );
    const e = worldEvents(game)[0];
    const words = heard(WORLD_EVENT_WARNING_TICKS + 60);
    expect(words).toContain("me_id:events_display.ships_aground");
    expect(words).toContain("me_id:events_display.river_front");
    expect(ways()).toBeGreaterThan(5);
    expect(game.isClosedWater(ship.tile())).toBe(true);
    expect(game.isSolidIce(ship.tile())).toBe(false);
    const late = heard(e.endAt - game.ticks() + 20);
    expect(late).toContain("me_id:events_display.river_front_ends");
    expect(late).toContain("me_id:events_display.ships_freed");
    expect(ways()).toBe(0);
    expect(game.isClosedWater(ship.tile())).toBe(false);

    // The next one lets them attack.
    rage(WorldEventKind.Drought, river);
    const theirs = them.numTilesOwned();
    attack(20_000);
    executeTicks(game, 20);
    expect(them.numTilesOwned()).toBeLessThan(theirs);
  });

  test("no warship or carrier sails over the river bed", () => {
    const river = tileNear(game, ...MISSISSIPPI, isRiver);
    const gulf = tileNear(
      game,
      -90,
      27,
      (t) => game.isOcean(t) && game.magnitude(t) > 3,
    );
    expect(game.joinedInSummer(river, gulf)).toBe(true);
    const launch = (type: UnitType, at: TileRef) => {
      const ship = me.buildUnit(type, at, { patrolTile: at } as never);
      game.addExecution(
        type === UnitType.Warship
          ? new WarshipExecution(ship)
          : new AircraftCarrierExecution(ship),
      );
      return ship;
    };
    const carrier = launch(UnitType.AircraftCarrier, river);
    const e = rage(WorldEventKind.Drought, river);
    const stuck = launch(UnitType.Warship, river);
    const sent = launch(UnitType.Warship, gulf);
    executeTicks(game, 2);
    const ships = [carrier, stuck, sent];
    expect(ships.map((s) => game.isDryBed(s.tile()))).toEqual([
      true,
      true,
      false,
    ]);
    for (const [ship, to] of [
      [carrier, gulf],
      [stuck, gulf],
      [sent, river],
    ] as const) {
      game.addExecution(new MoveWarshipExecution(me, [ship.id()], to));
    }
    const from = ships.map((s) => s.tile());
    while (game.ticks() < e.endAt - 1) {
      expect(heard(1)).not.toContain("me_id:events_display.ships_freed");
      expect(carrier.tile()).toBe(from[0]);
      expect(stuck.tile()).toBe(from[1]);
      expect(game.isDryBed(sent.tile())).toBe(false);
    }
    expect(sent.tile()).not.toBe(from[2]);
    // The water is back: on they go.
    let closest = Infinity;
    for (let i = 0; i < 250; i++) {
      game.executeNextTick();
      closest = Math.min(closest, game.manhattanDist(stuck.tile(), gulf));
    }
    // Beside the post of the ship that lies there already.
    expect(game.manhattanDist(carrier.tile(), gulf)).toBeLessThan(20);
    expect(closest).toBeLessThan(20);
  });

  test("lasts through a save", async () => {
    const river = tileNear(game, ...MISSISSIPPI, isRiver);
    const e = rage(WorldEventKind.Drought, river);
    expect(game.isClosedWater(river)).toBe(true);
    const again = await resumed(game);
    expect(worldEvents(again)).toEqual([e]);
    expect(again.isClosedWater(river)).toBe(true);
    for (const g of [game, again]) {
      executeTicks(g, e.endAt - g.ticks() + WATER_TURNS_TICKS + 2);
      expect(g.isClosedWater(river)).toBe(false);
    }
  });

  test("closes none of the sea around", () => {
    const e = rage(
      WorldEventKind.Drought,
      tileNear(game, -90, 30.5, (t) => game.isLand(t)),
    );
    let seas = 0;
    for (const cell of waterOf(game.map(), e)) {
      if (!rivers().isRiver(cell)) seas++;
    }
    expect(seas).toBe(0);
    for (let t = 0; t < game.width() * game.height(); t++) {
      if (game.isWater(t) && game.magnitude(t) > 5 && game.isClosedWater(t)) {
        if (game.map().y(t) < game.height() * 0.8 && game.map().y(t) > 300) {
          expect.unreachable(`tile ${t}`);
        }
      }
    }
  });
});

describe("a cold wave", () => {
  test("freezes a strait that stays open in a common winter", () => {
    turnTo(game, DEEP_WINTER);
    executeTicks(game, 2);
    const sound = tileNear(
      game,
      12.7,
      55.8,
      (t) => game.isWater(t) && game.magnitude(t) <= 2,
    );
    expect(game.isSolidIce(sound)).toBe(false);
    const count = () => {
      const open = game.footWays()!;
      let n = 0;
      for (let way = 0; way < open.size; way++) if (open.open(way)) n++;
      return n;
    };
    const before = count();
    const e = rage(WorldEventKind.SeaIce, sound);
    expect(game.isSolidIce(sound)).toBe(true);
    expect(game.isClosedWater(sound)).toBe(true);
    expect(count()).toBeGreaterThan(before + 10);
    // It breaks like any ice.
    game.breakIce(sound, 6, UnitType.AtomBomb);
    executeTicks(game, 25);
    expect(game.isBrokenIce(sound)).toBe(true);
    expect(game.isClosedWater(sound)).toBe(false);
    finish(e);
    expect(game.isBrokenIce(sound)).toBe(false);
    expect(game.isSolidIce(sound)).toBe(false);
    expect(count()).toBeLessThanOrEqual(before);
  });
});

describe("sand and fire", () => {
  test.each([
    [WorldEventKind.Sandstorm, ClosedBy.Sandstorm, "sandstorm"],
    [WorldEventKind.ForestFire, ClosedBy.Fire, "fire"],
  ])("close the land to every attack (%s)", (kind, by, word) => {
    const land = tileNear(game, 8, 25, (t) => game.isLand(t));
    const x0 = game.x(land);
    const y0 = game.y(land);
    for (let y = y0 - 5; y <= y0 + 5; y++) {
      for (let x = x0 - 5; x <= x0 + 5; x++) {
        (x < x0 ? me : them).conquer(game.ref(x, y));
      }
    }
    const e = rage(kind, land);
    expect(game.closedGround(land)).toBe(by);
    const theirs = them.numTilesOwned();
    attack(20_000);
    const troops = me.troops();
    const said = heard(5);
    expect(
      said.filter((m) => m === `me_id:events_display.attack_closed_${word}`),
    ).toHaveLength(1);
    expect(them.numTilesOwned()).toBe(theirs);
    // Nobody set out, and there is no war for it.
    expect(me.troops()).toBeGreaterThanOrEqual(troops);
    expect(game.wars().atWar(me, them)).toBe(false);
    expect(me.canTrade(them)).toBe(true);
    // Nor does anybody come out of it.
    them.setTroops(40_000);
    game.addExecution(
      new AttackExecution(20_000, them, me.id(), null, true, null),
    );
    expect(heard(5)).toContain(`them_id:events_display.attack_closed_${word}`);
    finish(e);
    expect(game.closedGround(land)).toBe(null);
    attack(20_000);
    executeTicks(game, 10);
    expect(them.numTilesOwned()).toBeLessThan(theirs);
  });
});

test("no city is founded under water nor in the flames, a post is", () => {
  me.addGold(100_000_000n);
  // Wide enough for the first dry land to be too far.
  const land = tileNear(game, 8, 25, (t) => game.isLand(t));
  const x0 = game.x(land);
  const y0 = game.y(land);
  for (let y = y0 - 25; y <= y0 + 25; y++) {
    for (let x = x0 - 25; x <= x0 + 25; x++) {
      if (game.isLand(game.ref(x, y))) me.conquer(game.ref(x, y));
    }
  }
  const city = (t: TileRef) => me.canBuild(UnitType.City, t);
  expect(city(land)).toBe(land);
  const edge = game.ref(x0 + 20, y0);
  rageAt(game, WorldEventKind.ForestFire, land, 18);
  expect(game.closedGround(land)).toBe(ClosedBy.Fire);
  expect(city(land)).toBe(false);
  expect(me.canBuild(UnitType.DefensePost, land)).toBe(land);
  // Near its edge the works move to the first sound land.
  const near = game.ref(x0 + 15, y0);
  const moved = city(near);
  expect(moved).not.toBe(false);
  expect(moved).not.toBe(near);
  expect(game.closedGround(moved as TileRef)).toBe(null);
  expect(city(edge)).toBe(edge);
});

describe("troops set down in a sandstorm", () => {
  test("fight on: they came by the sea or the sky", () => {
    const land = tileNear(game, 8, 25, (t) => game.isLand(t));
    for (let dy = -9; dy <= 9; dy++) {
      for (let dx = -9; dx <= 9; dx++) {
        them.conquer(game.ref(game.x(land) + dx, game.y(land) + dy));
      }
    }
    rage(WorldEventKind.Sandstorm, land);
    me.conquer(land);
    me.setTroops(40_000);
    const theirs = them.numTilesOwned();
    game.addExecution(
      new AttackExecution(20_000, me, them.id(), land, false, null),
    );
    executeTicks(game, 60);
    expect(them.numTilesOwned()).toBeLessThan(theirs);
  });
});

describe("a storm", () => {
  test("travels: it hurts ships on its way, there and then only", () => {
    const start = tileNear(game, -62, 15, (t) => game.isWater(t));
    const e = rage(WorldEventKind.Hurricane, start);
    expect(e.to).toBeDefined();
    const map = game.map();
    expect(eventCentre(map, e, e.startAt)).toBe(start);
    expect(eventCentre(map, e, e.endAt)).toBe(e.to);
    const half = (e.startAt + e.endAt) / 2;
    const way = eventCentre(map, e, half);
    expect(map.x(way)).toBeLessThan(map.x(start));
    expect(map.x(way)).toBeGreaterThan(map.x(e.to!));
    expect(inWorldEvent(map, e, start, e.startAt)).toBe(true);
    expect(inWorldEvent(map, e, start, e.endAt - 1)).toBe(false);
    expect(inWorldEvent(map, e, e.to!, e.endAt - 1)).toBe(true);
    const far = tileNear(
      game,
      -80,
      20,
      (t) => game.isWater(t) && inWorldEvent(map, e, t, e.endAt - 20),
    );
    const ship = me.buildUnit(UnitType.AircraftCarrier, far, {
      patrolTile: far,
    });
    const whole = ship.health();
    executeTicks(game, 100);
    expect(ship.health()).toBe(whole);
    executeTicks(game, e.endAt - game.ticks() + 2);
    expect(ship.health()).toBeLessThan(whole);
    expect(worldEvents(game)).toEqual([]);
  });
});

describe("the harvest", () => {
  /** A farm there, and the minute its harvest is due. */
  function farm(p: Player, lon: number, lat: number) {
    const at = tileNear(game, lon, lat, (t) => game.isLand(t));
    p.conquer(at);
    const unit = p.buildUnit(UnitType.Farm, at, {});
    game.addExecution(new FarmExecution(unit));
    executeTicks(game, 2);
    return { unit, day: harvestDay(game.map(), at, unit.id()) };
  }
  /** Turns the calendar to `before` ticks before that day of the year. */
  function wait(day: number, before: number) {
    const config = game.config() as CalendarConfig;
    config.shift += day - before - yearTickAt(game.ticks(), config.shift);
    // As the test panel does when it moves the calendar.
    game.wakeExecutions();
  }
  const gained = (p: Player, ticks: number) => {
    const before = p.gold();
    executeTicks(game, ticks);
    return Number(p.gold() - before);
  };

  test("is paid once a year, each region at the end of its summer", () => {
    const north = farm(me, 2, 47);
    const south = farm(me, -60, -34);
    const rice = farm(me, 82, 26);
    expect(north.day).toBeGreaterThanOrEqual(7_500);
    expect(north.day).toBeLessThan(8_500);
    expect(south.day).toBeLessThan(2_500);
    expect(rice.day).toBeGreaterThanOrEqual(9_000);
    south.unit.increaseLevel();
    for (const [{ day }, gold] of [
      [north, HARVEST_GOLD],
      [south, 2 * HARVEST_GOLD],
      [rice, HARVEST_GOLD],
    ] as const) {
      wait(day, 5);
      expect(gained(me, 3)).toBe(0);
      expect(gained(me, 6)).toBe(gold);
      expect(gained(me, 6)).toBe(0);
    }
  });

  test("is paid in a game resumed", async () => {
    const { day } = farm(me, 2, 47);
    wait(day, 5);
    const again = await resumed(game);
    const before = again.player("me_id").gold();
    executeTicks(again, 10);
    expect(Number(again.player("me_id").gold() - before)).toBe(HARVEST_GOLD);
  });

  test("goes to whoever holds the farm that day", () => {
    const { unit, day } = farm(me, 2, 47);
    them.captureUnit(unit);
    // A building taken is out of use for a while.
    while (unit.isUnderConstruction()) executeTicks(game, 10);
    wait(day, 5);
    const mine = me.gold();
    expect(gained(them, 10)).toBe(HARVEST_GOLD);
    expect(me.gold()).toBe(mine);
  });

  test("is lost to both when the farm changes hands as it is due", () => {
    const { unit, day } = farm(me, 2, 47);
    wait(day, 5);
    them.captureUnit(unit);
    const mine = me.gold();
    expect(gained(them, 10)).toBe(0);
    expect(me.gold()).toBe(mine);
  });

  test("waits for a farm that is off that day", async () => {
    const { unit, day } = farm(me, 2, 47);
    for (const stop of [() => unit.disable(300), () => unit.knockOut(300)]) {
      wait(day, 5);
      stop();
      expect(gained(me, 200)).toBe(0);
      // A save remembers it.
      const again = await resumed(game);
      const farmer = again.player("me_id");
      const had = farmer.gold();
      executeTicks(again, 200);
      expect(Number(farmer.gold() - had)).toBe(HARVEST_GOLD);
      expect(gained(me, 200)).toBe(HARVEST_GOLD);
      expect(gained(me, 200)).toBe(0);
    }
  });

  test("that waits is lost with the farm", () => {
    const { unit, day } = farm(me, 2, 47);
    wait(day, 5);
    unit.disable(300);
    executeTicks(game, 20);
    them.captureUnit(unit);
    const mine = me.gold();
    expect(gained(them, 600)).toBe(0);
    expect(me.gold()).toBe(mine);
  });

  test("waits for the men who are under arms", () => {
    const { day } = farm(me, 2, 47);
    wait(day, 5);
    let levied: number | null = 1_000;
    me.levied = () => levied;
    expect(gained(me, 50)).toBe(0);
    levied = null;
    expect(gained(me, 5)).toBe(HARVEST_GOLD);
  });

  test("is lost to a drought while it grows, for that year only", async () => {
    const { unit, day } = farm(me, 2, 47);
    wait(day, 1_000);
    expect(
      events.force(WorldEventKind.Drought, game.ticks(), unit.tile()),
    ).toBe(null);
    const words = heard(WORLD_EVENT_WARNING_TICKS + 5);
    expect(words).toContain("me_id:events_display.harvest_ruined_drought");
    expect(words).not.toContain(
      "them_id:events_display.harvest_ruined_drought",
    );
    wait(day, 5);
    // A save remembers it.
    const again = await resumed(game);
    const farmer = again.player("me_id");
    const had = farmer.gold();
    executeTicks(again, 10);
    expect(farmer.gold()).toBe(had);
    expect(gained(me, 10)).toBe(0);
    wait(day, 5);
    expect(gained(me, 10)).toBe(HARVEST_GOLD);
  });

  test("is eaten by locusts too", () => {
    const { unit, day } = farm(me, 2, 47);
    wait(day, 1_000);
    events.force(WorldEventKind.Locusts, game.ticks(), unit.tile());
    expect(heard(WORLD_EVENT_WARNING_TICKS + 5)).toContain(
      "me_id:events_display.harvest_ruined_locusts",
    );
    wait(day, 5);
    expect(gained(me, 10)).toBe(0);
  });

  test("is safe once it is in", () => {
    const { unit, day } = farm(me, 2, 47);
    wait(day, 5);
    executeTicks(game, 10);
    events.force(WorldEventKind.Drought, game.ticks(), unit.tile());
    const words = heard(WORLD_EVENT_WARNING_TICKS + 5);
    expect(words.filter((w) => w.includes("harvest"))).toEqual([]);
  });

  test("is announced to whoever has farms there, as it begins", () => {
    farm(me, 2, 47);
    farm(them, -60, -34);
    wait(7_500, 3);
    const words = heard(8).filter((w) => w.includes("harvest"));
    expect(words).toEqual(["me_id:events_display.harvest"]);
  });
});

describe("the fields and the woods", () => {
  function site(p: Player, type: UnitType, lon: number, lat: number) {
    const at = tileNear(game, lon, lat, (t) => game.isLand(t));
    p.conquer(at);
    return p.buildUnit(type as UnitType.GrainFields, at, {});
  }

  test("bring nothing while a drought lasts, and their owner is told", () => {
    const wheat = site(me, UnitType.GrainFields, 2, 47);
    const wood = site(me, UnitType.LumberCamp, 2.5, 47);
    const far = site(me, UnitType.GrainFields, 40, 50);
    executeTicks(game, 60);
    events.force(WorldEventKind.Drought, game.ticks(), wheat.tile());
    const words = heard(WORLD_EVENT_WARNING_TICKS + 5);
    expect(words).toEqual(["me_id:events_display.sites_stopped_drought"]);
    expect(wheat.isUnderConstruction()).toBe(true);
    expect(wood.isUnderConstruction()).toBe(false);
    expect(far.isUnderConstruction()).toBe(false);
    const drought = worldEvents(game).find(
      (e) => e.kind === WorldEventKind.Drought,
    )!;
    executeTicks(game, drought.endAt - game.ticks() - 2);
    expect(wheat.isUnderConstruction()).toBe(true);
    executeTicks(game, 4);
    expect(wheat.isUnderConstruction()).toBe(false);
  });

  test("stop in a fire, the sawmills too", () => {
    const wood = site(me, UnitType.LumberCamp, 2.5, 47);
    executeTicks(game, 60);
    events.force(WorldEventKind.ForestFire, game.ticks(), wood.tile());
    expect(heard(WORLD_EVENT_WARNING_TICKS + 5)).toEqual([
      "me_id:events_display.sites_stopped_forest_fire",
    ]);
    expect(wood.isUnderConstruction()).toBe(true);
  });
});

describe("the weather", () => {
  test("happens in a game without world events, each kind in its season", () => {
    expect(game.config().worldEvents()).toBe(false);
    expect(events.isActive()).toBe(true);
    const seen = new Set<WorldEventKind>();
    for (let month = 0; month < 12; month++) {
      turnTo(game, 13.8 + (month + 0.5) / 0.6);
      executeTicks(game, 1);
      const shift = game.config().seasonShift();
      for (let i = 0; i < 40; i++) {
        const e = events.draw(game.ticks());
        if (e === null) continue;
        const info = WORLD_EVENTS[e.kind];
        seen.add(e.kind);
        expect(info.seasonal).toBe(true);
        expect(
          inSeason(info.regions[e.region], game.ticks(), shift),
          `${info.key} in month ${month + 1}`,
        ).toBe(true);
      }
    }
    expect(seen.size).toBe(7);
  });

  test("begins by itself after a few minutes", () => {
    let first = 0;
    for (let i = 0; i < 6_000 && first === 0; i++) {
      game.executeNextTick();
      if (worldEvents(game).length > 0) first = game.ticks();
    }
    expect(first).toBeGreaterThanOrEqual(3_600);
    expect(first).toBeLessThan(5_000);
  }, 60_000);
});

describe("the screen", () => {
  test("knows the waters as the engine does, and what goes on where", () => {
    turnTo(game, DEEP_WINTER);
    executeTicks(game, 2);
    const live = new LiveWorldEvents();
    const sea = new SeaIce(game.map(), game.config());
    const play = (ticks: number) => {
      for (let i = 0; i < ticks; i++) {
        const tick = game.ticks();
        const updates = game.executeNextTick();
        const gu = { tick, updates } as unknown as GameUpdateViewData;
        live.update(gu);
        sea.update(gu, live.all());
      }
    };
    const seen = (t: TileRef) =>
      seasonEventAt(
        game.map(),
        game.config(),
        live.all(),
        sea,
        game.ticks(),
        t,
      );
    const same = () => {
      for (let t = 0; t < game.width() * game.height(); t++) {
        // An island that is only drawn is the engine's own business.
        if (!game.isWater(t) || game.isDrawnIsle(t)) continue;
        const closed = (sea.isSolid(t) || sea.isDry(t)) && !sea.isBroken(t);
        if (
          sea.isSolid(t) !== game.isSolidIce(t) ||
          closed !== game.isClosedWater(t)
        ) {
          expect.unreachable(`tile ${t} at ${game.ticks()}`);
        }
      }
    };
    const river = tileNear(game, ...MISSISSIPPI, isRiver);
    const sound = tileNear(
      game,
      12.7,
      55.8,
      (t) => game.isWater(t) && game.magnitude(t) <= 2,
    );
    const sand = tileNear(game, 8, 25, (t) => game.isLand(t));
    play(1);
    for (const [kind, at] of [
      [WorldEventKind.Drought, river],
      [WorldEventKind.SeaIce, sound],
      [WorldEventKind.Sandstorm, sand],
    ] as const) {
      expect(events.force(kind, game.ticks(), at)).toBe(null);
    }
    // Told by the tick that launches them: here, between two of them.
    for (const e of worldEvents(game)) {
      live.update({
        tick: game.ticks(),
        updates: {
          [GameUpdateType.WorldEvent]: [{ ...e, phase: 0 }],
        },
      } as unknown as GameUpdateViewData);
    }
    expect(seen(river)).toBe(null);
    play(WORLD_EVENT_WARNING_TICKS + WATER_TURNS_TICKS + 3);
    same();
    const [drought, , storm] = worldEvents(game);
    expect(seen(river)).toEqual({
      kind: "dry_river",
      since: drought.startAt,
      until: drought.endAt,
    });
    expect(seen(sound)?.kind).toBe("cold_wave");
    expect(seen(sand)).toEqual({
      kind: "sandstorm",
      since: storm.startAt,
      until: storm.endAt,
    });
    const bank = tileNear(game, ...MISSISSIPPI, (t) => rank(t) === 1);
    expect(seen(bank)?.kind).toBe("drought");
    expect(seen(tileNear(game, 2, 47, (t) => game.isLand(t)))).toBe(null);
    play(1_600);
    same();
    expect(live.all()).toEqual([]);
    expect(seen(river)).toBe(null);
  }, 30_000);

  test("counts the days of a monsoon", () => {
    turnTo(game, MONSOON);
    executeTicks(game, 2);
    const live = new LiveWorldEvents();
    const sea = new SeaIce(game.map(), game.config());
    const bank = tileNear(game, ...GANGES, (t) => rank(t) === 1);
    const { kind, since, until } = seasonEventAt(
      game.map(),
      game.config(),
      live.all(),
      sea,
      game.ticks(),
      bank,
    )!;
    expect(kind).toBe("monsoon");
    // Four months, but for the days the calendar can't go back to.
    expect(until - Math.max(since, game.ticks())).toBeGreaterThan(1_000);
    const wet = (t: number) =>
      isFlooded(game.map(), bank, game.config().seasonAt(t)!);
    expect(wet(until - 1)).toBe(true);
    expect(wet(until)).toBe(false);
  });
});

test("a game can be saved while people choose where to start", async () => {
  const spawning = await setupSeasons(
    [new PlayerInfo("me", PlayerType.Human, "me_client", "me_id")],
    SUMMER,
    Difficulty.Medium,
    true,
  );
  spawning.addExecution(new WorldEventsExecution(7), new SeasonExecution());
  executeTicks(spawning, 2);
  expect(spawning.inSpawnPhase()).toBe(true);
  const again = await resumed(spawning);
  expect(again.inSpawnPhase()).toBe(true);
  again.endSpawnPhase();
  executeTicks(again, 20);
});

test("nobody loses troops to a closed border", () => {
  turnTo(game, SUMMER);
  const land = tileNear(game, 8, 25, (t) => game.isLand(t));
  const x0 = game.x(land);
  const y0 = game.y(land);
  for (let y = y0 - 5; y <= y0 + 5; y++) {
    for (let x = x0 - 5; x <= x0 + 5; x++) {
      (x < x0 ? me : them).conquer(game.ref(x, y));
    }
  }
  rage(WorldEventKind.Sandstorm, land);
  attack(20_000);
  const before = troopsAll(me);
  executeTicks(game, 5);
  expect(troopsAll(me)).toBeGreaterThanOrEqual(before);
});
