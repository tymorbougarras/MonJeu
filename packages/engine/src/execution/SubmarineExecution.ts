import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  MessageType,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  AIRPORT_SONAR_RANGE,
  PORT_SONAR_RANGE,
  SUBMARINE_RELOAD_SECONDS,
  TORPEDO_DAMAGE,
  TORPEDO_RANGE,
  TORPEDO_RELOAD_TICKS,
  TORPEDO_REVEAL_TICKS,
  TORPEDO_WARSHIP_DAMAGE,
  WARSHIP_SONAR_RANGE,
} from "@sovnation/engine-lib/game/Balance";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { zInt, zRef, zTile } from "@sovnation/engine-lib/snapshot/SnapshotType";
import { findMinimumBy } from "@sovnation/engine-lib/Util";
import { z } from "zod";
import { underCoastalGuns } from "../game/CoastalToll";
import {
  Execution,
  Game,
  isUnit,
  OwnerComp,
  Unit,
  UnitParams,
} from "../game/Game";
import { WaterPathFinder } from "../pathfinding/PathFinder";
import { PathStatus } from "../pathfinding/types";
import { execSnapshotType } from "../snapshot/ExecutionSnapshot";
import {
  restoreWaterPathFinder,
  WaterPathFinderSchema,
  waterPathFinderState,
} from "../snapshot/PathfinderSnapshots";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../snapshot/SnapshotContext";
import { ShellExecution } from "./ShellExecution";
import { Cruise, CruiseStateSchema, cruiseState } from "./utils/Cruise";
import { areFoesAtSea, firesAt, sameSide } from "./utils/NavalCombat";
import { keepStationAfloat, launchTile } from "./utils/NavalFormation";
import { roadsteadOff } from "./utils/Seamanship";
import { stormStation, weighStorms } from "./utils/Storms";
import { hasWaterLineOfSight } from "./utils/WaterLineOfSight";
import { winterStation } from "./utils/Winter";

/** After firing missiles, a submarine stays revealed this long (ticks, 20 s). */
export const SUBMARINE_REVEAL_TICKS = 200;
/** Reload time of its salvo of cruise missiles (ticks). */
export const SUBMARINE_RELOAD_TICKS = SUBMARINE_RELOAD_SECONDS * 10;
/** Detection is re-checked every this many ticks. */
const DETECTION_INTERVAL = 5;
/** It stalks enemy ships this close to it... */
export const SUBMARINE_HUNT_RANGE = 60;
/** ...as long as the hunt stays this close to its station. */
export const SUBMARINE_LEASH = 90;
/** Targets are looked for every this many ticks. */
const HUNT_INTERVAL = 5;
/** Its route to a moving prey is re-planned this often (ticks). */
const STALK_REPLAN_TICKS = 5;
/** It fires from this far: inside its range, outside their sonar. */
const FIRING_DISTANCE = TORPEDO_RANGE - 4;
/** It lets no warship come closer than that. */
const KEEP_OFF = WARSHIP_SONAR_RANGE + 5;
/** From one it hunts, it backs off this long (ticks) before it aims again... */
const BACK_OFF_TICKS = 10;
/** ...from those too many for it, for this long, or until this far. */
const EVADE_TICKS = 120;
const EVADE_CLEARANCE = 45;
/** It leaves alone a warship with this many beside it, itself included. */
const PACK = 3;
const PACK_RANGE = 60;
/** Tiles it makes in a tick when it slips away, or runs to a prey far off. */
const RUSH = 2;
/** ...and running from a pack. */
const FLIGHT = 3;
/** No merchant is worth a torpedo with a hostile warship this close. */
const QUIET_RANGE = 60;
/** Below this share of its hull it goes home to mend, up to the second. */
const REPAIR_HULL = 0.4;
const MENDED_HULL = 0.9;
/** What it mends per tick by its port, at the most this far from it. */
const PORT_REPAIR = 2;
const BERTH_RANGE = 20;
/** At sea and left alone that long, it mends one point this often (ticks). */
const QUIET_TICKS = 100;
const SEA_REPAIR_TICKS = 3;
/** How far off its port it lies: open water. */
const ROADSTEAD_RADIUS = 9;
/** With no port to mend in, it looks for one again this much later. */
const PORT_RETRY_TICKS = 100;
/** It has reached the spot it was sent to within this distance. */
const ARRIVED_DIST = 4;
/** Under way, it goes round the warships this close to its course... */
const DETOUR_LOOK = 60;
/** ...this far from them, and spends no more than that on it (ticks). */
const DETOUR_CLEARANCE = KEEP_OFF + 4;
const DETOUR_TICKS = 300;
/** Its owner is told that it is heard once in this many ticks. */
const HEARD_NOTICE_TICKS = 600;

