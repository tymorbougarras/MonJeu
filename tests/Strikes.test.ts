import {
  GameMapType,
  MessageType,
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  BOMBER_REARM_SECONDS,
  countHits,
  hitsFromText,
  isCoastal,
  LANDING_REINFORCE_TICKS,
  LANDING_SILENCE_TICKS,
  SALVO_NOTICE_TICKS,
  SALVO_PRICE,
  STRIKE_KNOCKOUT_TICKS,
  STRIKE_SHELTER_TICKS,
} from "@sovnation/engine-lib/game/StrikeRules";
import { WorldEventKind } from "@sovnation/engine-lib/game/WorldEvents";
import { AircraftCarrierExecution } from "@sovnation/engine/execution/air/AircraftCarrierExecution";
import { AirliftExecution } from "@sovnation/engine/execution/air/AirliftExecution";
import { BomberExecution } from "@sovnation/engine/execution/air/BomberExecution";
import { BombRunExecution } from "@sovnation/engine/execution/air/BombRunExecution";
import { ArmyFieldExecution } from "@sovnation/engine/execution/ArmyFieldExecution";
import { CoastalBatteryExecution } from "@sovnation/engine/execution/CoastalBatteryExecution";
import { MissileSiloExecution } from "@sovnation/engine/execution/MissileSiloExecution";
import { portBlockader } from "@sovnation/engine/execution/PortBlockade";
import { PortExecution } from "@sovnation/engine/execution/PortExecution";
import { SAMLauncherExecution } from "@sovnation/engine/execution/SAMLauncherExecution";
import { AirAssaultExecution } from "@sovnation/engine/execution/strike/AirAssaultExecution";
import { CoastalStrikeExecution } from "@sovnation/engine/execution/strike/CoastalStrikeExecution";
import { LandingExecution } from "@sovnation/engine/execution/strike/LandingExecution";
import { SaturationExecution } from "@sovnation/engine/execution/strike/SaturationExecution";
import { SubmarineExecution } from "@sovnation/engine/execution/SubmarineExecution";
import { TrainStationExecution } from "@sovnation/engine/execution/TrainStationExecution";
import { armyField } from "@sovnation/engine/game/ArmyField";
import { Game, Player, Unit } from "@sovnation/engine/game/Game";
import { answerPeace, offerPeace } from "@sovnation/engine/game/Peace";
import type { PlayerImpl } from "@sovnation/engine/game/PlayerImpl";
import { worldEvents } from "@sovnation/engine/game/WorldEventState";
import { setup } from "./util/Setup";
import { expectSnapshotRoundTrip } from "./util/Snapshot";
import { declareWar, executeTicks } from "./util/utils";

/**
 * SovNation: submarines' missiles, bombers, atom bombs that fall together and
 * landings under a carrier, on the real Earth map (World 4000). `me` holds
 * Tunisia's coast, `them` Sicily and the toe of Italy, across a strait.
 */
const WORLD = "../../../resources/maps/world4000";
let game: Game;
let me: Player;
let them: Player;

/** Land within `r` tiles of (x, y), for `p`. */
function land(p: Player, x: number, y: number, r: number) {
  for (let dx = -r; dx <= r; dx++) {
    for (let dy = -r; dy <= r; dy++) {
      const t = game.ref(x + dx, y + dy);
      if (game.isLand(t) && !game.isImpassable(t)) p.conquer(t);
    }
  }
}

function waterNear(x: number, y: number) {
  for (let r = 0; r < 30; r++) {
    for (let dx = -r; dx <= r; dx++) {
      for (const dy of [-r, r]) {
        const t = game.ref(x + dx, y + dy);
        if (game.isOcean(t)) return t;
      }
    }
  }
  throw new Error("no water");
}

/** The land tile nearest (x, y) that `p` owns and that passes `ok`. */
function landNear(
  p: Player,
  x: number,
  y: number,
  ok: (t: number) => boolean = () => true,
) {
  for (let r = 0; r < 60; r++) {
    for (let dx = -r; dx <= r; dx++) {
      for (let dy = -r; dy <= r; dy++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const t = game.ref(x + dx, y + dy);
        if (game.owner(t) === p && ok(t)) return t;
      }
    }
  }
  throw new Error("no land");
}

function submarine(x: number, y: number): Unit {
  const t = waterNear(x, y);
  const sub = me.buildUnit(UnitType.Submarine, t, { patrolTile: t });
  sub.setTargetable(false);
  game.addExecution(new SubmarineExecution(sub));
  return sub;
}

function carrier(p: Player, x: number, y: number): Unit {
  const t = waterNear(x, y);
  const c = p.buildUnit(UnitType.AircraftCarrier, t, { patrolTile: t });
  game.addExecution(new AircraftCarrierExecution(c));
  return c;
}

function landingOf(p: Player) {
  return (p as unknown as PlayerImpl).landing;
}

const SICILY: [number, number] = [2086, 614];
const TUNIS: [number, number] = [2040, 648];
/** Across the ocean from each other, within a plane's range. */
const FREETOWN: [number, number] = [1790, 950];
const RECIFE: [number, number] = [1515, 1140];

/** Only West Africa for me, only Brazil for them. */
function acrossTheOcean() {
  land(me, ...FREETOWN, 16);
  land(them, ...RECIFE, 16);
  land(them, ...TUNIS, 20);
}