/**
 * Sonar: warships, and ports and airports from closer. A carrier can't see
 * below the waves: that is the submarine's prey.
 */
const SONAR: Partial<Record<UnitType, number>> = {
  [UnitType.Warship]: WARSHIP_SONAR_RANGE,
  [UnitType.Port]: PORT_SONAR_RANGE,
  [UnitType.Airport]: AIRPORT_SONAR_RANGE,
};
const DETECTORS = [UnitType.Warship, UnitType.Port, UnitType.Airport];

/** What its torpedoes hit, the best first. */
const TORPEDO_TARGETS = [
  UnitType.AircraftCarrier,
  UnitType.Warship,
  UnitType.TransportShip,
  UnitType.TradeShip,
] as const;
const RANKS: Partial<Record<UnitType, number>> = {
  [UnitType.AircraftCarrier]: 0,
  [UnitType.TransportShip]: 1,
  [UnitType.Warship]: 2,
  [UnitType.TradeShip]: 3,
};

/**
 * A nuclear attack submarine, built at a port and sent where you click, like
 * a warship. It carries a salvo of cruise missiles for coasts
 * (CoastalStrikeExecution), and torpedoes. It is stealthy rather than
 * invisible: it can't be targeted (and enemies don't see it) unless it sails
 * near an enemy warship, port or airport, or has just fired. On its own it:
 * - torpedoes enemy carriers (two submarines sink one), landing craft,
 *   warships that sail alone or in twos, and the merchants of a country at
 *   war with it, from further than their sonar hears;
 * - stalks them near its station, but the merchants;
 * - keeps out of the reach of the warships' sonar, slips away from those that
 *   are too many for it, and comes back once they have gone;
 * - badly hurt, goes home to mend, then comes back to its station.
 * Sent somewhere by a person, it goes, whatever is on its way.
 */
export class SubmarineExecution implements Execution {
  private active = true;
  private mg: Game;
  private sub: Unit | null = null;
  private pathfinder: WaterPathFinder;
  private torpedoReadyAt = 0;
  private revealedUntil = 0;
  /** What it is stalking, or null. */
  private prey: Unit | null = null;
  /** Where its route to the prey leads, and since when. */
  private stalkDst: TileRef | null = null;
  private stalkAt = 0;
  /** Where the warship it keeps away from was, while it slips away. */
  private evadeFrom: TileRef | null = null;
  private evadeUntil = 0;
  private cruise: Cruise;
  /** The last order it has taken note of (Unit.orderedAt). */
  private seenOrder = -Infinity;
  /** A person's order it has not carried out yet. */
  private underWay = false;
  /** The water it sails by to go round a warship, or null. */
  private detour: TileRef | null = null;
  /** It goes round them until then, past which it goes straight. */
  private detourUntil = 0;
  /** The water off the port it mends at, or null. */
  private refuge: TileRef | null = null;
  private noPortUntil = 0;
  private heardAt = -HEARD_NOTICE_TICKS;
  /** Its station is not safe to go back to, as of its last look. */
  private isWaiting = false;

  constructor(
    private input: (UnitParams<UnitType.Submarine> & OwnerComp) | Unit,
  ) {}

  init(mg: Game, ticks: number): void {
    this.mg = mg;
    this.pathfinder = new WaterPathFinder(mg);
    if (isUnit(this.input)) {
      this.sub = this.input;
      this.seenOrder = this.sub.orderedAt();
      this.cruise = new Cruise(mg, this.sub);
      return;
    }
    const owner = this.input.owner;
    const spawn = owner.canBuild(UnitType.Submarine, this.input.patrolTile);
    if (spawn === false) {
      this.active = false;
      return;
    }
    const random = new PseudoRandom(
      ticks * 7919 + owner.smallID() * 131 + owner.units().length,
    );
    const start = launchTile(
      mg,
      spawn,
      mg.getWaterComponent(this.input.patrolTile),
      random,
    );
    this.sub = owner.buildUnit(UnitType.Submarine, start, {
      patrolTile: this.input.patrolTile,
    });
    this.input = this.sub;
    this.cruise = new Cruise(mg, this.sub);
    this.sub.setTargetable(false);
  }

  tick(ticks: number): void {
    const sub = this.sub;
    if (sub === null || !sub.isActive()) {
      this.active = false;
      return;
    }
    if (sub.health() <= 0) {
      sub.delete();
      this.active = false;
      return;
    }

    const lastLaunch = sub.missileTimerQueue()[0];
    if (
      lastLaunch !== undefined &&
      ticks - lastLaunch >= SUBMARINE_RELOAD_TICKS
    ) {
      sub.reloadMissile();
    }

    const firedRecently =
      (lastLaunch !== undefined &&
        ticks - lastLaunch < SUBMARINE_REVEAL_TICKS) ||
      ticks - sub.empFiredAt() < SUBMARINE_REVEAL_TICKS ||
      ticks < this.revealedUntil;
    if (firedRecently) {
      sub.setTargetable(true);
    } else if (ticks % DETECTION_INTERVAL === 0) {
      const ear = whoHears(this.mg, sub.tile(), sub);
      sub.setTargetable(ear !== null);
      if (ear !== null) this.tellHeard(sub, ear, ticks);
    }

    this.mend(sub, ticks);
    this.takeOrders(sub);
    if (ticks >= this.torpedoReadyAt && ticks % HUNT_INTERVAL === 0) {
      this.maybeFireTorpedo(sub, ticks);
    }
    // SovNation: caught in the ice, its torpedoes still run.
    if (this.mg.isIcebound(sub.tile())) return;
    if (this.underWay) {
      const station = this.station(sub);
      this.goRound(sub, station, ticks);
      this.sailTo(sub, this.detour ?? station);
      return;
    }
    if (this.slipAway(sub, ticks)) return;
    if (this.refuge !== null) {
      this.sailTo(sub, this.refuge);
      return;
    }
    if (this.hunt(sub, ticks)) return;
    this.sailTo(sub, this.station(sub));
  }

  /** Where it was sent, or as near as the ice and the storms let it. */
  private station(sub: Unit): TileRef | null {
    keepStationAfloat(this.mg, sub);
    const station = sub.warshipState().patrolTile;
    if (station === undefined) return null;
    const open = winterStation(this.mg, sub.tile(), station);
    // An order is carried out, whatever the weather.
    return this.underWay ? open : stormStation(this.mg, sub, open);
  }

  /** A person's order is carried out first: no hunt, no detour, no port. */
  private takeOrders(sub: Unit) {
    const orderedAt = sub.orderedAt();
    if (orderedAt !== this.seenOrder) {
      this.seenOrder = orderedAt;
      this.goBackOnStation(sub);
      this.evadeFrom = null;
      this.prey = null;
      this.underWay =
        sub.owner().type() === PlayerType.Human || sub.missionId() !== null;
      this.detour = null;
      this.detourUntil = this.mg.ticks() + DETOUR_TICKS;
    }
    if (!this.underWay) return;
    const station = this.station(sub);
    this.underWay =
      station !== null && !this.mg.sea().hasCome(sub, station, ARRIVED_DIST);
  }

  /**
   * On its way to `station`, it keeps out of the hearing of the warships by
   * its course: it goes round them, on the side it is already on.
   */
  private goRound(sub: Unit, station: TileRef | null, ticks: number) {
    const mg = this.mg;
    const here = sub.tile();
    if (
      station === null ||
      ticks >= this.detourUntil ||
      (this.detour !== null &&
        mg.euclideanDistSquared(here, this.detour) <=
          ARRIVED_DIST * ARRIVED_DIST)
    ) {
      this.detour = null;
    }
    if (station === null || ticks >= this.detourUntil) return;
    if (ticks % DETECTION_INTERVAL !== 0) return;
    const dx = mg.x(station) - mg.x(here);
    const dy = mg.y(station) - mg.y(here);
    const far = Math.sqrt(dx * dx + dy * dy);
    if (far === 0) return;
    let nearest = Infinity;
    for (const { unit } of mg.nearbyUnits(
      here,
      DETOUR_LOOK,
      UnitType.Warship,
    )) {
      if (!this.hostile(sub, unit)) continue;
      const wx = mg.x(unit.tile());
      const wy = mg.y(unit.tile());
      const along = ((wx - mg.x(here)) * dx + (wy - mg.y(here)) * dy) / far;
      // Behind it, further than its spot, or already the nearest one seen.
      if (along <= 0 || along >= far || along >= nearest) continue;
      const off = ((wy - mg.y(here)) * dx - (wx - mg.x(here)) * dy) / far;
      if (Math.abs(off) >= KEEP_OFF) continue;
      // Sent right beside it, there is no way round.
      if (
        mg.euclideanDistSquared(unit.tile(), station) <=
        DETOUR_CLEARANCE * DETOUR_CLEARANCE
      ) {
        continue;
      }
      const side = off >= 0 ? -1 : 1;
      for (const s of [side, -side]) {
        const by = this.openWater(
          here,
          wx - (s * dy * DETOUR_CLEARANCE) / far,
          wy + (s * dx * DETOUR_CLEARANCE) / far,
        );
        if (by === null) continue;
        this.detour = by;
        nearest = along;
        break;
      }
    }
  }