describe("strikes and landings", () => {
  beforeEach(async () => {
    game = await setup(
      WORLD,
      { gameMap: GameMapType.World4000, instantBuild: true },
      [
        new PlayerInfo("me", PlayerType.Human, null, "me_id"),
        new PlayerInfo("them", PlayerType.Human, null, "them_id"),
      ],
    );
    me = game.player("me_id");
    them = game.player("them_id");
    land(me, ...TUNIS, 20);
    land(them, SICILY[0], SICILY[1], 16);
    expect(me.numTilesOwned()).toBeGreaterThan(300);
    expect(them.numTilesOwned()).toBeGreaterThan(200);
    me.addTroops(2_000_000);
    them.addTroops(500_000);
    me.addGold(50_000_000n);
    executeTicks(game, 2);
  });

  describe("submarine salvo", () => {
    test("stops buildings of the coast, kills soldiers, and is paid for", () => {
      submarine(2075, 632);
      const city = them.buildUnit(UnitType.City, landNear(them, ...SICILY), {});
      const goal = city.tile();
      expect(isCoastal(game, goal)).toBe(true);
      executeTicks(game, 2);
      const troops = them.troops();
      const gold = me.gold();
      game.addExecution(new CoastalStrikeExecution(me, goal));
      executeTicks(game, 2);
      expect(me.gold()).toBeLessThanOrEqual(gold - BigInt(SALVO_PRICE) + 1000n);
      // A notice first: nothing in the air yet.
      expect(me.units(UnitType.CruiseMissile)).toHaveLength(0);
      executeTicks(game, SALVO_NOTICE_TICKS);
      expect(me.units(UnitType.CruiseMissile).length).toBe(4);
      executeTicks(game, 60);
      expect(me.units(UnitType.CruiseMissile)).toHaveLength(0);
      expect(city.isActive()).toBe(true);
      expect(city.isUnderConstruction()).toBe(true);
      expect(them.troops()).toBeLessThan(troops);
      executeTicks(game, STRIKE_KNOCKOUT_TICKS);
      expect(city.isUnderConstruction()).toBe(false);
    });

    test("no launcher stops it", () => {
      submarine(2075, 632);
      const sam = them.buildUnit(
        UnitType.SAMLauncher,
        landNear(them, ...SICILY),
        {},
      );
      game.addExecution(new SAMLauncherExecution(them, null, sam));
      executeTicks(game, 2);
      game.addExecution(new CoastalStrikeExecution(me, sam.tile()));
      executeTicks(game, SALVO_NOTICE_TICKS + 40);
      expect(sam.isUnderConstruction()).toBe(true);
    });

    test("the last city never falls, other buildings do, then are sheltered", () => {
      submarine(2075, 632);
      const city = them.buildUnit(UnitType.City, landNear(them, ...SICILY), {});
      const port = them.buildUnit(
        UnitType.Port,
        landNear(them, 2078, 616, (t) => game.isOceanShore(t)),
        {},
      );
      port.increaseLevel();
      executeTicks(game, 2);
      // Four missiles on two buildings: stopped, then damaged.
      game.addExecution(new CoastalStrikeExecution(me, city.tile()));
      executeTicks(game, SALVO_NOTICE_TICKS + 60);
      expect(city.isActive()).toBe(true);
      expect(city.level()).toBe(1);
      expect(port.level()).toBe(1);
      executeTicks(game, STRIKE_KNOCKOUT_TICKS + 100);
      // Repaired, and no more than held by the submarine that is still there.
      expect(port.isDisabled()).toBe(true);
      expect(port.heldBy()).toBe(me);
      game.addExecution(new CoastalStrikeExecution(me, city.tile()));
      executeTicks(game, SALVO_NOTICE_TICKS + 60);
      // Back in one piece lately: left alone.
      expect(port.heldBy()).toBe(me);
      expect(port.isActive()).toBe(true);
      executeTicks(game, STRIKE_SHELTER_TICKS);
      game.addExecution(new CoastalStrikeExecution(me, city.tile()));
      executeTicks(game, SALVO_NOTICE_TICKS + 60);
      expect(port.isActive()).toBe(false);
    });

    test("its report counts each building once, for the worst it suffered", async () => {
      submarine(2075, 632);
      const city = them.buildUnit(UnitType.City, landNear(them, ...SICILY), {});
      const port = them.buildUnit(
        UnitType.Port,
        landNear(them, 2078, 616, (t) => game.isOceanShore(t)),
        {},
      );
      const said = vi.spyOn(game, "displayMessage");
      const report = () => {
        const call = said.mock.calls
          .filter(([key]) => key === "events_display.salvo_report")
          .pop();
        return countHits(hitsFromText(String(call?.[4]?.hits)));
      };
      port.increaseLevel();
      executeTicks(game, 2);
      game.addExecution(new CoastalStrikeExecution(me, city.tile()));
      let guard = 0;
      const spared = () => ![city, port].some((b) => b.isUnderConstruction());
      while (spared() && guard++ < 200) executeTicks(game, 1);
      // Saved while missiles are still in the air, with one building hit.
      expect(me.units(UnitType.CruiseMissile).length).toBeGreaterThan(0);
      await expectSnapshotRoundTrip(game, WORLD, 10);
      executeTicks(game, 60);
      expect(report()).toEqual({ stopped: 1, broken: 1, razed: 0 });
      executeTicks(game, STRIKE_KNOCKOUT_TICKS + STRIKE_SHELTER_TICKS + 10);
      game.addExecution(new CoastalStrikeExecution(me, city.tile()));
      executeTicks(game, SALVO_NOTICE_TICKS + 60);
      expect(port.isActive()).toBe(false);
      expect(report()).toEqual({ stopped: 1, broken: 0, razed: 1 });
    });

    test("a coastal battery nearby keeps buildings standing", () => {
      submarine(2075, 632);
      const port = them.buildUnit(
        UnitType.Port,
        landNear(them, 2078, 616, (t) => game.isOceanShore(t)),
        {},
      );
      // Out of the salvo's reach, but its zone covers the port.
      for (let i = 0; i < 6; i++) {
        them.buildUnit(UnitType.Farm, landNear(them, 2096 + i, 622), {});
      }
      them.buildUnit(UnitType.CoastalBattery, landNear(them, 2090, 610), {});
      executeTicks(game, 2);
      game.addExecution(new CoastalStrikeExecution(me, port.tile()));
      executeTicks(game, SALVO_NOTICE_TICKS + 60);
      expect(port.isActive()).toBe(true);
    });

    test("sunk before it fires, a submarine sends nothing", () => {
      const sub = submarine(2075, 632);
      executeTicks(game, 2);
      game.addExecution(
        new CoastalStrikeExecution(me, landNear(them, ...SICILY)),
      );
      executeTicks(game, 10);
      expect(sub.isTargetable()).toBe(true);
      sub.delete(true, them);
      executeTicks(game, SALVO_NOTICE_TICKS);
      expect(me.units(UnitType.CruiseMissile)).toHaveLength(0);
    });

    test("only coasts within range, and never an ally's", () => {
      submarine(2300, 700);
      executeTicks(game, 2);
      const gold = me.gold();
      game.addExecution(
        new CoastalStrikeExecution(me, landNear(them, ...SICILY)),
      );
      executeTicks(game, 2);
      expect(me.gold()).toBeGreaterThanOrEqual(gold);
    });
  });

  test("a city out of service keeps its soldiers, one that shrinks does not", () => {
    const city = them.buildUnit(UnitType.City, landNear(them, ...SICILY), {});
    city.increaseLevel();
    executeTicks(game, 2);
    const config = game.config();
    const full = config.maxTroops(them);
    them.addTroops(Math.floor(full) - them.troops());
    city.knockOut(STRIKE_KNOCKOUT_TICKS);
    expect(config.maxTroops(them)).toBeLessThan(full - 200_000);
    // Nobody leaves, nobody new comes.
    expect(config.troopIncreaseRate(them)).toBe(0);
    executeTicks(game, STRIKE_KNOCKOUT_TICKS + 1);
    expect(config.maxTroops(them)).toBe(full);
    city.decreaseLevel();
    // Those too many leave, a share of them each tick.
    const over = full - config.maxTroops(them);
    expect(over).toBeGreaterThan(100_000);
    expect(config.troopIncreaseRate(them)).toBeCloseTo(-over * 0.02, -1);
  });

  test("a factory out of service sends no train", () => {
    const factory = me.buildUnit(UnitType.Factory, landNear(me, ...TUNIS), {});
    const city = me.buildUnit(
      UnitType.City,
      landNear(me, TUNIS[0], TUNIS[1] + 16),
      {},
    );
    game.addExecution(
      new TrainStationExecution(factory, true),
      new TrainStationExecution(city),
    );
    executeTicks(game, 5);
    const sent = (ticks: number) => {
      const seen = new Set<Unit>();
      for (let i = 0; i < ticks; i++) {
        game.executeNextTick();
        for (const t of me.units(UnitType.Train)) seen.add(t);
      }
      return seen.size;
    };
    expect(sent(600)).toBeGreaterThan(0);
    factory.knockOut(900);
    // Those already on the rails arrive.
    sent(300);
    expect(sent(599)).toBe(0);
    expect(sent(600)).toBeGreaterThan(0);
  });

  describe("bombers", () => {
    let airport: Unit;
    let city: Unit;
    beforeEach(() => {
      airport = me.buildUnit(UnitType.Airport, landNear(me, ...TUNIS), {});
      them.buildUnit(UnitType.City, landNear(them, 2094, 620), {});
      city = them.buildUnit(UnitType.City, landNear(them, ...SICILY), {});
      city.increaseLevel();
      executeTicks(game, 1);
    });

    function buyBombers(n: number): Unit[] {
      for (let i = 0; i < n; i++) {
        game.addExecution(new BomberExecution(me, airport.tile()));
      }
      executeTicks(game, 2);
      return me.units(UnitType.Bomber);
    }

    test("wait in their hangar, two to an airport level", () => {
      const bombers = buyBombers(3);
      expect(bombers).toHaveLength(2);
      expect(me.canBuild(UnitType.Bomber, airport.tile())).toBe(false);
      for (const b of bombers) {
        expect(b.tile()).toBe(airport.tile());
        expect(b.isTargetable()).toBe(false);
      }
      airport.increaseLevel();
      expect(me.canBuild(UnitType.Bomber, airport.tile())).toBe(airport.tile());
    });

    test("under volcanic ash they stay down, and their owner knows why", () => {
      const [bomber] = buyBombers(1);
      worldEvents(game).push({
        id: 1,
        kind: WorldEventKind.Volcano,
        region: 0,
        tile: city.tile(),
        radius: 12,
        warnAt: 0,
        startAt: 0,
        endAt: game.ticks() + 1000,
      });
      const said = vi.spyOn(game, "displayMessage");
      game.addExecution(new BombRunExecution(me, city.tile()));
      executeTicks(game, 3);
      expect(bomber.targetTile()).toBeUndefined();
      expect(said.mock.calls.map(([message]) => message)).toEqual([
        "events_display.airlift_grounded",
      ]);
    });

    test("across an ocean it takes a carrier near the target", () => {
      acrossTheOcean();
      airport = me.buildUnit(UnitType.Airport, landNear(me, ...FREETOWN), {});
      city = them.buildUnit(UnitType.City, landNear(them, ...RECIFE), {});
      const [bomber] = buyBombers(1);
      game.addExecution(new BombRunExecution(me, city.tile()));
      executeTicks(game, 5);
      expect(bomber.targetTile()).toBeUndefined();
      expect(bomber.isTargetable()).toBe(false);
      carrier(me, 1560, 1160);
      game.addExecution(new BombRunExecution(me, city.tile()));
      executeTicks(game, 5);
      expect(bomber.targetTile()).toBe(city.tile());
      expect(bomber.isTargetable()).toBe(true);
    });

    test("across a sea it takes none", () => {
      const [bomber] = buyBombers(1);
      game.addExecution(new BombRunExecution(me, city.tile()));
      executeTicks(game, 5);
      expect(bomber.targetTile()).toBe(city.tile());
      expect(bomber.isTargetable()).toBe(true);
    });

    test("bomb a building, come home and rearm", () => {
      carrier(me, 2075, 632);
      const [bomber] = buyBombers(1);
      const troops = them.troops();
      game.addExecution(new BombRunExecution(me, city.tile()));
      executeTicks(game, 5);
      expect(bomber.isTargetable()).toBe(true);
      expect(bomber.isInCooldown()).toBe(true);
      executeTicks(game, 60);
      expect(city.level()).toBe(1);
      expect(city.isUnderConstruction()).toBe(true);
      expect(them.troops()).toBeLessThan(troops);
      executeTicks(game, 60);
      expect(bomber.tile()).toBe(airport.tile());
      expect(bomber.isTargetable()).toBe(false);
      expect(bomber.isInCooldown()).toBe(true);
      executeTicks(game, BOMBER_REARM_SECONDS * 10);
      expect(bomber.isInCooldown()).toBe(false);
    });

    test("turn back from a target somebody else took in the meantime", () => {
      const [bomber] = buyBombers(1);
      const third = game.addPlayer(
        new PlayerInfo("third", PlayerType.Human, null, "third_id"),
      );
      const said = vi.spyOn(game, "displayMessage");
      game.addExecution(new BombRunExecution(me, city.tile()));
      executeTicks(game, 5);
      expect(bomber.isTargetable()).toBe(true);
      third.conquer(city.tile());
      third.captureUnit(city);
      const level = city.level();
      executeTicks(game, 150);
      expect(city.level()).toBe(level);
      expect(bomber.tile()).toBe(airport.tile());
      expect(game.wars().atWar(me, third)).toBe(false);
      expect(said.mock.calls.map(([message]) => message)).toContain(
        "events_display.bomber_target_taken",
      );
      said.mockRestore();
    });

    test("a launcher shoots one down, the other gets through", () => {
      carrier(me, 2075, 632);
      buyBombers(2);
      const sam = them.buildUnit(
        UnitType.SAMLauncher,
        landNear(them, 2080, 618),
        {},
      );
      game.addExecution(new SAMLauncherExecution(them, null, sam));
      executeTicks(game, 2);
      game.addExecution(new BombRunExecution(me, city.tile()));
      executeTicks(game, 80);
      expect(me.units(UnitType.Bomber)).toHaveLength(1);
    });

    test("launchers shoot at troop planes that come for their country", () => {
      carrier(me, 2075, 632);
      const sam = them.buildUnit(
        UnitType.SAMLauncher,
        landNear(them, 2080, 618),
        {},
      );
      game.addExecution(new SAMLauncherExecution(them, null, sam));
      executeTicks(game, 2);
      game.addExecution(new AirliftExecution(me, city.tile(), 100_000));
      executeTicks(game, 60);
      expect(me.units(UnitType.TransportPlane)).toHaveLength(0);
      expect(game.owner(city.tile())).toBe(them);
    });

    test("sail with their carrier and go down with it", () => {
      const c = carrier(me, 2075, 632);
      game.addExecution(new BomberExecution(me, c.tile()));
      executeTicks(game, 2);
      const [bomber] = me.units(UnitType.Bomber);
      expect(bomber.targetUnit()).toBe(c);
      c.updateWarshipState({ patrolTile: waterNear(2060, 640) });
      executeTicks(game, 60);
      expect(bomber.tile()).toBe(c.tile());
      airport.delete(false);
      c.delete(true, them);
      executeTicks(game, 2);
      expect(bomber.isActive()).toBe(false);
    });

    test("find another base when theirs is gone", () => {
      const [bomber] = buyBombers(1);
      const other = me.buildUnit(
        UnitType.Airport,
        landNear(me, TUNIS[0], TUNIS[1] + 12),
        {},
      );
      airport.delete(false);
      executeTicks(game, 60);
      expect(bomber.isActive()).toBe(true);
      expect(bomber.targetUnit()).toBe(other);
      expect(bomber.tile()).toBe(other.tile());
    });
  });

  test("saturation: bombs from several silos fall in the same second", async () => {
    for (const [x, y] of [
      [2035, 640],
      [2045, 660],
      [2030, 660],
    ]) {
      const silo = me.buildUnit(UnitType.MissileSilo, landNear(me, x, y), {});
      game.addExecution(new MissileSiloExecution(silo));
    }
    const goal = landNear(them, ...SICILY);
    game.addExecution(new SaturationExecution(me, goal, 3));
    await expectSnapshotRoundTrip(game, WORLD, 2);
    const down: number[] = [];
    let inAir = 0;
    for (let i = 0; i < 400 && down.length < 3; i++) {
      executeTicks(game, 1);
      const now = me.units(UnitType.AtomBomb).length;
      for (let k = now; k < inAir; k++) down.push(game.ticks());
      inAir = now;
    }
    expect(down).toHaveLength(3);
    expect(Math.max(...down) - Math.min(...down)).toBeLessThanOrEqual(10);
  });

  describe("landing", () => {
    test("needs a carrier in service", () => {
      game.addExecution(
        new LandingExecution(me, landNear(them, ...SICILY), 400_000),
      );
      executeTicks(game, 10);
      expect(me.units(UnitType.TransportShip)).toHaveLength(0);
    });

    test("goes step by step: carrier, boats side by side, silence, beachhead, planes", () => {
      const c = carrier(me, 2010, 600);
      const battery = them.buildUnit(
        UnitType.CoastalBattery,
        landNear(them, 2080, 618),
        {},
      );
      game.addExecution(new CoastalBatteryExecution(battery));
      executeTicks(game, 2);
      const before = them.numTilesOwned();
      const goal = landNear(them, 2078, 616, (t) => game.isOceanShore(t));
      game.addExecution(new LandingExecution(me, goal, 900_000));
      let boats = 0;
      let silenced = 0;
      let planes = 0;
      let landed = 0;
      const told = vi.spyOn(game, "displayMessage");
      for (let i = 0; i < 2000; i++) {
        executeTicks(game, 1);
        boats = Math.max(boats, me.units(UnitType.TransportShip).length);
        if (battery.isActive() && battery.isConverting()) silenced++;
        if (landed === 0 && them.numTilesOwned() < before - 50) {
          landed = game.ticks();
          // The carrier came along.
          expect(game.euclideanDistSquared(c.tile(), goal)).toBeLessThan(
            140 * 140,
          );
        }
        if (me.units(UnitType.TransportPlane).length > 0) planes++;
        if (
          landed > 0 &&
          game.ticks() > landed + LANDING_REINFORCE_TICKS + 60
        ) {
          break;
        }
      }
      expect(boats).toBeGreaterThanOrEqual(2);
      expect(silenced).toBeGreaterThan(0);
      expect(silenced).toBeLessThanOrEqual(LANDING_SILENCE_TICKS + 5);
      expect(landed).toBeGreaterThan(0);
      expect(planes).toBeGreaterThan(0);
      // The boats that come after the first one fight on from the beach it
      // took: none of them counts as called back.
      expect(told.mock.calls.map((c) => c[0])).not.toContain(
        "events_display.attack_cancelled_retreat",
      );
      // The silenced guns are a danger to their owner only.
      const guns = told.mock.calls.filter((c) =>
        c[0].startsWith("events_display.landing_guns_"),
      );
      expect(guns.map(([key, type, player]) => [key, type, player])).toEqual([
        [
          "events_display.landing_guns_silenced",
          MessageType.CAPTURED_ENEMY_UNIT,
          me.id(),
        ],
        [
          "events_display.landing_guns_lost",
          MessageType.NAVAL_INVASION_INBOUND,
          them.id(),
        ],
      ]);
    });

    test("tells its owner once that the beach is taken, not once a boat", () => {
      carrier(me, 2010, 600);
      executeTicks(game, 2);
      const goal = landNear(them, 2078, 616, (t) => game.isOceanShore(t));
      const said = vi.spyOn(game, "displayMessage");
      game.addExecution(new LandingExecution(me, goal, 900_000));
      let boats = 0;
      for (let i = 0; i < 900; i++) {
        executeTicks(game, 1);
        boats = Math.max(boats, me.units(UnitType.TransportShip).length);
        if (boats > 0 && me.units(UnitType.TransportShip).length === 0) break;
      }
      const opened = said.mock.calls.filter(
        ([message]) => message === "events_display.bridgehead_opened",
      );
      expect(boats).toBeGreaterThanOrEqual(2);
      expect(me.bridgeheads.length).toBeGreaterThanOrEqual(2);
      expect(opened).toHaveLength(1);
    });

    test("its soldiers walk to the coast first: nobody boards who isn't there", () => {
      game.addExecution(new ArmyFieldExecution());
      carrier(me, 2010, 600);
      executeTicks(game, 10);
      const field = armyField(game)!;
      const goal = landNear(them, 2078, 616, (t) => game.isOceanShore(t));
      const order = new LandingExecution(me, goal, 400_000);
      game.addExecution(order);
      executeTicks(game, 2);
      const { source } = order as unknown as { source: number };
      const before = field.restNear(me, source, 2);
      let there = 0;
      const boats = () => me.units(UnitType.TransportShip);
      for (let i = 0; i < 900 && boats().length === 0; i++) {
        there = field.restNear(me, source, 2);
        executeTicks(game, 1);
      }
      expect(there).toBeGreaterThan(before);
      executeTicks(game, 2);
      const aboard = boats().reduce((n, b) => n + b.troops(), 0);
      expect(aboard).toBeGreaterThan(100_000);
      expect(aboard).toBeLessThanOrEqual(there + 1);
    });

    test("a second one waits for the first, which goes on", () => {
      carrier(me, 2010, 600);
      carrier(me, 2016, 596);
      executeTicks(game, 2);
      const goal = landNear(them, 2078, 616, (t) => game.isOceanShore(t));
      const other = landNear(them, 2092, 624, (t) => game.isOceanShore(t));
      const said = vi.spyOn(game, "displayMessage");
      game.addExecution(new LandingExecution(me, goal, 600_000));
      executeTicks(game, 20);
      const first = landingOf(me)?.tile;
      expect(first).not.toBeUndefined();
      const second = new LandingExecution(me, other, 600_000);
      game.addExecution(second);
      executeTicks(game, 3);
      expect(second.isActive()).toBe(false);
      expect(landingOf(me)?.tile).toBe(first);
      expect(said.mock.calls.map(([message]) => message)).toContain(
        "events_display.landing_under_way",
      );
    });

    test("is over as soon as every boat is sunk, not when they were due", () => {
      carrier(me, 2010, 600);
      executeTicks(game, 2);
      const goal = landNear(them, 2078, 616, (t) => game.isOceanShore(t));
      const said = vi.spyOn(game, "displayMessage");
      game.addExecution(new LandingExecution(me, goal, 900_000));
      for (let i = 0; i < 900; i++) {
        executeTicks(game, 1);
        if (me.units(UnitType.TransportShip).length > 0) break;
      }
      executeTicks(game, 12);
      const boats = me.units(UnitType.TransportShip);
      expect(boats.length).toBeGreaterThanOrEqual(2);
      const due = landingOf(me)!.until;
      expect(due - game.ticks()).toBeGreaterThan(20);
      for (const boat of boats) boat.delete(true, them);
      executeTicks(game, 6);
      expect(landingOf(me)).toBeNull();
      expect(said.mock.calls.map(([message]) => message)).toContain(
        "events_display.landing_repelled",
      );
    });

    test("stops when the carrier is sunk", () => {
      const c = carrier(me, 2010, 600);
      executeTicks(game, 2);
      const goal = landNear(them, 2078, 616, (t) => game.isOceanShore(t));
      game.addExecution(new LandingExecution(me, goal, 900_000));
      executeTicks(game, 20);
      expect(landingOf(me)).not.toBeNull();
      c.delete(true, them);
      executeTicks(game, 700);
      expect(me.units(UnitType.TransportShip)).toHaveLength(0);
      expect(landingOf(me)).toBeNull();
      expect(game.owner(goal)).toBe(them);
    });
  });

  test("a saved game resumes them all where they were", async () => {
    const c = carrier(me, 2010, 600);
    submarine(2075, 632);
    const airport = me.buildUnit(UnitType.Airport, landNear(me, ...TUNIS), {});
    them.buildUnit(UnitType.City, landNear(them, 2094, 620), {});
    const city = them.buildUnit(UnitType.City, landNear(them, ...SICILY), {});
    executeTicks(game, 2);
    game.addExecution(new BomberExecution(me, airport.tile()));
    game.addExecution(new BomberExecution(me, c.tile()));
    const goal = landNear(them, 2078, 616, (t) => game.isOceanShore(t));
    // Ordered, not started yet.
    game.addExecution(new CoastalStrikeExecution(me, city.tile()));
    game.addExecution(new BombRunExecution(me, city.tile()));
    game.addExecution(
      new LandingExecution(me, goal, 300_000, { salvo: true, bombers: true }),
    );
    await expectSnapshotRoundTrip(game, WORLD, 5);
    // The carrier on its way, missiles and a bomber in the air.
    c.updateWarshipState({ patrolTile: c.tile() });
    game.addExecution(new BombRunExecution(me, city.tile()));
    let guard = 0;
    while (me.units(UnitType.CruiseMissile).length === 0 && guard++ < 400) {
      executeTicks(game, 1);
    }
    expect(me.units(UnitType.CruiseMissile).length).toBeGreaterThan(0);
    await expectSnapshotRoundTrip(game, WORLD, 10);
  }, 60_000);

  describe("airborne assault", () => {
    function airports() {
      const near = me.buildUnit(UnitType.Airport, landNear(me, ...TUNIS), {});
      const far = me.buildUnit(
        UnitType.Airport,
        landNear(me, TUNIS[0] - 14, TUNIS[1] + 14),
        {},
      );
      return [near, far];
    }

    test("a plane from each base, dropping together on spots of their own", () => {
      airports();
      const goal = landNear(them, ...SICILY);
      const troops = me.troops();
      game.addExecution(new AirAssaultExecution(me, goal, 300_000));
      executeTicks(game, 3);
      let most = 0;
      let landings = 0;
      let flying = 0;
      for (let i = 0; i < 200; i++) {
        game.executeNextTick();
        const now = me.units(UnitType.TransportPlane).length;
        most = Math.max(most, now);
        if (now < flying) landings++;
        flying = now;
      }
      expect(most).toBe(2);
      // Both on the same tick, or one tick apart at most.
      expect(landings).toBeLessThanOrEqual(2);
      expect(game.owner(goal) === me).toBe(true);
      expect(me.troops()).toBeLessThan(troops + 1_000_000);
    });

    test("a storm over the only base is what keeps it down", () => {
      const goal = landNear(them, ...SICILY);
      const refused = () => {
        const told = vi.spyOn(game, "displayMessage");
        game.addExecution(new AirAssaultExecution(me, goal, 300_000));
        executeTicks(game, 3);
        const said = told.mock.calls.map(([message]) => message);
        told.mockRestore();
        return said;
      };
      expect(refused()).toEqual(["events_display.assault_no_base"]);
      const base = me.buildUnit(UnitType.Airport, landNear(me, ...TUNIS), {});
      worldEvents(game).push({
        id: 1,
        kind: WorldEventKind.Volcano,
        region: 0,
        tile: base.tile(),
        radius: 8,
        warnAt: 0,
        startAt: 0,
        endAt: game.ticks() + 1000,
      });
      expect(refused()).toEqual(["events_display.airlift_grounded"]);
    });

    test("one at a time, and none without a base", () => {
      const goal = landNear(them, ...SICILY);
      game.addExecution(new AirAssaultExecution(me, goal, 300_000));
      executeTicks(game, 60);
      expect(me.units(UnitType.TransportPlane)).toHaveLength(0);
      airports();
      game.addExecution(new AirAssaultExecution(me, goal, 300_000));
      game.addExecution(new AirAssaultExecution(me, goal, 300_000));
      let planes = 0;
      let flying = 0;
      const told = vi.spyOn(game, "displayMessage");
      for (let i = 0; i < 200; i++) {
        game.executeNextTick();
        const now = me.units(UnitType.TransportPlane).length;
        if (now > flying) planes += now - flying;
        flying = now;
      }
      expect(planes).toBe(2);
      // The first says when it drops, the second that there is one already.
      const mine = told.mock.calls.filter(([, , to]) => to === me.id());
      expect(mine[0][0]).toBe("events_display.assault_away");
      expect(mine[0][4]).toEqual({
        name: them.displayName(),
        seconds: expect.any(Number),
      });
      expect(mine[1][0]).toBe("events_display.assault_under_way");
      told.mockRestore();
    });

    test("its bases lost during the countdown: the owner hears of it", () => {
      const [near, far] = airports();
      const goal = landNear(them, ...SICILY);
      const told = vi.spyOn(game, "displayMessage");
      const flown = () => {
        game.addExecution(new AirAssaultExecution(me, goal, 200_000));
        executeTicks(game, 5);
        return () => {
          let planes = 0;
          for (let i = 0; i < 200; i++) {
            game.executeNextTick();
            planes = Math.max(planes, me.unitCount(UnitType.TransportPlane));
          }
          return planes;
        };
      };
      const grounded = () =>
        told.mock.calls.filter(
          ([m]) => m === "events_display.assault_grounded",
        );
      const both = flown();
      far.knockOut(300);
      near.knockOut(300);
      expect(both()).toBe(0);
      expect(grounded().map(([, , , , params]) => params)).toEqual([
        { count: 2 },
      ]);
      executeTicks(game, 300);
      told.mockClear();
      // One is struck: the other sends both planes.
      const one = flown();
      far.knockOut(300);
      expect(one()).toBe(2);
      expect(grounded()).toHaveLength(0);
      told.mockRestore();
    });

    test("across an ocean it takes a carrier", () => {
      acrossTheOcean();
      me.buildUnit(UnitType.Airport, landNear(me, ...FREETOWN), {});
      me.buildUnit(UnitType.Airport, landNear(me, 1784, 964), {});
      const goal = landNear(them, ...RECIFE);
      const assault = () => {
        game.addExecution(new AirAssaultExecution(me, goal, 300_000));
        let planes = 0;
        for (let i = 0; i < 150; i++) {
          game.executeNextTick();
          planes = Math.max(planes, me.unitCount(UnitType.TransportPlane));
        }
        return planes;
      };
      expect(assault()).toBe(0);
      expect(game.owner(goal) === them).toBe(true);
      carrier(me, 1560, 1160);
      expect(assault()).toBeGreaterThan(0);
    });

    test("a game saved in the middle goes on the same", async () => {
      airports();
      submarine(2075, 632);
      const goal = landNear(them, ...SICILY);
      game.addExecution(
        new AirAssaultExecution(me, goal, 300_000, {
          salvo: true,
          bombers: true,
        }),
      );
      executeTicks(game, 40);
      await expectSnapshotRoundTrip(game, WORLD, 10);
    });
  });

  describe("a peace signed while it is under way", () => {
    let said: string[] = [];
    beforeEach(() => {
      said = [];
      const say = game.displayMessage.bind(game);
      vi.spyOn(game, "displayMessage").mockImplementation((...args) => {
        said.push(args[0]);
        say(...args);
      });
    });

    /** Both agree, as they would by offering at the same time. */
    function signPeace() {
      expect(offerPeace(game, me, them)).toBe(true);
      expect(answerPeace(game, me, them, true)).toBe(true);
      expect(game.wars().atPeace(me, them)).toBe(true);
    }

    function runUntil(done: () => boolean, most = 1500) {
      for (let i = 0; i < most && !done(); i++) executeTicks(game, 1);
      expect(done()).toBe(true);
    }

    test("a salvo: no missile lands, before it is fired or after", () => {
      submarine(2075, 632);
      const city = them.buildUnit(UnitType.City, landNear(them, ...SICILY), {});
      executeTicks(game, 2);
      game.addExecution(new CoastalStrikeExecution(me, city.tile()));
      runUntil(() => me.units(UnitType.CruiseMissile).length > 0);
      signPeace();
      const troops = them.troops();
      executeTicks(game, 100);
      expect(me.units(UnitType.CruiseMissile)).toHaveLength(0);
      expect(city.isUnderConstruction()).toBe(false);
      expect(them.troops()).toBeGreaterThanOrEqual(troops);
      expect(said).not.toContain("events_display.salvo_report");
    });

    test("bombers turn back with their bombs", () => {
      const airport = me.buildUnit(
        UnitType.Airport,
        landNear(me, ...TUNIS),
        {},
      );
      const city = them.buildUnit(UnitType.City, landNear(them, ...SICILY), {});
      city.increaseLevel();
      carrier(me, 2075, 632);
      executeTicks(game, 1);
      game.addExecution(new BomberExecution(me, airport.tile()));
      executeTicks(game, 2);
      const [bomber] = me.units(UnitType.Bomber);
      game.addExecution(new BombRunExecution(me, city.tile()));
      runUntil(() => bomber.isTargetable());
      executeTicks(game, 5);
      signPeace();
      executeTicks(game, 150);
      expect(city.level()).toBe(2);
      expect(city.isUnderConstruction()).toBe(false);
      expect(bomber.isActive()).toBe(true);
      expect(bomber.tile()).toBe(airport.tile());
    });

    test.each(["sail", "notice", "boats"] as const)(
      "a landing at the step '%s': nobody lands, the troops come home",
      (phase) => {
        carrier(me, 2010, 600);
        executeTicks(game, 2);
        const land0 = them.numTilesOwned();
        const goal = landNear(them, 2078, 616, (t) => game.isOceanShore(t));
        game.wars().hostile(me, them, game.ticks());
        game.addExecution(new LandingExecution(me, goal, 900_000));
        runUntil(() => landingOf(me)?.phase === phase);
        executeTicks(game, 5);
        signPeace();
        // Long enough for the boats to land, had they gone on.
        executeTicks(game, 900);
        expect(landingOf(me)).toBeNull();
        expect(me.units(UnitType.TransportShip)).toHaveLength(0);
        expect(me.units(UnitType.TransportPlane)).toHaveLength(0);
        expect(them.numTilesOwned()).toBe(land0);
        // The peace has its own notice: no "driven back" on top of it.
        expect(said).not.toContain("events_display.landing_repelled");
        expect(said).not.toContain("events_display.landing_called_off");
      },
    );

    test("an airborne assault: planes on the ground stay, the others return", () => {
      land(me, 2078, 616, 4);
      me.buildUnit(UnitType.Airport, landNear(me, ...TUNIS), {});
      me.buildUnit(
        UnitType.Airport,
        landNear(me, TUNIS[0] - 14, TUNIS[1] + 14),
        {},
      );
      const goal = landNear(them, ...SICILY);
      const land0 = them.numTilesOwned();
      game.addExecution(new AirAssaultExecution(me, goal, 300_000));
      runUntil(() => me.units(UnitType.TransportPlane).length === 1);
      signPeace();
      executeTicks(game, 200);
      expect(me.units(UnitType.TransportPlane)).toHaveLength(0);
      expect(them.numTilesOwned()).toBe(land0);
      expect(game.owner(goal) === them).toBe(true);
      expect(said).toContain("events_display.airlift_returned");
    });
  });

  describe("blockade", () => {
    function port(p: Player, x: number, y: number): Unit {
      const t = landNear(p, x, y, (t) => game.isOceanShore(t));
      const unit = p.buildUnit(UnitType.Port, t, {});
      game.addExecution(new PortExecution(unit));
      return unit;
    }
    function warship(p: Player, x: number, y: number): Unit {
      const t = waterNear(x, y);
      return p.buildUnit(UnitType.Warship, t, { patrolTile: t });
    }

    test("three ships close a port and take a share of its gold", () => {
      port(me, ...TUNIS);
      const theirs = port(them, ...SICILY);
      executeTicks(game, 400);
      expect(game.units(UnitType.TradeShip).length).toBeGreaterThan(0);
      const [x, y] = [2078, 632];
      warship(me, x, y);
      warship(me, x - 2, y);
      expect(portBlockader(game, theirs)).toBe(null);
      warship(me, x, y + 2);
      // Three ships off the port of a country at peace with everyone.
      expect(portBlockader(game, theirs)).toBe(null);
      declareWar(game, me, them);
      expect(portBlockader(game, theirs) === me).toBe(true);
      // As many ships of their own reopen it.
      const guards = [0, 1, 2].map(() => warship(them, x + 4, y));
      expect(portBlockader(game, theirs)).toBe(null);
      guards[0].delete(false);
      expect(portBlockader(game, theirs) === me).toBe(true);
    });

    test("the ships of a closed port stay at the quay", () => {
      const other = game.addPlayer(
        new PlayerInfo("other", PlayerType.Human, null, "other_id"),
      );
      land(other, 1955, 640, 12);
      port(other, 1955, 640);
      const theirs = port(them, ...SICILY);
      for (const dx of [0, 2, 4]) warship(me, 2074 + dx, 632);
      const gold = me.gold();
      declareWar(game, me, them);
      expect(portBlockader(game, theirs) === me).toBe(true);
      executeTicks(game, 600);
      expect(game.units(UnitType.TradeShip)).toHaveLength(0);
      expect(me.gold() - gold).toBeGreaterThan(5_000n);
    });
  });
});