  /** The water at (x, y), if it can go there straight from `here`. */
  private openWater(here: TileRef, x: number, y: number): TileRef | null {
    const mg = this.mg;
    const rx = Math.round(x);
    const ry = Math.round(y);
    if (!mg.isValidCoord(rx, ry)) return null;
    const tile = mg.ref(rx, ry);
    if (!mg.isWater(tile) || mg.isClosedWater(tile)) return null;
    return hasWaterLineOfSight(mg, here, tile) ? tile : null;
  }

  /** Under way to `dst`: as many tiles as its pace allows. */
  private sailTo(sub: Unit, dst: TileRef | null) {
    const sea = this.mg.sea();
    let at = sea.pilotOf(sub);
    if (dst === null || dst === at) {
      this.cruise.slow();
      return;
    }
    const isBound = dst === sub.warshipState().patrolTile;
    const company = isBound ? this.cruise.inCompany() : null;
    if (company !== null) {
      sea.sail(sub, company.tile, { passage: true, guide: company.guide });
      return;
    }
    if (!sea.isClose(sub)) return;
    if (this.detour === null) {
      weighStorms(this.mg, sub, this.pathfinder, at, dst, {
        pace: this.cruise.speed(),
        ordered: this.underWay && sub.owner().type() === PlayerType.Human,
      });
    }
    const tiles = this.cruise.tiles(this.mg.manhattanDist(at, dst));
    for (let i = 0; i < tiles; i++) {
      // Unseen or not, it keeps clear of the guns of foreign coasts.
      const result = this.pathfinder.next(at, dst, undefined, sub.owner());
      if (result.status === PathStatus.NOT_FOUND) {
        if (this.detour !== null) {
          this.detour = null;
          this.detourUntil = 0;
          return;
        }
        this.underWay = false;
        if (this.refuge !== null) this.goBackOnStation(sub);
        else sub.updateWarshipState({ patrolTile: sub.tile() });
      }
      if (result.status !== PathStatus.NEXT) break;
      if (i > 0 && this.mg.isSolidIce(result.node)) break;
      at = result.node;
    }
    sea.sail(sub, at, { passage: isBound });
  }

  // ---- Repairs -------------------------------------------------------------

  /**
   * It mends by its port, and slowly at sea when it is left alone. Badly hurt
   * it goes home for it, unless a person has just sent it elsewhere.
   */
  private mend(sub: Unit, ticks: number) {
    const hull = sub.health() / sub.maxHealth();
    if (hull >= MENDED_HULL && this.refuge !== null) this.goBackOnStation(sub);
    if (hull >= 1 || sub.owner().inDoomsdayClock()) return;
    const isBerthed =
      this.refuge !== null &&
      this.mg.sea().hasCome(sub, this.refuge, BERTH_RANGE);
    if (isBerthed) {
      sub.modifyHealth(PORT_REPAIR);
    } else if (
      ticks % SEA_REPAIR_TICKS === 0 &&
      ticks - sub.warshipState().lastCombatTick > QUIET_TICKS
    ) {
      sub.modifyHealth(1);
    }
    if (
      this.refuge !== null ||
      this.underWay ||
      hull >= REPAIR_HULL ||
      ticks < this.noPortUntil
    ) {
      return;
    }
    this.refuge = this.waterOffPort(sub);
    if (this.refuge === null) this.noPortUntil = ticks + PORT_RETRY_TICKS;
    else sub.updateWarshipState({ state: "retreating" });
  }

  private goBackOnStation(sub: Unit) {
    this.refuge = null;
    sub.updateWarshipState({ state: "patrolling" });
  }

  /** The water off its nearest port on that sea, out of reach of any gun. */
  private waterOffPort(sub: Unit): TileRef | null {
    const mg = this.mg;
    const owner = sub.owner();
    const sea = mg.getWaterComponent(sub.tile());
    if (sea === null) return null;
    const port = findMinimumBy(
      owner.units(UnitType.Port),
      (p) => mg.euclideanDistSquared(p.tile(), sub.tile()),
      (p) =>
        p.isActive() &&
        !p.isUnderConstruction() &&
        mg.hasWaterComponent(p.tile(), sea) &&
        !underCoastalGuns(mg, owner, p.tile(), ROADSTEAD_RADIUS),
    );
    return port === null
      ? null
      : roadsteadOff(mg, port.tile(), sea, ROADSTEAD_RADIUS);
  }

  // ---- Hunting -------------------------------------------------------------

  private hostile(sub: Unit, unit: Unit): boolean {
    return unit.isActive() && firesAt(this.mg, sub.owner(), unit);
  }

  /** Whether that warship has too many others beside it to be attacked. */
  private isInPack(sub: Unit, warship: Unit): boolean {
    let ships = 0;
    for (const { unit } of this.mg.nearbyUnits(
      warship.tile(),
      PACK_RANGE,
      UnitType.Warship,
    )) {
      if (this.hostile(sub, unit) && ++ships >= PACK) return true;
    }
    return false;
  }

  /**
   * Whether a torpedo is worth giving itself away for. A merchant is, in a
   * war, unless it trades with its own side or a warship would hear.
   */
  private isWorthIt(sub: Unit, target: Unit): boolean {
    const mg = this.mg;
    const owner = sub.owner();
    switch (target.type()) {
      case UnitType.Warship:
        return (
          // On its way, it gives itself away for nothing less than a carrier.
          !this.underWay &&
          target.warshipState().state !== "docked" &&
          (sub.isTargetable() || !this.isInPack(sub, target))
        );
      case UnitType.TradeShip: {
        const bound = target.targetUnit()?.owner();
        return (
          mg.wars().atWar(owner, target.owner()) &&
          (bound === undefined || !sameSide(bound, owner)) &&
          !mg.anyUnitNearby(sub.tile(), QUIET_RANGE, [UnitType.Warship], (w) =>
            this.hostile(sub, w),
          )
        );
      }
      default:
        return true;
    }
  }

  /**
   * Torpedoes the best target in range across open water: carriers first,
   * then landing craft, then the most damaged warship, then merchants. Firing
   * gives it away for a moment.
   */
  private maybeFireTorpedo(sub: Unit, ticks: number) {
    let best: Unit | null = null;
    let bestKey: number[] | null = null;
    for (const { unit, distSquared } of this.mg.nearbyUnits(
      sub.tile(),
      TORPEDO_RANGE,
      TORPEDO_TARGETS,
    )) {
      if (!this.hostile(sub, unit)) continue;
      const key = [
        RANKS[unit.type()]!,
        unit.hasHealth() ? unit.health() : 0,
        distSquared,
        unit.id(),
      ];
      if (bestKey !== null && !lexLess(key, bestKey)) continue;
      if (!hasWaterLineOfSight(this.mg, sub.tile(), unit.tile())) continue;
      if (!this.isWorthIt(sub, unit)) continue;
      best = unit;
      bestKey = key;
    }
    if (best === null) return;
    this.mg.addExecution(
      new ShellExecution(
        sub.tile(),
        sub.owner(),
        sub,
        best,
        best.type() === UnitType.Warship
          ? TORPEDO_WARSHIP_DAMAGE
          : TORPEDO_DAMAGE,
      ),
    );
    this.torpedoReadyAt = ticks + TORPEDO_RELOAD_TICKS;
    this.revealedUntil = ticks + TORPEDO_REVEAL_TICKS;
    sub.setTargetable(true);
  }

  /**
   * Warships close enough to hear it soon: it slips away, for a moment from
   * one that it hunts, well clear of those that are too many for it. Whether
   * it does so in this tick.
   */
  private slipAway(sub: Unit, ticks: number): boolean {
    const hunter = this.nearestHostileWarship(sub);
    if (hunter !== null && !this.carrierInSights(sub)) {
      const hunted = hunter === this.prey;
      this.evadeFrom = hunted ? hunter.tile() : this.middleOfPack(sub);
      this.evadeUntil = ticks + (hunted ? BACK_OFF_TICKS : EVADE_TICKS);
      if (!hunted) this.prey = null;
    }
    if (
      this.evadeFrom === null ||
      ticks >= this.evadeUntil ||
      this.mg.euclideanDistSquared(sub.tile(), this.evadeFrom) >=
        (this.prey === null ? EVADE_CLEARANCE : FIRING_DISTANCE) ** 2
    ) {
      this.evadeFrom = null;
      // Those it fled from are still there: it waits for them to go.
      return this.prey === null && this.waitsOffStation(sub, ticks);
    }
    const sea = this.mg.sea();
    let at = sea.pilotOf(sub);
    const steps = !sea.isClose(sub) ? 0 : this.prey === null ? FLIGHT : RUSH;
    for (let i = 0; i < steps; i++) {
      // Cornered in a bay, it lies still: sailing back to its station would
      // take it to the warship, then away again, and so on.
      const away = this.stepAwayFrom(at, this.evadeFrom);
      if (away === null) break;
      at = away;
    }
    sea.sail(sub, at);
    return true;
  }

  /**
   * Its station is within the hearing of warships that are too many for it:
   * it stays where it is, out of their reach.
   */
  private waitsOffStation(sub: Unit, ticks: number): boolean {
    const station = sub.warshipState().patrolTile;
    if (station === undefined || this.refuge !== null) return false;
    const d2 = this.mg.euclideanDistSquared(sub.tile(), station);
    if (d2 > SUBMARINE_LEASH * SUBMARINE_LEASH || d2 <= KEEP_OFF * KEEP_OFF) {
      return false;
    }
    if (ticks % HUNT_INTERVAL !== 0) return this.isWaiting;
    this.isWaiting = this.mg.anyUnitNearby(
      station,
      KEEP_OFF,
      [UnitType.Warship],
      (w) => this.hostile(sub, w) && this.isInPack(sub, w),
    );
    return this.isWaiting;
  }

  /** A carrier it can torpedo now: worth staying for, even if spotted. */
  private carrierInSights(sub: Unit): boolean {
    return this.mg.anyUnitNearby(
      sub.tile(),
      TORPEDO_RANGE,
      [UnitType.AircraftCarrier],
      (c) => this.hostile(sub, c),
    );
  }

  /**
   * The middle of the warships around it. Running from the nearest one, it
   * would turn back and forth between them.
   */
  private middleOfPack(sub: Unit): TileRef {
    const mg = this.mg;
    let [n, x, y] = [0, 0, 0];
    for (const { unit } of mg.nearbyUnits(
      sub.tile(),
      EVADE_CLEARANCE,
      UnitType.Warship,
    )) {
      if (unit.warshipState().state === "docked") continue;
      if (!this.hostile(sub, unit)) continue;
      n++;
      x += mg.x(unit.tile());
      y += mg.y(unit.tile());
    }
    return mg.ref(Math.round(x / n), Math.round(y / n));
  }

  /** The nearest hostile warship too close to it, or null. */
  private nearestHostileWarship(sub: Unit): Unit | null {
    let best: Unit | null = null;
    let bestD = Infinity;
    for (const { unit, distSquared } of this.mg.nearbyUnits(
      sub.tile(),
      KEEP_OFF,
      UnitType.Warship,
    )) {
      // Tied up at the quay, it neither listens nor fires.
      if (unit.warshipState().state === "docked") continue;
      if (!this.hostile(sub, unit)) continue;
      if (
        distSquared < bestD ||
        (distSquared === bestD && best !== null && unit.id() < best.id())
      ) {
        best = unit;
        bestD = distSquared;
      }
    }
    return best;
  }

  /** Closes in on its prey, or lies in wait. Whether it has any. */
  private hunt(sub: Unit, ticks: number): boolean {
    if (ticks % HUNT_INTERVAL === 0) this.prey = this.findPrey(sub);
    if (this.prey !== null && !this.validPrey(sub, this.prey)) {
      this.prey = null;
    }
    if (this.prey === null) return false;
    const d2 = this.mg.euclideanDistSquared(sub.tile(), this.prey.tile());
    const sea = this.mg.sea();
    // Close enough to fire: hold still, it's quieter.
    if (
      d2 <= FIRING_DISTANCE * FIRING_DISTANCE &&
      hasWaterLineOfSight(this.mg, sub.tile(), this.prey.tile())
    ) {
      sea.hold(sub);
      return true;
    }
    if (!sea.isClose(sub)) return true;
    let at = sea.pilotOf(sub);
    const tiles = d2 > (TORPEDO_RANGE + RUSH) ** 2 ? RUSH : 1;
    for (let i = 0; i < tiles; i++) {
      const step = this.stalk(at, this.prey.tile(), ticks);
      if (step === null) break;
      at = step;
    }
    if (at === sea.pilotOf(sub)) return false;
    sea.sail(sub, at);
    return true;
  }

  /** Carriers, landing craft, then lone warships, near it and its station. */
  private findPrey(sub: Unit): Unit | null {
    let best: Unit | null = null;
    let bestKey: number[] | null = null;
    for (const { unit, distSquared } of this.mg.nearbyUnits(
      sub.tile(),
      SUBMARINE_HUNT_RANGE,
      [UnitType.AircraftCarrier, UnitType.TransportShip, UnitType.Warship],
    )) {
      const key = [RANKS[unit.type()]!, distSquared, unit.id()];
      if (bestKey !== null && !lexLess(key, bestKey)) continue;
      if (!this.validPrey(sub, unit)) continue;
      if (unit.type() === UnitType.Warship && this.isInPack(sub, unit)) {
        continue;
      }
      best = unit;
      bestKey = key;
    }
    return best;
  }

  private validPrey(sub: Unit, prey: Unit): boolean {
    if (!this.hostile(sub, prey)) return false;
    if (
      prey.type() === UnitType.Warship &&
      prey.warshipState().state === "docked"
    ) {
      return false;
    }
    const station = sub.warshipState().patrolTile ?? sub.tile();
    if (
      this.mg.euclideanDistSquared(station, prey.tile()) >
      SUBMARINE_LEASH * SUBMARINE_LEASH
    ) {
      return false;
    }
    const component = this.mg.getWaterComponent(sub.tile());
    return (
      component === null || this.mg.hasWaterComponent(prey.tile(), component)
    );
  }

  /**
   * The next tile on its route to a prey that moves, or null. Along a route,
   * even close: straight at it, a cape in between held it there for good.
   */
  private stalk(from: TileRef, to: TileRef, ticks: number): TileRef | null {
    if (
      this.stalkDst === null ||
      this.stalkDst === from ||
      ticks - this.stalkAt >= STALK_REPLAN_TICKS
    ) {
      this.stalkDst = to;
      this.stalkAt = ticks;
    }
    const result = this.pathfinder.next(from, this.stalkDst);
    if (result.status === PathStatus.NEXT) return result.node;
    this.stalkDst = null;
    return null;
  }

  /** The water neighbour that gets farthest from `threat`, or null. */
  private stepAwayFrom(from: TileRef, threat: TileRef): TileRef | null {
    let best: TileRef | null = null;
    let bestD = this.mg.euclideanDistSquared(from, threat);
    for (const n of this.mg.neighbors(from)) {
      if (!this.mg.isWater(n) || this.mg.isClosedWater(n)) continue;
      const d = this.mg.euclideanDistSquared(n, threat);
      if (d > bestD) {
        best = n;
        bestD = d;
      }
    }
    return best;
  }

  /** Its owner is told who hears it, once in a while. */
  private tellHeard(sub: Unit, by: Unit, ticks: number) {
    if (sub.owner().type() !== PlayerType.Human) return;
    const told = this.heardAt;
    this.heardAt = ticks;
    if (ticks - told < HEARD_NOTICE_TICKS) return;
    this.mg.displayMessage(
      "events_display.submarine_heard",
      MessageType.NAVAL_INVASION_INBOUND,
      sub.owner().id(),
      undefined,
      { name: by.owner().displayName() },
      sub.id(),
      by.owner().id(),
      sub.tile(),
    );
  }

  isActive(): boolean {
    return this.active;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    if (!isUnit(this.input) && this.sub === null) {
      return SubmarineSnapshot.write({
        active: this.active,
        sub: null,
        pathfinder: null,
        owner: w.player(this.input.owner),
        patrolTile: this.input.patrolTile,
        torpedoReadyAt: this.torpedoReadyAt,
        revealedUntil: this.revealedUntil,
        prey: null,
        evadeFrom: this.evadeFrom,
        evadeUntil: this.evadeUntil,
      });
    }
    const sub = this.sub ?? (this.input as Unit);
    return SubmarineSnapshot.write({
      active: this.active,
      sub: w.unit(sub),
      pathfinder: waterPathFinderState(this.pathfinder),
      owner: w.player(sub.owner()),
      patrolTile: sub.tile(),
      torpedoReadyAt: this.torpedoReadyAt,
      revealedUntil: this.revealedUntil,
      prey: this.prey === null ? null : w.unit(this.prey),
      stalkDst: this.stalkDst,
      stalkAt: this.stalkAt,
      evadeFrom: this.evadeFrom,
      evadeUntil: this.evadeUntil,
      ...cruiseState(this.cruise, w),
      ...(Number.isFinite(this.seenOrder) ? { seenOrder: this.seenOrder } : {}),
      ...(this.underWay ? { underWay: true } : {}),
      ...(this.detour === null ? {} : { detour: this.detour }),
      ...(this.detourUntil === 0 ? {} : { detourUntil: this.detourUntil }),
      ...(this.refuge === null ? {} : { refuge: this.refuge }),
      ...(this.noPortUntil === 0 ? {} : { noPortUntil: this.noPortUntil }),
      ...(this.isWaiting ? { isWaiting: true } : {}),
      heardAt: this.heardAt,
    });
  }

  restoreSnapshot(s: SubmarineState, r: SnapshotReader): void {
    this.active = s.active;
    this.torpedoReadyAt = s.torpedoReadyAt ?? 0;
    this.revealedUntil = s.revealedUntil ?? 0;
    this.prey = s.prey === null || s.prey === undefined ? null : r.unit(s.prey);
    this.stalkDst = s.stalkDst ?? null;
    this.stalkAt = s.stalkAt ?? 0;
    this.evadeFrom = s.evadeFrom ?? null;
    this.evadeUntil = s.evadeUntil ?? 0;
    this.seenOrder = s.seenOrder ?? -Infinity;
    this.underWay = s.underWay ?? false;
    this.detour = s.detour ?? null;
    this.detourUntil = s.detourUntil ?? 0;
    this.refuge = s.refuge ?? null;
    this.noPortUntil = s.noPortUntil ?? 0;
    this.isWaiting = s.isWaiting ?? false;
    this.heardAt = s.heardAt ?? -HEARD_NOTICE_TICKS;
    if (s.sub !== null) {
      this.sub = r.unit(s.sub);
      this.input = this.sub;
      this.cruise = new Cruise(r.game, this.sub).restore(s.cruise, r);
      this.mg = r.game;
      this.pathfinder =
        s.pathfinder !== null
          ? restoreWaterPathFinder(r.game, s.pathfinder)
          : new WaterPathFinder(r.game);
    } else {
      this.sub = null;
      this.input = { owner: r.player(s.owner), patrolTile: s.patrolTile };
    }
  }
}

function lexLess(a: readonly number[], b: readonly number[]): boolean {
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return a[i] < b[i];
  }
  return false;
}

/**
 * The port or airport of a country it is not at peace with, or the warship
 * that fights it, that hears it at `tile`; or null.
 */
function whoHears(mg: Game, tile: TileRef, sub: Unit): Unit | null {
  const owner = sub.owner();
  let ear: Unit | null = null;
  mg.anyUnitNearby(tile, WARSHIP_SONAR_RANGE, DETECTORS, (u) => {
    const range = SONAR[u.type()]!;
    if (
      !u.isActive() ||
      u.isUnderConstruction() ||
      u.owner() === owner ||
      u.owner().isPeacefulWith(owner) ||
      (u.type() === UnitType.Warship && !areFoesAtSea(mg, u.owner(), owner)) ||
      mg.euclideanDistSquared(tile, u.tile()) > range * range
    ) {
      return false;
    }
    ear = u;
    return true;
  });
  return ear;
}

const SubmarineStateSchema = z.object({
  active: z.boolean(),
  sub: zRef().nullable(),
  pathfinder: WaterPathFinderSchema.nullable(),
  owner: zInt(),
  patrolTile: zInt(),
  // Absent in snapshots from before torpedoes.
  torpedoReadyAt: zInt().optional(),
  revealedUntil: zInt().optional(),
  prey: zRef().nullable().optional(),
  stalkDst: zTile().nullable().optional(),
  stalkAt: zInt().optional(),
  evadeFrom: zTile().nullable().optional(),
  evadeUntil: zInt().optional(),
  cruise: CruiseStateSchema.optional(),
  seenOrder: zInt().optional(),
  underWay: z.boolean().optional(),
  detour: zTile().optional(),
  detourUntil: zInt().optional(),
  refuge: zTile().optional(),
  noPortUntil: zInt().optional(),
  isWaiting: z.boolean().optional(),
  heardAt: zInt().optional(),
});
type SubmarineState = z.infer<typeof SubmarineStateSchema>;

export const SubmarineSnapshot = execSnapshotType({
  name: "Submarine",
  version: 1,
  schema: SubmarineStateSchema,
  cls: () => SubmarineExecution,
});
