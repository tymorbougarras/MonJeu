import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  MessageType,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { cosTurn } from "@sovnation/engine-lib/DetMath";
import { isCarrierInService } from "@sovnation/engine-lib/game/Airlift";
import {
  COASTAL_BATTERY_DAMAGE,
  COASTAL_BATTERY_RELOAD_TICKS,
} from "@sovnation/engine-lib/game/CoastalBattery";
import { PASSAGE_CHASE } from "@sovnation/engine-lib/game/Passages";
import { HUNT_CHASE, HUNT_RANGE } from "@sovnation/engine-lib/game/SeaRules";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import {
  zFinite,
  zInt,
  zPlayerRef,
  zRandom,
  zRef,
  zTile,
} from "@sovnation/engine-lib/snapshot/SnapshotType";
import { findMinimumBy } from "@sovnation/engine-lib/Util";
import { z } from "zod";
import { underCoastalGuns } from "../game/CoastalToll";
import { missionOf } from "../game/Fleet";
import {
  Execution,
  Game,
  isUnit,
  OwnerComp,
  Player,
  Unit,
  UnitParams,
} from "../game/Game";
import { isGrounded } from "../game/influence/Embargo";
import { WaterPathFinder } from "../pathfinding/PathFinder";
import { PathResult, PathStatus } from "../pathfinding/types";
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
import { shoreTarget } from "./strike/ShoreFire";
import { Cruise, CruiseStateSchema, cruiseState } from "./utils/Cruise";
import {
  CONVOY_ESCORT_RADIUS,
  areFoesAtSea,
  engages,
  firesAt,
  isCovered,
  sameSide,
  underCarrierCover,
} from "./utils/NavalCombat";
import {
  keepStationAfloat,
  launchTile,
  nearestWater,
  shipSeed,
} from "./utils/NavalFormation";
import {
  berthAt,
  firstWaterClearOf,
  GUNS_MARGIN,
  isNarrowWater,
  riverBeat,
  roadsteadOff,
  waterClearOf,
  steadiestCourse,
} from "./utils/Seamanship";
import {
  isInStormPath,
  stormsAtSea,
  stormStation,
  weighStorms,
} from "./utils/Storms";
import { hasWaterLineOfSight } from "./utils/WaterLineOfSight";
import {
  breakTheWay,
  cutOffByIce,
  freezesSoon,
  WARSHIP_ICE_TICKS,
  wayOutOfIce,
  winterStation,
} from "./utils/Winter";

export { CONVOY_ESCORT_RADIUS };

/**
 * SovNation warship tactics (all within a leash of WARSHIP_LEASH_MULT times
 * the patrol range around its patrol tile, so orders still hold):
 * - it closes in on an enemy warship, carrier or revealed submarine to
 *   ENGAGE_DIST, then manoeuvres around it instead of sailing off;
 * - several warships fire at the same target, the most damaged first;
 * - outnumbered by OUTNUMBERED_MARGIN or more, it falls back on the
 *   nearest friendly ships (or a port) while firing;
 * - when a target slips away, it searches where it was last seen;
 * - idle, it escorts one of its side's landing craft sailing nearby (an
 *   escorted transport can't be shot until its escort is sunk);
 * - badly hurt, it repairs at a port, or alongside one of its carriers if
 *   that is closer;
 * - patrol waypoints keep clear of its sister ships.
 */
export const ENGAGE_DIST = 60;
const WARSHIP_LEASH_MULT = 1.5;
const SKIRMISH_RADIUS = 12;
/** Skirmish manoeuvres keep this far from sister ships. */
const SKIRMISH_SPACING = 4;
const OUTNUMBERED_MARGIN = 2;
/** Friendly warships this close count as support. */
const SUPPORT_RANGE = 30;
/** Ships whose targets a warship joins (focus fire). */
const FOCUS_RANGE = 40;
const THINK_INTERVAL = 10;
/** How often a warship that hunts no merchant looks for one. */
const MERCHANT_LOOK_TICKS = 3;
const REGROUP_MAX_TICKS = 150;
const CONTACT_MAX_TICKS = 200;
const ESCORT_SEARCH = 50;
const ESCORT_KEEP_DIST = 4;
/** Within this, it holds alongside the carrier it repairs at. */
const CARRIER_BERTH = 6;
/** Patrol waypoints stay this far from a sister ship. */
const PATROL_SPACING = 8;
/** It sails to help a sister ship fighting this close. */
const HELP_RANGE = 60;
/** It fires across the bow of the merchant it runs down from this close. */
const WARNING_RANGE = 45;
/** It goes to meet the boats that land on its side's coast this close to its
 *  station... */
const INTERCEPT_RANGE = 200;
/** ...with no more sister ships than that... */
const INTERCEPTORS = 2;
/** ...and gives up after that long (ticks). */
const INTERCEPT_MAX_TICKS = 900;
/** An enemy fighter this close gives its carrier away. */
const AIR_ALERT_RANGE = 40;
/** Re-plans a chase toward a moving ship at most this often... */
const CHASE_REPLAN_TICKS = 10;
/** ...or this often once it is this close: a short, straight leg. */
const CLOSE_CHASE_REPLAN_TICKS = 3;
const CLOSE_CHASE_DIST = 30;
/** On a river, it lies still rather than go up and down its own length. */
const SHORTEST_BEAT = 14;
/** Alongside a merchant: its own hull is 14 tiles long. */
const BOARDING_DIST = 9;
/** How far off its port a ship driven back keeps watch. */
const ROADSTEAD_RADIUS = 9;
/**
 * On patrol in open water a ship goes round its station by legs that turn it
 * this much around it (70, 45 or 100 degrees), one way or the other...
 */
const CIRCUIT_TURNS = [
  { cos: 0.3420201433256688, sin: 0.9396926207859083 },
  { cos: 0.7071067811865476, sin: 0.7071067811865476 },
  { cos: -0.17364817766693033, sin: 0.984807753012208 },
] as const;
/** ...at this share of its patrol's reach from it, in percent. */
const CIRCUIT_MIN_REACH = 55;
/** Points drawn for each leg elsewhere: it takes the one that turns it the least. */
const PATROL_CHOICES = 8;
const PATROL_DRAWS = 24;
/**
 * On a river there is little water, all of it along the banks: more points
 * are drawn, or it would turn round and round in the only pool there is.
 */
const NARROW_PATROL_DRAWS = 400;
const NARROW_LEG = 20;
const SKIRMISH_CHOICES = 4;
/** Its course is read this many tiles back, or a little more. */
const COURSE_TILES = 6;
/**
 * A person's order holds: sent somewhere while hurt, a ship goes and stays,
 * and only turns back for repairs after losing this much more of its hull...
 */
const ORDER_HULL_MARGIN = 0.2;
/** ...or once below this. */
const ORDER_HULL_FLOOR = 0.3;
/**
 * Once arrived and left alone, it goes to mend below this, and comes back:
 * above it, it mends at sea.
 */
const QUIET_REPAIR_HULL = 0.5;
/** Nobody has shot at it for that long (ticks): it is left alone. */
const QUIET_TICKS = 100;
/** Away from its ports, left alone, it mends one point this often (ticks). */
const SEA_REPAIR_TICKS = 3;
/** It has reached the spot it was sent to within this distance. */
const ARRIVED_DIST = 10;
/** Ships take their berths this close to the port, clear of each other. */
const BERTHS_AROUND = 9;
/**
 * The guns of a coast are looked for this often along a leg of its patrol and
 * along the route it takes: closer than their strip is wide.
 */
const GUNS_STEP = 4;
/** A leg cut shorter than this is not worth sailing. */
const MIN_CUT_LEG = 12;
/** On a river, a ship takes at least this long from one leg to the next. */
const RIVER_WATCH = 60;
/** On a routine course it runs no guns that would leave it less than this. */
const PASSAGE_HULL_FLOOR = 0.3;
/** Ports it looks at, nearest first, for one it can reach past no guns... */
const PORTS_TRIED = 3;
/** ...and with none, it looks again this much later. */
const PORT_RETRY_TICKS = 50;
/** It is in a fight as long as somebody fired so recently (ticks). */
const FIGHT_TICKS = 50;
/**
 * Sent away in the middle of a fight, it leaves the enemy alone this long
 * (ticks), unless that one has less than half its hull...
 */
const BREAK_OFF_TICKS = 600;
/** ...and gets this far out of the reach of its guns. */
const CLEAR_OF_GUNS = 15;
/** Ways out it looks at, all around the enemy it leaves. */
const WAYS_OUT = 16;
/** With no open water in reach, it looks again this much later. */
const WAY_OUT_RETRY_TICKS = 300;

type Mode =
  | "patrol"
  | "regroup"
  | "contact"
  | "escort"
  | "carrierRepair"
  | "intercept";

export class WarshipExecution implements Execution {
  private random: PseudoRandom;
  private warship: Unit;
  private mg: Game;
  private pathfinder: WaterPathFinder;
  private lastShellAttack = 0;
  private alreadySentShell = new Set<Unit>();
  private lastManualMoveTickRetreatDisabled = 0;
  private lastObservedPatrolTile: TileRef | undefined;
  private activeHealingRemainder = 0;
  private lastEmittedCombat = false;
  private mode: Mode = "patrol";
  /** regroup: where it falls back to; contact: where the target was last seen. */
  private modeTile: TileRef | null = null;
  /** escort: the transport; carrierRepair: the carrier. */
  private modeUnit: Unit | null = null;
  private modeUntil = 0;
  private chaseDst: TileRef | null = null;
  private chaseAt = -CHASE_REPLAN_TICKS;
  /** It lies still until then: guns bar its way all around. */
  private lieUntil = 0;
  /** Its hull (0..1) when a person last gave it an order, until repaired. */
  private orderedHull: number | null = null;
  /** Its wake: where it was COURSE_TILES ago, and twice that. */
  private wake: [TileRef, TileRef] | null = null;
  /**
   * A person's order it has not carried out yet: it presses on, and leaves
   * its escort, its hunt or its fight for it, firing on its way.
   */
  private underWay = false;
  /** The last order it has taken note of (Unit.orderedAt). */
  private seenOrder = -Infinity;
  private cruise: Cruise;
  /**
   * A person sent it to its station: it lies there, its guns ready, rather
   * than sail round it. It leaves it to fight, and comes back.
   */
  private holds = false;
  /** The mission it was on at its last look (Unit.missionId). */
  private lastMission: number | null = null;
  /** Sent away in the middle of a fight, it starts none until then. */
  private breakOffUntil = 0;
  /** The building it shells, for want of a ship to fight. */
  private ashore: Unit | null = null;
  /** Id of the last merchant it fired a warning shot at. */
  private warned: number | null = null;
  /** Ports left out of this trip for repairs: guns bar the way there. */
  private guarded: TileRef[] = [];
  private noPortUntil = 0;
  /**
   * SovNation: it breaks the ice only on its way there: its station, sent
   * across the ice, or the open water it gets out to. Null at other times.
   */
  private iceGoal: TileRef | null = null;
  /** Where it last broke ice, and until when that holds it up. */
  private iceTile: TileRef | null = null;
  private iceUntil = 0;
  private wayOutAt = 0;

  constructor(
    private input: (UnitParams<UnitType.Warship> & OwnerComp) | Unit,
  ) {}

  init(mg: Game, ticks: number): void {
    this.mg = mg;
    this.pathfinder = new WaterPathFinder(mg);
    if (isUnit(this.input)) {
      this.warship = this.input;
    } else {
      const owner = this.input.owner;
      const spawn = owner.canBuild(UnitType.Warship, this.input.patrolTile);
      if (spawn === false) {
        console.warn(
          `Failed to spawn warship for ${owner.name()} at ${this.input.patrolTile}`,
        );
        this.random = new PseudoRandom(mg.ticks());
        return;
      }
      // Ships launched in the same tick leave from different water.
      const start = launchTile(
        mg,
        spawn,
        mg.getWaterComponent(this.input.patrolTile),
        new PseudoRandom(
          ticks * 7919 + owner.smallID() * 131 + owner.units().length,
        ),
      );
      this.warship = owner.buildUnit(UnitType.Warship, start, this.input);
      this.holds = owner.type() === PlayerType.Human;
    }
    // Its own random stream: ships built together never share waypoints.
    this.random = new PseudoRandom(shipSeed(mg.ticks(), this.warship.id()));
    this.lastObservedPatrolTile = this.warship.warshipState().patrolTile;
    this.seenOrder = this.warship.orderedAt();
    this.cruise = new Cruise(mg, this.warship);
    this.sailToStation();
  }

  tick(ticks: number): void {
    if (this.warship.health() <= 0) {
      this.warship.delete();
      return;
    }
    this.noteWake();
    const isInCombat = this.warship.warshipState().isInCombat ?? false;
    if (this.lastEmittedCombat && !isInCombat) {
      this.warship.touch();
    }
    this.lastEmittedCombat = isInCombat;
    const healthBeforeHealing = this.warship.health();

    this.healWarship();
    this.noteMission();
    this.handleManualPatrolOverride();
    if (this.underWay && this.hasArrived()) this.arrive();

    // A doomed side cannot repair its navy (see healWarship), so retreating to
    // a port only pulls a warship out of the fight to idle there forever. Undock
    // or abort any retreat and keep patrolling until the side recovers.
    // SovNation: under an embargo and without oil it goes to port and stays
    // there. Its station is kept: it sails back to it once it is over.
    const grounded = isGrounded(this.mg, this.warship.owner());
    if (
      !grounded &&
      this.warship.owner().inDoomsdayClock() &&
      this.warship.warshipState().state !== "patrolling"
    ) {
      this.cancelRepairRetreat();
    }
    if (grounded && this.warship.warshipState().state === "patrolling") {
      if (!this.sailToPort()) {
        this.lieIdle();
        return;
      }
    }

    if (this.warship.warshipState().state === "docked") {
      if (this.currentRetreatPort() === undefined) {
        this.cancelRepairRetreat();
      }
      if (this.isFullyHealed() && !grounded) {
        this.cancelRepairRetreat();
      }
      if (this.warship.warshipState().state === "docked") {
        if (ticks % THINK_INTERVAL !== 0 || !this.leaveShelledPort()) return;
      }
    }

    if (this.getOutOfTheIce()) return;

    if (this.handleRepairRetreat()) {
      return;
    }

    if (this.mode === "carrierRepair" && this.handleCarrierRepair()) {
      return;
    }

    // Priority 1: Check if need to heal before doing anything else
    if (this.shouldStartRepairRetreat(healthBeforeHealing)) {
      if (this.startCarrierRepair()) {
        if (this.handleCarrierRepair()) return;
      } else {
        this.startRepairRetreat();
        if (this.handleRepairRetreat()) {
          return;
        }
      }
    }

    this.warship.setTargetUnit(this.findTargetUnit(ticks));
    const target = this.warship.targetUnit();

    // Priority 1: Shoot transport ship if in range
    if (target?.type() === UnitType.TransportShip) {
      this.shootTarget();
      this.idleMove(ticks);
      return;
    }

    // Priority 2: Fight enemy warship (or carrier, or revealed submarine)
    if (
      target !== undefined &&
      (target.type() === UnitType.Warship ||
        target.type() === UnitType.AircraftCarrier ||
        target.type() === UnitType.Submarine)
    ) {
      this.shootTarget();
      this.fight(target, ticks);
      return;
    }

    // Priority 3: Hunt trade ship only if not healing and no enemy warship
    if (target?.type() === UnitType.TradeShip) {
      this.huntDownTradeShip();
      return;
    }

    this.shellTheLand(ticks);
    this.idleMove(ticks);
  }

  /** Off its mission, it guards the coast like any free ship. */
  private noteMission(): void {
    const id = this.warship.missionId();
    if (id === this.lastMission) return;
    this.lastMission = id;
    if (id !== null) return;
    this.holds = false;
    this.underWay = false;
  }

  /** An order that lasts, rather than a place to go to: it holds out longer. */
  private isOnDuty(): boolean {
    const mission = missionOf(this.warship);
    return mission !== null && mission.order !== "send";
  }

  /**
   * The water it looks after, and how far from its middle it runs after a
   * merchant and after a ship it fights. Null without a station.
   */
  private beat(): { center: TileRef; hunt: number; chase: number } | null {
    const mission = missionOf(this.warship);
    if (mission?.order === "hold") {
      const { place: center } = mission;
      return { center, hunt: PASSAGE_CHASE, chase: PASSAGE_CHASE };
    }
    if (mission?.order === "hunt") {
      const { place: center } = mission;
      return { center, hunt: HUNT_RANGE, chase: HUNT_CHASE };
    }
    const center = this.warship.warshipState().patrolTile;
    if (center === undefined || !this.mg.isValidRef(center)) return null;
    const hunt = this.mg.config().warshipPatrolRange();
    return { center, hunt, chase: Math.floor(hunt * WARSHIP_LEASH_MULT) };
  }

  /** With no ship to fight, it fires at the coast of a country at war. */
  private shellTheLand(ticks: number): void {
    const { mg, warship } = this;
    if (this.underWay || ticks < this.breakOffUntil) {
      this.ashore = null;
      return;
    }
    if ((ticks + warship.id()) % THINK_INTERVAL === 0) {
      this.ashore = shoreTarget(mg, warship, this.isOnDuty());
    }
    const building = this.ashore;
    if (building === null) return;
    if (ticks - this.lastShellAttack < mg.config().warshipShellAttackRate()) {
      return;
    }
    if (
      !building.isActive() ||
      !areFoesAtSea(mg, warship.owner(), building.owner())
    ) {
      this.ashore = null;
      return;
    }
    this.lastShellAttack = ticks;
    warship.updateWarshipState({ isInCombat: true });
    warship.noteFiredAshore();
    mg.addExecution(
      new ShellExecution(warship.tile(), warship.owner(), warship, building),
    );
  }

  /**
   * SovNation: caught in the ice, it grinds its way to the closest open water
   * or on to where it was sent, firing at what comes near. True while it does.
   */
  private getOutOfTheIce(): boolean {
    const mg = this.mg;
    if (!mg.config().seasons()) return false;
    const here = this.warship.tile();
    if (mg.isDryBed(here)) {
      // Aground: nothing to do but wait for the water.
      this.fightFromTheIce();
      return true;
    }
    const caught = mg.isIcebound(here);
    const sentThere =
      this.iceGoal !== null &&
      this.iceGoal === this.warship.warshipState().patrolTile;
    if (!caught) {
      // Sent across the ice, it does all the rest as usual on its way.
      if (this.iceGoal === null || sentThere) return false;
      const sea = mg.getWaterComponent(here);
      if (sea !== null && mg.hasWaterComponent(this.iceGoal, sea)) {
        this.iceGoal = null;
        return false;
      }
    }
    if (this.iceGoal === null || (!sentThere && mg.isSolidIce(this.iceGoal))) {
      this.iceGoal = null;
      if (mg.ticks() >= this.wayOutAt) {
        this.iceGoal = wayOutOfIce(mg, here);
        if (this.iceGoal === null) {
          this.wayOutAt = mg.ticks() + WAY_OUT_RETRY_TICKS;
        }
      }
    }
    this.fightFromTheIce();
    if (
      this.iceGoal !== null &&
      this.sailTo(this.iceGoal) === PathStatus.NOT_FOUND
    ) {
      this.iceGoal = null;
      this.wayOutAt = mg.ticks() + WAY_OUT_RETRY_TICKS;
    }
    return true;
  }

  private fightFromTheIce() {
    const target = this.findBestTarget([
      UnitType.TransportShip,
      UnitType.Warship,
      UnitType.AircraftCarrier,
      UnitType.Submarine,
    ]);
    this.warship.setTargetUnit(target);
    if (target !== undefined) this.shootTarget();
  }

  private noteWake() {
    const here = this.warship.tile();
    this.wake ??= [here, here];
    if (this.mg.manhattanDist(here, this.wake[0]) >= COURSE_TILES) {
      this.wake = [here, this.wake[0]];
    }
  }

  /** Where it came from, however often its route changed; null at first. */
  private astern(): TileRef | null {
    const behind = this.wake?.[1];
    return behind === undefined || behind === this.warship.tile()
      ? null
      : behind;
  }

  // ---- Tactics -------------------------------------------------------------

  /** Whether `tile` is within the leash around its patrol tile. */
  private onLeash(tile: TileRef): boolean {
    const beat = this.beat();
    return (
      beat !== null &&
      this.mg.euclideanDistSquared(beat.center, tile) <= beat.chase ** 2
    );
  }

  private setMode(mode: Mode, tile: TileRef | null = null, unit?: Unit) {
    if (mode !== this.mode) this.warship.setTargetTile(undefined);
    this.mode = mode;
    this.modeTile = tile;
    this.modeUnit = unit ?? null;
    this.chaseDst = null;
  }

  /**
   * An enemy warship, carrier or revealed submarine is in range: fall back
   * if outnumbered, else close in and manoeuvre around it.
   */
  private fight(target: Unit, ticks: number) {
    // Told to go, it goes.
    if (this.underWay) {
      this.patrol();
      return;
    }
    if (ticks < this.breakOffUntil && !this.isPrey(target)) {
      this.keepClearOf(target);
      return;
    }
    if (
      this.mode === "escort" ||
      this.mode === "contact" ||
      this.mode === "intercept"
    ) {
      this.setMode("patrol");
    }
    if (this.mode === "regroup") {
      if (
        ticks >= this.modeUntil ||
        (ticks % THINK_INTERVAL === 0 && !this.outnumbered())
      ) {
        this.setMode("patrol");
      }
    } else if (ticks % THINK_INTERVAL === 0 && this.outnumbered()) {
      const refuge = this.fallbackTile();
      if (refuge !== null) {
        this.setMode("regroup", refuge);
        this.modeUntil = ticks + REGROUP_MAX_TICKS;
      }
    }
    if (this.mode === "regroup" && this.modeTile !== null) {
      if (
        this.mg.euclideanDistSquared(this.warship.tile(), this.modeTile) <=
          SKIRMISH_RADIUS * SKIRMISH_RADIUS ||
        this.sailTo(this.modeTile) === PathStatus.NOT_FOUND
      ) {
        this.setMode("patrol");
      }
      return;
    }
    // Remember where it was, to search there if it slips away.
    this.modeTile = target.tile();
    this.modeUntil = ticks + CONTACT_MAX_TICKS;
    if (!this.onLeash(target.tile())) {
      this.patrol();
      return;
    }
    const d2 = this.mg.euclideanDistSquared(this.warship.tile(), target.tile());
    if (d2 > ENGAGE_DIST * ENGAGE_DIST) {
      this.chase(target.tile(), ticks);
    } else {
      this.skirmish();
    }
  }

  /** So badly hurt that it is worth a fight even when told to leave. */
  private isPrey(enemy: Unit): boolean {
    return enemy.health() * 2 <= this.warship.health() && !this.outnumbered();
  }

  /**
   * Told to break off, it gets out of the reach of that ship and stays there,
   * firing back meanwhile.
   */
  private keepClearOf(enemy: Unit) {
    if (this.mode !== "regroup" || this.modeTile === null) {
      const clear = this.waterClearOf(enemy);
      if (clear === null) {
        this.patrol();
        return;
      }
      this.setMode("regroup", clear);
      this.modeUntil = this.breakOffUntil;
    }
    if (!this.sailClear()) this.setMode("patrol");
  }

  /** On its way out of a fight. False once it is there. */
  private sailClear(): boolean {
    const to = this.modeTile;
    if (to === null || to === this.pilot()) return false;
    const result = this.nextStep(to, this.tollAvoider());
    if (result.status !== PathStatus.NEXT) return false;
    this.moveTo(this.sailOn(result.node, to, this.tollAvoider()));
    return true;
  }

  /** The nearest water out of the reach of the guns of `enemy`. */
  private waterClearOf(enemy: Unit): TileRef | null {
    const mg = this.mg;
    const here = this.warship.tile();
    const sea = mg.getWaterComponent(here);
    const r = mg.config().warshipTargettingRange() + CLEAR_OF_GUNS;
    let best: TileRef | null = null;
    let bestD = Infinity;
    for (let i = 0; i < WAYS_OUT; i++) {
      const x = mg.x(enemy.tile()) + r * cosTurn(i / WAYS_OUT);
      const y = mg.y(enemy.tile()) + r * cosTurn(i / WAYS_OUT - 0.25);
      if (!mg.isValidCoord(Math.round(x), Math.round(y))) continue;
      const tile = nearestWater(mg, x, y, sea, PATROL_SPACING);
      if (tile === null || !this.isSailable(tile)) continue;
      const d = mg.euclideanDistSquared(here, tile);
      if (d >= bestD || this.crossesGuns(tile)) continue;
      if (this.crowded(tile) || !hasWaterLineOfSight(mg, here, tile)) continue;
      best = tile;
      bestD = d;
    }
    return best;
  }

  /** Whether a ship it was told to leave could fire at it on its station. */
  private isStationWatched(station: TileRef): boolean {
    const owner = this.warship.owner();
    return this.mg.anyUnitNearby(
      station,
      this.mg.config().warshipTargettingRange(),
      [UnitType.Warship],
      (w) =>
        w.isActive() &&
        w.warshipState().state !== "docked" &&
        engages(this.mg, owner, w) &&
        !this.isPrey(w),
    );
  }

  /** The warships that fight it against its side's, all those in gun range. */
  private outnumbered(): boolean {
    const owner = this.warship.owner();
    let hostile = 0;
    let friends = 0;
    for (const { unit } of this.mg.nearbyUnits(
      this.warship.tile(),
      this.mg.config().warshipTargettingRange(),
      [UnitType.Warship, UnitType.AircraftCarrier],
    )) {
      if (!unit.isActive() || unit.warshipState().state === "docked") continue;
      if (sameSide(unit.owner(), owner)) friends++;
      else if (
        unit.type() === UnitType.Warship &&
        engages(this.mg, owner, unit)
      ) {
        hostile++;
      }
    }
    return (
      hostile > OUTNUMBERED_MARGIN && hostile >= friends + OUTNUMBERED_MARGIN
    );
  }

  /**
   * Where to fall back: the nearest friendly warship or carrier beyond the
   * fight (but within twice the gun range), else the nearest own port on
   * the same sea.
   */
  private fallbackTile(): TileRef | null {
    const owner = this.warship.owner();
    const here = this.warship.tile();
    const component = this.mg.getWaterComponent(here);
    const range = this.mg.config().warshipTargettingRange() * 2;
    let best: TileRef | null = null;
    let bestD = Infinity;
    for (const { unit, distSquared } of this.mg.nearbyUnits(here, range, [
      UnitType.Warship,
      UnitType.AircraftCarrier,
    ])) {
      if (unit === this.warship || !unit.isActive()) continue;
      if (!sameSide(unit.owner(), owner)) continue;
      if (distSquared <= SUPPORT_RANGE * SUPPORT_RANGE) continue;
      if (
        component !== null &&
        !this.mg.hasWaterComponent(unit.tile(), component)
      ) {
        continue;
      }
      if (distSquared < bestD) {
        best = unit.tile();
        bestD = distSquared;
      }
    }
    return best ?? this.findNearestPort() ?? null;
  }

  /** No target: search the last contact, escort a landing, or patrol. */
  private idleMove(ticks: number) {
    if (this.mode === "regroup") {
      if (ticks < this.breakOffUntil && this.sailClear()) return;
      this.setMode("patrol");
    }
    if (this.underWay || ticks < this.breakOffUntil) {
      this.patrol();
      return;
    }
    if (
      this.mode === "patrol" &&
      this.modeTile !== null &&
      ticks < this.modeUntil &&
      this.onLeash(this.modeTile)
    ) {
      this.mode = "contact";
      this.warship.setTargetTile(undefined);
    }
    if (this.mode === "contact") {
      const tile = this.modeTile;
      if (
        tile === null ||
        ticks >= this.modeUntil ||
        this.mg.euclideanDistSquared(this.warship.tile(), tile) <= 25 ||
        this.sailTo(tile) === PathStatus.NOT_FOUND
      ) {
        this.setMode("patrol");
      } else {
        return;
      }
    }
    if (this.mode === "intercept" && this.goesToMeet(ticks)) return;
    if (this.mode === "patrol") this.modeTile = null;

    if (this.mode === "escort") {
      const transport = this.modeUnit;
      if (
        transport === null ||
        !transport.isActive() ||
        transport.owner() !== this.warship.owner() ||
        !this.onLeash(transport.tile())
      ) {
        this.setMode("patrol");
      } else {
        const d2 = this.mg.euclideanDistSquared(
          this.warship.tile(),
          transport.tile(),
        );
        if (d2 > ESCORT_KEEP_DIST * ESCORT_KEEP_DIST) {
          this.chase(transport.tile(), ticks);
        }
        return;
      }
    }
    if (ticks % THINK_INTERVAL === 0) {
      // Bombed from beyond its guns: go after the carrier the planes came from.
      const enemy = this.carrierOverhead() ?? this.sisterInFight();
      if (enemy !== null) {
        this.setMode("contact", enemy.tile());
        this.modeUntil = ticks + CONTACT_MAX_TICKS;
        this.sailTo(enemy.tile());
        return;
      }
      const boat = this.findBoatToStop();
      if (boat !== null) {
        this.setMode("intercept", this.whereToStop(boat), boat);
        this.modeUntil = ticks + INTERCEPT_MAX_TICKS;
        if (this.goesToMeet(ticks)) return;
      }
      const transport = this.findTransportToEscort();
      if (transport !== null) {
        this.setMode("escort", null, transport);
        this.chase(transport.tile(), ticks);
        return;
      }
    }
    this.patrol();
  }

  /**
   * The boat full of soldiers to go and meet: the closest of those bound for
   * its side's coast, or of a country at war with it, unless enough of its
   * sister ships are nearer.
   */
  private findBoatToStop(): Unit | null {
    const { mg } = this;
    const station = this.warship.warshipState().patrolTile;
    if (station === undefined || !mg.isValidRef(station)) return null;
    const here = this.warship.tile();
    let best: Unit | null = null;
    let bestD = Infinity;
    for (const { unit } of mg.nearbyUnits(
      station,
      INTERCEPT_RANGE,
      UnitType.TransportShip,
    )) {
      if (!this.isBoatToStop(unit)) continue;
      const at = this.whereToStop(unit);
      if (at === null) continue;
      const d = mg.euclideanDistSquared(here, at);
      if (
        d > bestD ||
        (d === bestD && best !== null && unit.id() > best.id()) ||
        this.isLeftToSisters(at, d)
      ) {
        continue;
      }
      best = unit;
      bestD = d;
    }
    return best;
  }

  private isBoatToStop(boat: Unit): boolean {
    const { mg } = this;
    const owner = this.warship.owner();
    if (!boat.isActive() || !firesAt(mg, owner, boat)) return false;
    return !boat.transportShipState().isRetreating;
  }

  /**
   * Where it stops that boat: off the beach it makes for when it can be there
   * first, else at the boat itself. Null out of its reach.
   */
  private whereToStop(boat: Unit): TileRef | null {
    const { mg } = this;
    const here = this.warship.tile();
    const sea = mg.getWaterComponent(here);
    const station = this.warship.warshipState().patrolTile;
    if (sea === null || station === undefined) return null;
    const beach = boat.targetTile();
    const off =
      beach === undefined
        ? null
        : nearestWater(mg, mg.x(beach), mg.y(beach), sea, 4);
    const isGood = (at: TileRef) =>
      mg.hasWaterComponent(at, sea) &&
      mg.euclideanDistSquared(station, at) <= INTERCEPT_RANGE ** 2 &&
      !underCoastalGuns(mg, this.warship.owner(), at);
    if (
      off !== null &&
      mg.manhattanDist(here, off) <= 2 * mg.manhattanDist(boat.tile(), off) &&
      isGood(off)
    ) {
      return off;
    }
    return isGood(boat.tile()) ? boat.tile() : null;
  }

  /** Whether enough of its owner's ships on patrol are closer to `at`. */
  private isLeftToSisters(at: TileRef, d: number): boolean {
    let closer = 0;
    for (const ship of this.warship.owner().units(UnitType.Warship)) {
      if (ship === this.warship || !ship.isActive()) continue;
      if (ship.warshipState().state !== "patrolling") continue;
      const theirs = this.mg.euclideanDistSquared(ship.tile(), at);
      if (theirs < d || (theirs === d && ship.id() < this.warship.id())) {
        if (++closer >= INTERCEPTORS) return true;
      }
    }
    return false;
  }

  /** On its way to that boat, or waiting for it off the beach. */
  private goesToMeet(ticks: number): boolean {
    const boat = this.modeUnit;
    if (boat === null || ticks >= this.modeUntil || !this.isBoatToStop(boat)) {
      this.setMode("patrol");
      return false;
    }
    if (ticks % THINK_INTERVAL === 0) this.modeTile = this.whereToStop(boat);
    const at = this.modeTile;
    if (at === null) {
      this.setMode("patrol");
      return false;
    }
    if (
      this.mg.euclideanDistSquared(this.warship.tile(), at) <=
      ARRIVED_DIST * ARRIVED_DIST
    ) {
      return true;
    }
    const result = this.nextStep(at, this.tollAvoider());
    if (result.status !== PathStatus.NEXT || this.entersGuns(result.node)) {
      this.setMode("patrol");
      return false;
    }
    this.moveTo(this.sailOn(result.node, at, this.tollAvoider()));
    return true;
  }

  /**
   * The hostile carrier whose fighters dive on it (an enemy fighter within
   * AIR_ALERT_RANGE targeting nothing but ships), if within its leash.
   */
  private carrierOverhead(): Unit | null {
    const owner = this.warship.owner();
    for (const { unit } of this.mg.nearbyUnits(
      this.warship.tile(),
      AIR_ALERT_RANGE,
      UnitType.FighterJet,
    )) {
      if (!unit.isActive() || sameSide(unit.owner(), owner)) continue;
      const base = unit.targetUnit();
      if (
        base === undefined ||
        !base.isActive() ||
        base.type() !== UnitType.AircraftCarrier ||
        !engages(this.mg, owner, base) ||
        !this.onLeash(base.tile())
      ) {
        continue;
      }
      return base;
    }
    return null;
  }

  /**
   * A sister ship close by is fighting a warship, carrier or submarine:
   * the enemy it fights, so the squadron joins in.
   */
  private sisterInFight(): Unit | null {
    const owner = this.warship.owner();
    for (const { unit } of this.mg.nearbyUnits(
      this.warship.tile(),
      HELP_RANGE,
      UnitType.Warship,
    )) {
      if (unit === this.warship || unit.owner() !== owner) continue;
      const enemy = unit.targetUnit();
      if (
        enemy === undefined ||
        !enemy.isActive() ||
        (enemy.type() !== UnitType.Warship &&
          enemy.type() !== UnitType.AircraftCarrier &&
          enemy.type() !== UnitType.Submarine) ||
        !this.onLeash(enemy.tile())
      ) {
        continue;
      }
      return enemy;
    }
    return null;
  }

  /** One of its side's landing craft nearby that nobody escorts yet. */
  private findTransportToEscort(): Unit | null {
    const owner = this.warship.owner();
    let best: Unit | null = null;
    let bestD = Infinity;
    for (const { unit, distSquared } of this.mg.nearbyUnits(
      this.warship.tile(),
      ESCORT_SEARCH,
      UnitType.TransportShip,
    )) {
      if (!unit.isActive() || unit.owner() !== owner) continue;
      if (unit.transportShipState().isRetreating) continue;
      if (!this.onLeash(unit.tile())) continue;
      const escorted = this.mg.anyUnitNearby(
        unit.tile(),
        CONVOY_ESCORT_RADIUS + 4,
        [UnitType.Warship],
        (w) => w !== this.warship && w.isActive() && w.owner() === owner,
      );
      if (escorted) continue;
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

  /** Short manoeuvres around where it stands, keeping the target in range. */
  private skirmish() {
    const current = this.warship.targetTile();
    if (
      current === undefined ||
      this.mg.euclideanDistSquared(this.warship.tile(), current) >
        (SKIRMISH_RADIUS * 2) ** 2
    ) {
      this.warship.setTargetTile(this.randomTileAround(this.warship.tile()));
    }
    const dst = this.warship.targetTile();
    if (dst === undefined) return;
    if (this.sailTo(dst) !== PathStatus.NEXT) {
      this.warship.setTargetTile(undefined);
    }
  }

  /** Water close to `center`, ahead of the ship rather than behind. */
  private randomTileAround(center: TileRef): TileRef | undefined {
    const component = this.mg.getWaterComponent(center);
    const behind = this.astern();
    const wanted = behind === null ? 1 : SKIRMISH_CHOICES;
    const choices: TileRef[] = [];
    for (let i = 0; i < 20; i++) {
      const x =
        this.mg.x(center) +
        this.random.nextInt(-SKIRMISH_RADIUS, SKIRMISH_RADIUS + 1);
      const y =
        this.mg.y(center) +
        this.random.nextInt(-SKIRMISH_RADIUS, SKIRMISH_RADIUS + 1);
      if (!this.mg.isValidCoord(x, y)) continue;
      const tile = this.mg.ref(x, y);
      if (!this.isSailable(tile)) continue;
      if (component !== null && !this.mg.hasWaterComponent(tile, component)) {
        continue;
      }
      // Manoeuvre clear of sister ships rather than onto them.
      if (i < 15 && this.crowded(tile, SKIRMISH_SPACING)) continue;
      choices.push(tile);
      if (choices.length === wanted) break;
    }
    if (behind === null || choices.length < 2) return choices[0];
    return steadiestCourse(
      this.mg,
      this.warship.tile(),
      behind,
      choices,
      SKIRMISH_RADIUS,
    );
  }

  /**
   * Sails toward a moving ship, along a route re-planned now and then. Never
   * straight at it whatever is in between: behind a cape, that had ships
   * going back and forth on the spot for minutes.
   */
  private chase(tile: TileRef, ticks: number) {
    const close =
      this.mg.manhattanDist(this.warship.tile(), tile) <= CLOSE_CHASE_DIST;
    if (
      this.chaseDst === null ||
      ticks - this.chaseAt >=
        (close ? CLOSE_CHASE_REPLAN_TICKS : CHASE_REPLAN_TICKS)
    ) {
      this.chaseDst = tile;
      this.chaseAt = ticks;
    }
    if (this.sailTo(this.chaseDst) !== PathStatus.NEXT) this.chaseDst = null;
  }

  /**
   * On a routine course (an order, a patrol, back to port) a warship keeps
   * clear of foreign coastal batteries when the detour is short. A chase goes
   * straight.
   */
  private tollAvoider(): Player | null {
    return this.warship.owner();
  }

  /**
   * The next step of its pilot along the water path to `dst`: none while it
   * breaks the ice under it, or while the hull is still far behind.
   */
  private nextStep(
    dst: TileRef,
    avoidTollsOf: Player | null = null,
  ): PathResult<TileRef> {
    const mg = this.mg;
    const here = this.pilot();
    if (mg.ticks() < this.iceUntil || !mg.sea().isClose(this.warship)) {
      return { status: PathStatus.NEXT, node: here };
    }
    if (avoidTollsOf !== null) this.weighStorms(here, dst);
    const result = this.pathfinder.next(
      here,
      dst,
      undefined,
      avoidTollsOf,
      dst === this.iceGoal ? WARSHIP_ICE_TICKS : null,
    );
    if (result.status !== PathStatus.NEXT) return result;
    const to = result.node;
    // Not on its way across, it only leaves the edge of the ice.
    if (this.iceGoal !== null && mg.isSolidIce(to)) {
      breakTheWay(mg, here, to, 0, UnitType.Warship);
      this.iceTile = to;
    }
    if (
      this.iceTile !== null &&
      mg.x(this.iceTile) >> 1 === mg.x(to) >> 1 &&
      mg.y(this.iceTile) >> 1 === mg.y(to) >> 1
    ) {
      this.iceUntil = mg.ticks() + WARSHIP_ICE_TICKS;
    } else {
      this.iceTile = null;
    }
    return result;
  }

  /** Round a storm, or no further until it has passed. */
  private weighStorms(here: TileRef, dst: TileRef): void {
    if (stormsAtSea(this.mg).length === 0) return;
    const isHome = this.warship.warshipState().state !== "patrolling";
    weighStorms(this.mg, this.warship, this.pathfinder, here, dst, {
      pace: isHome || this.onPassage() ? this.cruise.speed() : 1,
      ordered:
        !isHome &&
        this.underWay &&
        this.warship.owner().type() === PlayerType.Human,
    });
  }

  private moveTo(tile: TileRef, passage = false) {
    this.mg.sea().sail(this.warship, tile, { passage });
  }

  /** Where its way goes on from (game/SeaTraffic.ts). */
  private pilot(): TileRef {
    return this.mg.sea().pilotOf(this.warship);
  }

  /**
   * Under way to `dst` and one step on its way, at `from`: how far it gets in
   * this tick. It stops short of the ice, and of the guns of a coast.
   */
  private sailOn(
    from: TileRef,
    dst: TileRef,
    avoidTollsOf: Player | null,
  ): TileRef {
    const mg = this.mg;
    if (mg.ticks() < this.iceUntil || this.iceTile !== null) {
      this.cruise.slow();
      return from;
    }
    // It waits for the hull.
    if (from === this.pilot()) return from;
    let at = from;
    for (let i = this.cruise.tiles(mg.manhattanDist(from, dst)); i > 1; i--) {
      const result = this.pathfinder.next(
        at,
        dst,
        undefined,
        avoidTollsOf,
        dst === this.iceGoal ? WARSHIP_ICE_TICKS : null,
      );
      if (
        result.status !== PathStatus.NEXT ||
        mg.isSolidIce(result.node) ||
        this.entersGuns(result.node)
      ) {
        break;
      }
      at = result.node;
    }
    return at;
  }

  /** On its way with others, it keeps its place among them. */
  private sailsInCompany(): boolean {
    if (this.mg.ticks() < this.iceUntil || !this.onPassage()) return false;
    const company = this.cruise.inCompany();
    if (company === null) return false;
    const { tile, guide } = company;
    this.mg.sea().sail(this.warship, tile, { passage: true, guide });
    return true;
  }

  /** On its way to its station, rather than on patrol around it. */
  private onPassage(): boolean {
    if (this.underWay) return true;
    // Out of the path of a storm as fast as it can.
    let station = this.warship.warshipState().patrolTile;
    if (station !== undefined && isInStormPath(this.mg, station)) {
      station = this.station();
    }
    return (
      station !== undefined &&
      this.isBoundFor(station) &&
      (this.holds || this.cruise.hasWay() || this.isFarFrom(station))
    );
  }

  /** One step along the water path to `dst`. */
  private sailTo(dst: TileRef): PathStatus {
    const result = this.nextStep(dst);
    if (
      result.status === PathStatus.NEXT ||
      result.status === PathStatus.COMPLETE
    ) {
      this.moveTo(result.node);
    }
    return result.status;
  }

  // ---- Repair alongside a carrier ----------------------------------------

  /**
   * Badly hurt and one of its carriers is closer than any free port (or
   * there is no port): repair alongside it. False when no carrier fits.
   */
  private startCarrierRepair(): boolean {
    const owner = this.warship.owner();
    const here = this.warship.tile();
    const component = this.mg.getWaterComponent(here);
    const carrier = findMinimumBy(
      owner.units(UnitType.AircraftCarrier),
      (c) => this.mg.euclideanDistSquared(c.tile(), here),
      (c) =>
        c.isActive() &&
        // Out of service itself, it mends nobody.
        isCarrierInService(c) &&
        component !== null &&
        this.mg.hasWaterComponent(c.tile(), component),
    );
    if (carrier === null || this.gunsOnTheWay(carrier.tile(), null)) {
      return false;
    }
    const port = this.nearestAvailablePortTile(this.warship);
    if (
      port !== undefined &&
      port.distSquared <= this.mg.euclideanDistSquared(carrier.tile(), here)
    ) {
      return false;
    }
    this.setMode("carrierRepair", null, carrier);
    this.warship.setTargetUnit(undefined);
    return true;
  }

  /** True while it is busy repairing at its carrier. */
  private handleCarrierRepair(): boolean {
    const carrier = this.modeUnit;
    if (
      carrier === null ||
      !carrier.isActive() ||
      carrier.owner() !== this.warship.owner() ||
      !isCarrierInService(carrier) ||
      this.isFullyHealed()
    ) {
      this.setMode("patrol");
      return false;
    }
    const aggro = this.findRetreatAggroTarget();
    this.warship.setTargetUnit(aggro);
    if (aggro !== undefined) this.shootTarget();
    const d2 = this.mg.euclideanDistSquared(
      this.warship.tile(),
      carrier.tile(),
    );
    if (d2 > CARRIER_BERTH * CARRIER_BERTH) {
      this.chase(carrier.tile(), this.mg.ticks());
    }
    return true;
  }

  private healWarship(): void {
    const owner = this.warship.owner();
    // A doomed side (below the Doomsday Clock bar) cannot repair its navy, so the
    // decay in DoomsdayClockExecution actually sinks warships instead of being
    // out-healed at a port. Inert when the mode is off: the mark is never set.
    if (owner.inDoomsdayClock()) return;
    const passiveHealing = this.mg.config().warshipPassiveHealing();
    const passiveHealingRange = this.mg.config().warshipPassiveHealingRange();
    const passiveHealingRangeSquared =
      passiveHealingRange * passiveHealingRange;
    const warshipTile = this.warship.tile();

    // A sound ship has nothing to look for: most of them, on every tick.
    let isNearPort = false;
    if (!this.isFullyHealed()) {
      for (const port of owner.units(UnitType.Port)) {
        if (port.isUnderConstruction()) continue;
        const distSquared = this.mg.euclideanDistSquared(
          warshipTile,
          port.tile(),
        );
        if (distSquared <= passiveHealingRangeSquared) {
          isNearPort = true;
          break;
        }
      }
    }

    if (isNearPort) {
      this.warship.modifyHealth(passiveHealing);
    } else if (
      !this.isFullyHealed() &&
      this.mg.ticks() % SEA_REPAIR_TICKS === 0 &&
      this.isLeftAlone()
    ) {
      this.warship.modifyHealth(1);
    }

    if (this.warship.warshipState().state === "docked") {
      this.applyActiveDockedHealing();
    }
  }

  /** Nobody has shot at it, nor has it at anybody, for a while. */
  private isLeftAlone(): boolean {
    const { lastCombatTick } = this.warship.warshipState();
    return this.mg.ticks() - lastCombatTick > QUIET_TICKS;
  }

  /** Where it was sent, or as near as it can get: its order is done. */
  private arrive(): void {
    if (!this.underWay) return;
    this.underWay = false;
    this.orderedHull = this.hull();
  }

  private hasArrived(): boolean {
    const station = this.warship.warshipState().patrolTile;
    return (
      station === undefined ||
      this.mg.sea().hasCome(this.warship, station, ARRIVED_DIST)
    );
  }

  private hull(): number {
    return this.warship.hasHealth()
      ? this.warship.health() / this.warship.maxHealth()
      : 1;
  }

  private isFullyHealed(): boolean {
    if (!this.warship.hasHealth()) {
      return true;
    }
    return this.warship.health() >= this.warship.maxHealth();
  }

  private shouldStartRepairRetreat(
    healthBeforeHealing = this.warship.health(),
  ): boolean {
    if (this.warship.warshipState().state !== "patrolling") {
      return false;
    }
    // A doomed side cannot repair (see healWarship), so there is nothing to
    // retreat for; stay on patrol instead of idling at a port.
    if (this.warship.owner().inDoomsdayClock()) {
      return false;
    }
    const manualMoveRetreatDisabledDuration = 50;
    if (
      this.mg.ticks() - this.lastManualMoveTickRetreatDisabled <
      manualMoveRetreatDisabledDuration
    ) {
      return false;
    }
    // Percentage of (veterancy-adjusted) max health, so a tougher veteran ship
    // retreats at the same relative health as a fresh one. Integer math.
    const retreatThreshold = Math.floor(
      (this.warship.maxHealth() *
        this.mg.config().warshipRetreatHealthPercent()) /
        100,
    );
    if (healthBeforeHealing >= retreatThreshold) {
      if (!this.underWay) this.orderedHull = null;
      return false;
    }
    // SovNation: on a mission that lasts, it holds out under fire; left alone
    // it goes to mend as soon as it needs it, and comes back.
    if (
      this.isOnDuty() &&
      !this.isLeftAlone() &&
      healthBeforeHealing >= this.warship.maxHealth() * ORDER_HULL_FLOOR
    ) {
      return false;
    }
    // On its way where a person sent it, and nobody shoots at it: it goes on.
    if (this.underWay && this.isLeftAlone()) return false;
    if (this.orderedHull !== null && !this.underWay && this.isLeftAlone()) {
      // Nothing keeps it there for now: it goes to mend, and comes back.
      if (healthBeforeHealing >= this.warship.maxHealth() * QUIET_REPAIR_HULL) {
        return false;
      }
    } else if (this.orderedHull !== null) {
      const lost = this.orderedHull - ORDER_HULL_MARGIN;
      const floor = this.underWay
        ? Math.min(ORDER_HULL_FLOOR, lost)
        : Math.max(ORDER_HULL_FLOOR, lost);
      if (healthBeforeHealing >= this.warship.maxHealth() * floor) return false;
    }
    if (this.mg.ticks() < this.noPortUntil || this.runsTheGuns()) return false;
    // Somewhere to repair: a port, or one of its carriers.
    return (
      this.warship.owner().units(UnitType.Port).length > 0 ||
      this.warship.owner().units(UnitType.AircraftCarrier).length > 0
    );
  }

  private findNearestPort(): TileRef | undefined {
    const ports = this.warship.owner().units(UnitType.Port);
    if (ports.length === 0) {
      return undefined;
    }

    const warshipTile = this.warship.tile();
    const warshipComponent = this.mg.getWaterComponent(warshipTile);
    if (warshipComponent === null) {
      return undefined;
    }

    const reachable = ports.filter((port) => {
      const portComponent = this.mg.getWaterComponent(port.tile());
      return (
        portComponent !== null &&
        portComponent === warshipComponent &&
        !this.guarded.includes(port.tile())
      );
    });
    // Not one that is closed, nor under an enemy battery's guns.
    const nearest = findMinimumBy(
      reachable,
      (port) => this.mg.euclideanDistSquared(warshipTile, port.tile()),
      (port) => !this.isClosed(port),
    );

    return nearest?.tile();
  }

  /**
   * On its way to its station through a strait lined with guns, it goes out
   * the other side: turning back under the same guns would cost it as much,
   * and it would come back for more.
   */
  private runsTheGuns(): boolean {
    const mg = this.mg;
    const owner = this.warship.owner();
    const station = this.station();
    return (
      station !== undefined &&
      this.isBoundFor(station) &&
      underCoastalGuns(mg, owner, this.warship.tile()) &&
      !underCoastalGuns(mg, owner, station, GUNS_MARGIN)
    );
  }

  /** Whether it is sailing to its station, or to a berth beside it. */
  private isBoundFor(station: TileRef): boolean {
    const to = this.warship.targetTile();
    const beside = 2 * PATROL_SPACING;
    return (
      to !== undefined &&
      this.mg.euclideanDistSquared(to, station) <= beside * beside
    );
  }

  /**
   * How many shells the guns of the coasts on its way to `to` put into it;
   * Infinity when there is no way. Under them now, it has to get out of there
   * anyway: as many tiles as its closest way out takes don't count.
   */
  private shellsOnTheWay(to: TileRef, skirting: Player | null): number {
    const mg = this.mg;
    const owner = this.warship.owner();
    const here = this.pilot();
    const icePace = to === this.iceGoal ? WARSHIP_ICE_TICKS : null;
    const route = this.pathfinder.findPath(here, to, skirting, icePace);
    if (route === null) return Infinity;
    let wayOut = 0;
    if (underCoastalGuns(mg, owner, here)) {
      const out = this.waterOffTheGuns();
      wayOut = out === null ? Infinity : mg.manhattanDist(here, out);
    }
    let shells = 0;
    let now = 0;
    let reloaded = 0;
    for (let i = 0; i < route.length; i++) {
      const tile = route[i];
      now += icePace !== null && mg.isSolidIce(tile) ? icePace : 1;
      if (!underCoastalGuns(mg, owner, tile)) wayOut = 0;
      // In the ice it is under them for more than one.
      else if (i >= wayOut && now >= reloaded) {
        shells++;
        reloaded = Math.max(reloaded, now - 1) + COASTAL_BATTERY_RELOAD_TICKS;
      }
    }
    return shells;
  }

  /**
   * Whether they would hurt it on its way: a shell is nothing to a ship in
   * fair shape.
   */
  private gunsOnTheWay(to: TileRef, skirting: Player | null): boolean {
    const shells = this.shellsOnTheWay(to, skirting);
    return (
      shells > 1 ||
      (shells > 0 && this.warship.health() <= 2 * COASTAL_BATTERY_DAMAGE)
    );
  }

  /**
   * Whether guns that would leave it less than `floor` of its hull part it
   * from its station. A person's order is carried out all the same, and a
   * station it has no way to is another matter: ice, not guns.
   */
  private isBarredFrom(station: TileRef, floor = PASSAGE_HULL_FLOOR): boolean {
    if (this.underWay || this.hasArrived()) return false;
    const shells = this.shellsOnTheWay(station, this.tollAvoider());
    return (
      shells > 0 &&
      Number.isFinite(shells) &&
      this.warship.health() - shells * COASTAL_BATTERY_DAMAGE <=
        this.warship.maxHealth() * floor
    );
  }

  /** Whether its next step brings it under the guns of a coast. */
  private entersGuns(next: TileRef): boolean {
    const mg = this.mg;
    const owner = this.warship.owner();
    return (
      underCoastalGuns(mg, owner, next) &&
      !underCoastalGuns(mg, owner, this.pilot())
    );
  }

  /** It keeps to its side of the guns, and guards the waters it is in. */
  private stayOnThisSide(): void {
    const here = this.warship.tile();
    this.iceGoal = null;
    const station = this.waterOffTheGuns() ?? here;
    this.moveStation(station, "events_display.warship_kept_back");
    this.warship.setTargetTile(station === here ? undefined : station);
  }

  /**
   * The closest water well clear of the guns of the coasts, and not across
   * the waters they cover; else the closest they don't reach.
   */
  private waterOffTheGuns(): TileRef | null {
    const mg = this.mg;
    const owner = this.warship.owner();
    return firstWaterClearOf(
      mg,
      this.warship.tile(),
      (tile) => underCoastalGuns(mg, owner, tile, GUNS_MARGIN),
      (tile) => underCoastalGuns(mg, owner, tile),
    );
  }

  /** The first port `find` names that it can reach past no guns. */
  private portPastNoGuns(find: () => TileRef | undefined): TileRef | undefined {
    for (let i = 0; i < PORTS_TRIED; i++) {
      const port = find();
      if (port === undefined || !this.gunsOnTheWay(port, this.tollAvoider())) {
        return port;
      }
      this.guarded.push(port);
    }
    return undefined;
  }

  private findRetreatAggroTarget(): Unit | undefined {
    return this.findBestTarget([
      UnitType.TransportShip,
      UnitType.Warship,
      UnitType.AircraftCarrier,
      UnitType.Submarine,
    ]);
  }

  /**
   * Boats and fighting ships at every tick. Merchants are what fills the seas
   * and come last of all: a warship that hunts none only looks for one now and
   * then, a whole fleet at once so that it shares them out.
   */
  private findTargetUnit(ticks: number): Unit | undefined {
    const foe = this.findBestTarget([
      UnitType.TransportShip,
      UnitType.Warship,
      UnitType.AircraftCarrier,
      UnitType.Submarine,
    ]);
    if (foe !== undefined) return foe;
    // Told to go somewhere, it chases no merchant on its way.
    if (this.underWay) return undefined;
    if (
      this.warship.targetUnit()?.type() !== UnitType.TradeShip &&
      (ticks + this.warship.owner().smallID()) % MERCHANT_LOOK_TICKS !== 0
    ) {
      return undefined;
    }
    return this.findBestTarget([UnitType.TradeShip], true);
  }

  /**
   * Shared target selection: searches nearby units of given types,
   * filters common exclusions (self, friendly, docked, already-shelled),
   * picks best by type priority (lower index = higher priority) then distance.
   *
   * When `includeTradeShips` is true, applies trade-ship-specific filters
   * (safe from pirates, patrol range, water component, allied destination).
   */
  private findBestTarget(
    types: UnitType[],
    includeTradeShips = false,
  ): Unit | undefined {
    const mg = this.mg;
    const config = mg.config();
    const owner = this.warship.owner();

    const ships = mg.nearbyUnits(
      this.warship.tile(),
      config.warshipTargettingRange(),
      types,
    );

    // Trade-ship-specific state, lazily computed.
    let hasReachablePort: boolean | undefined;
    let beat: ReturnType<WarshipExecution["beat"]> = null;
    let warshipComponent: number | null | undefined = undefined;

    let bestUnit: Unit | undefined = undefined;
    let bestTypePriority = 0;
    let bestDistSquared = 0;
    let bestFocus = 0;
    let bestHealth = 0;
    let focusTargets: Set<Unit> | undefined;
    let hunts: Map<Unit, number> | undefined;
    const prey = missionOf(this.warship)?.prey ?? null;

    for (const { unit, distSquared } of ships) {
      if (
        unit === this.warship ||
        !firesAt(mg, owner, unit) ||
        this.alreadySentShell.has(unit) ||
        (unit.type() === UnitType.Warship &&
          unit.warshipState().state === "docked")
      ) {
        continue;
      }

      const type = unit.type();

      // A submerged submarine can't be targeted until it is revealed.
      if (type === UnitType.Submarine && !unit.isTargetable()) continue;

      // SovNation convoys: a transport sailing next to one of its owner's
      // warships is escorted; the escort must be sunk first.
      if (
        type === UnitType.TransportShip &&
        isCovered(mg, unit, this.warship.tile())
      ) {
        continue;
      }

      if (includeTradeShips && type === UnitType.TradeShip) {
        if (warshipComponent === undefined) {
          warshipComponent = mg.getWaterComponent(this.warship.tile());
          hasReachablePort =
            warshipComponent !== null &&
            owner
              .units(UnitType.Port)
              .some(
                (port) =>
                  port.isActive() &&
                  !port.isMarkedForDeletion() &&
                  !port.isUnderConstruction() &&
                  mg.hasWaterComponent(port.tile(), warshipComponent!),
              );
          beat = this.beat();
        }
        if (
          !hasReachablePort ||
          beat === null ||
          !areFoesAtSea(mg, owner, unit.owner()) ||
          unit.isSafeFromPirates() ||
          // A carrier's fighters fly cover over its side's merchants.
          underCarrierCover(mg, unit.owner(), unit.tile()) ||
          unit.targetUnit()?.owner() === owner ||
          unit.targetUnit()?.owner().isPeacefulWith(owner)
        ) {
          continue;
        }
        if (
          mg.euclideanDistSquared(beat.center, unit.tile()) >
          beat.hunt * beat.hunt
        ) {
          continue;
        }
        // Not into the guns of a coast, which shelter the merchants there,
        // unless its own station is under them.
        if (
          underCoastalGuns(mg, owner, unit.tile()) &&
          !underCoastalGuns(mg, owner, beat.center)
        ) {
          continue;
        }
      }

      const typePriority =
        type === UnitType.TransportShip
          ? 0
          : type === UnitType.Warship ||
              type === UnitType.AircraftCarrier ||
              type === UnitType.Submarine
            ? 1
            : 2;

      // Among fighting ships: join a sister ship's target (focus fire),
      // then finish the most damaged, then the nearest.
      let focus = 0;
      let healthBucket = 0;
      if (typePriority === 1) {
        focusTargets ??= this.sisterTargets();
        focus = unit.id() === prey ? -1 : focusTargets.has(unit) ? 0 : 1;
        healthBucket = Math.floor(unit.health() / 100);
      } else if (typePriority === 2) {
        // Merchants are the opposite: one hunter per prey. A merchant that a
        // nearer sister ship is already after is left to it, instead of the
        // whole pack running onto the same ship.
        hunts ??= this.sisterHunts();
        const theirs = hunts.get(unit);
        if (theirs !== undefined && theirs <= distSquared) continue;
      }

      // SovNation: warships only fire at what they see across open water. It
      // costs the most to know, so it is asked last, of the best so far.
      if (
        (bestUnit === undefined ||
          typePriority < bestTypePriority ||
          (typePriority === bestTypePriority &&
            (focus < bestFocus ||
              (focus === bestFocus &&
                (healthBucket < bestHealth ||
                  (healthBucket === bestHealth &&
                    distSquared < bestDistSquared)))))) &&
        hasWaterLineOfSight(mg, this.warship.tile(), unit.tile())
      ) {
        bestUnit = unit;
        bestTypePriority = typePriority;
        bestDistSquared = distSquared;
        bestFocus = focus;
        bestHealth = healthBucket;
      }
    }

    return bestUnit;
  }

  /** What its side's warships close by are shooting at. */
  private sisterTargets(): Set<Unit> {
    const owner = this.warship.owner();
    const out = new Set<Unit>();
    for (const { unit } of this.mg.nearbyUnits(
      this.warship.tile(),
      FOCUS_RANGE,
      UnitType.Warship,
    )) {
      if (unit === this.warship || unit.owner() !== owner) continue;
      const t = unit.targetUnit();
      if (t !== undefined && t.isActive()) out.add(t);
    }
    return out;
  }

  /**
   * Merchants its side's warships close by are hunting, each with the
   * squared distance of its nearest hunter.
   */
  private sisterHunts(): Map<Unit, number> {
    const owner = this.warship.owner();
    const out = new Map<Unit, number>();
    for (const { unit } of this.mg.nearbyUnits(
      this.warship.tile(),
      FOCUS_RANGE,
      UnitType.Warship,
    )) {
      if (unit === this.warship || unit.owner() !== owner) continue;
      const t = unit.targetUnit();
      if (t === undefined || !t.isActive() || t.type() !== UnitType.TradeShip) {
        continue;
      }
      const d = this.mg.euclideanDistSquared(unit.tile(), t.tile());
      const prev = out.get(t);
      if (prev === undefined || d < prev) out.set(t, d);
    }
    return out;
  }

  private startRepairRetreat(): void {
    this.guarded = [];
    const portTile = this.portPastNoGuns(() => this.findNearestPort());
    if (portTile === undefined) {
      // It keeps its station as it is, rather than be sunk on its way.
      this.noPortUntil = this.mg.ticks() + PORT_RETRY_TICKS;
      this.standOffToSea();
      return;
    }
    const { underWay } = this;
    const station = this.warship.warshipState().patrolTile;
    const others = this.isAnyoneRetreating();
    this.headFor(portTile);
    this.giveUpBarredStation(portTile);
    if (this.warship.warshipState().patrolTile !== station) return; // Told.
    if (underWay) this.tell("events_display.warship_repairs_first");
    else if (!others) this.tell("events_display.warship_goes_to_mend");
  }

  /** Whether another of its side's ships is on its way to port. */
  private isAnyoneRetreating(): boolean {
    return this.warship
      .owner()
      .units(UnitType.Warship)
      .some((w) => w.warshipState().state === "retreating");
  }

  /** What a ship does by itself, its owner is told. */
  private tell(news: string): void {
    const owner = this.warship.owner();
    if (owner.type() !== PlayerType.Human) return;
    this.mg.displayMessage(
      news,
      MessageType.UNIT_DESTROYED,
      owner.id(),
      undefined,
      undefined,
      this.warship.id(),
    );
  }

  /** SovNation: to its nearest port, embargo or not; false without one. */
  private sailToPort(): boolean {
    const portTile = this.findNearestPort();
    if (portTile === undefined) return false;
    if (this.mode !== "patrol") this.setMode("patrol");
    // Where it was sent, it goes once the embargo is over.
    const { orderedHull } = this;
    this.headFor(portTile);
    this.orderedHull = orderedHull;
    return true;
  }

  /** No fuel and no port: it stays where it is, and fires back. */
  private lieIdle(): void {
    const target = this.findRetreatAggroTarget();
    this.warship.setTargetUnit(target);
    if (target !== undefined) this.shootTarget();
  }

  private headFor(portTile: TileRef): void {
    this.warship.updateWarshipState({
      retreatPort: portTile,
      state: "retreating",
    });
    this.activeHealingRemainder = 0;
    this.warship.setTargetUnit(undefined);
    // Where it was sent, it goes once it is mended.
    this.orderedHull = null;
  }

  /** Whether its station lies under the guns of a coast. */
  private isStationShelled(): boolean {
    const station = this.warship.warshipState().patrolTile;
    return (
      station !== undefined &&
      underCoastalGuns(this.mg, this.warship.owner(), station, GUNS_MARGIN)
    );
  }

  /**
   * Driven back from a station under the guns of a coast: mended, it would
   * sail back there, be driven back again, and so on for the rest of the
   * game. Its post becomes the closest water that they don't reach.
   */
  private giveUpBarredStation(port: TileRef): void {
    // Silencing them is what a mission may be about.
    if (!this.isStationShelled() || this.isOnDuty()) return;
    const { mg } = this;
    const owner = this.warship.owner();
    const sea = mg.getWaterComponent(this.warship.tile());
    this.moveStation(
      waterClearOf(mg, this.warship.warshipState().patrolTile!, sea, (tile) =>
        underCoastalGuns(mg, owner, tile, GUNS_MARGIN),
      ) ?? roadsteadOff(mg, port, sea, ROADSTEAD_RADIUS),
    );
  }

  /**
   * With no port to mend in but under enemy guns, a ship whose station is
   * under them too stands off to sea, just out of their reach.
   */
  private standOffToSea(): void {
    if (!this.isStationShelled()) return;
    const safe = this.waterOffTheGuns();
    if (safe === null) return;
    const owner = this.warship.owner();
    const station = this.warship.warshipState().patrolTile!;
    if (
      underCoastalGuns(this.mg, owner, safe, GUNS_MARGIN) &&
      !underCoastalGuns(this.mg, owner, station)
    ) {
      return; // No better there than where it is.
    }
    this.moveStation(safe);
    this.warship.setTargetTile(safe);
  }

  private moveStation(
    station: TileRef,
    news = "events_display.warship_driven_back",
  ): void {
    if (this.warship.warshipState().patrolTile === station) return;
    this.warship.updateWarshipState({ patrolTile: station });
    this.lastObservedPatrolTile = station;
    this.orderedHull = null;
    this.underWay = false;
    this.tell(news);
  }

  /**
   * In a port that is closed, or that enemy guns have come to reach, it leaves
   * for another, or for the open sea. False when it may stay.
   */
  private leaveShelledPort(): boolean {
    const port = this.currentRetreatPort();
    if (port === undefined || !this.isClosed(port)) return false;
    this.guarded = [];
    const other = this.portPastNoGuns(() => this.findNearestPort());
    if (other !== undefined) {
      this.warship.updateWarshipState({
        retreatPort: other,
        state: "retreating",
      });
      return true;
    }
    this.cancelRepairRetreat();
    this.standOffToSea();
    return true;
  }

  private cancelRepairRetreat(clearTargetTile = true): void {
    this.activeHealingRemainder = 0;
    this.warship.updateWarshipState({
      state: "patrolling",
      retreatPort: undefined,
    });
    if (clearTargetTile) {
      this.warship.setTargetTile(undefined);
      this.sailToStation();
    }
  }

  private handleManualPatrolOverride(): void {
    const sent = this.warship.warshipState().patrolTile;
    const moved = keepStationAfloat(this.mg, this.warship);
    const patrolTile = this.warship.warshipState().patrolTile;
    if (moved && sent === this.lastObservedPatrolTile) {
      this.lastObservedPatrolTile = patrolTile;
    }
    const isPerson = this.warship.owner().type() === PlayerType.Human;
    const mission = missionOf(this.warship);
    const takesOrders = isPerson || mission !== null;
    // Sent again where it was going, or where it fled from, it goes.
    const orderedAt = this.warship.orderedAt();
    const isSentAgain = takesOrders && orderedAt !== this.seenOrder;
    this.seenOrder = orderedAt;
    if (
      isSentAgain ||
      (this.lastObservedPatrolTile !== undefined &&
        patrolTile !== this.lastObservedPatrolTile)
    ) {
      const iceGoal = this.iceGoal;
      this.iceGoal =
        patrolTile !== undefined && this.goesThroughIce(patrolTile)
          ? patrolTile
          : null;
      const station = this.station();
      if (!isPerson && station !== undefined && this.isBarredFrom(station)) {
        // It would be sunk on its way: it goes on with what it was doing,
        // repairs included, however often it is asked.
        this.iceGoal = iceGoal;
        this.warship.updateWarshipState({
          patrolTile: this.lastObservedPatrolTile,
        });
        return;
      }
      if (takesOrders && !isSentAgain) {
        // Its mission has moved on, or it has none any more: it goes once it
        // is done with its fight or its repairs.
        this.holds = mission !== null && mission.order !== "hunt";
        this.orderedHull = null;
        this.lastObservedPatrolTile = patrolTile;
        if (
          this.mode === "patrol" &&
          this.warship.warshipState().state === "patrolling"
        ) {
          this.sailToStation();
        }
        return;
      }
      this.lastManualMoveTickRetreatDisabled = this.mg.ticks();
      if (this.warship.warshipState().state !== "patrolling") {
        this.cancelRepairRetreat(false);
      }
      // Its owner's order beats any tactic it was following.
      if (this.mode !== "patrol") this.setMode("patrol");
      this.modeTile = null;
      if (takesOrders) {
        this.orderedHull = this.hull();
        this.underWay = true;
        this.holds = mission?.order !== "hunt";
        this.breakOffUntil = this.isSentAway(patrolTile)
          ? this.mg.ticks() + BREAK_OFF_TICKS
          : 0;
      }
      this.sailToStation();
    }
    this.lastObservedPatrolTile = this.warship.warshipState().patrolTile;
  }

  /** Whether that order takes it out of a fight, rather than into one. */
  private isSentAway(station: TileRef | undefined): boolean {
    const mg = this.mg;
    const { lastCombatTick } = this.warship.warshipState();
    if (station === undefined || !mg.isValidRef(station)) return false;
    if (mg.ticks() - lastCombatTick > FIGHT_TICKS) return false;
    const owner = this.warship.owner();
    const here = this.warship.tile();
    const near = findMinimumBy(
      mg
        .nearbyUnits(here, mg.config().warshipTargettingRange(), [
          UnitType.Warship,
          UnitType.AircraftCarrier,
          UnitType.Submarine,
        ])
        .filter(({ unit }) => unit.isActive() && engages(mg, owner, unit)),
      ({ distSquared }) => distSquared,
    );
    return (
      near === null ||
      mg.euclideanDistSquared(station, near.unit.tile()) > near.distSquared
    );
  }

  /**
   * Whether a ship just sent there may break the ice on its way: a person's
   * wherever that is quicker, the AI's only where there is no other way.
   */
  private goesThroughIce(station: TileRef): boolean {
    const mg = this.mg;
    if (!mg.config().seasons() || !mg.isValidRef(station)) return false;
    const here = this.warship.tile();
    return this.warship.owner().type() === PlayerType.Human
      ? mg.joinedInSummer(here, station)
      : cutOffByIce(mg, here, station);
  }

  private handleRepairRetreat(): boolean {
    if (this.warship.warshipState().state === "patrolling") {
      return false;
    }

    const retreatAggroTarget = this.findRetreatAggroTarget();
    if (retreatAggroTarget) {
      this.warship.setTargetUnit(retreatAggroTarget);
      this.shootTarget();
      // Fall through — continue retreating toward port even while firing back.
    }

    if (!this.refreshRetreatPortTile()) {
      this.cancelRepairRetreat();
      return false;
    }

    // Only clear the target when there's no active aggro target this tick.
    if (!retreatAggroTarget) {
      this.warship.setTargetUnit(undefined);
    }

    const retreatPortTile = this.warship.warshipState().retreatPort;
    if (retreatPortTile === undefined) {
      return false;
    }

    const dockingRadius = this.mg.config().warshipDockingRange();
    const dockingRadiusSq = dockingRadius * dockingRadius;
    const distToPort = this.mg.euclideanDistSquared(
      this.warship.tile(),
      retreatPortTile,
    );

    // It lies in the port's water, beside the ships already there.
    const berth = berthAt(
      this.mg,
      retreatPortTile,
      this.mg.getWaterComponent(this.warship.tile()),
      this.warship.id(),
      BERTHS_AROUND,
    );

    if (
      distToPort <= dockingRadiusSq &&
      this.pilot() === berth &&
      this.mg.sea().isThere(this.warship)
    ) {
      // Check if the port has capacity available (excluding this warship from capacity check)
      const port = this.warship
        .owner()
        .units(UnitType.Port)
        .find((p) => p.tile() === retreatPortTile);
      if (port && !this.isPortFullOfHealing(port, this.warship)) {
        // Port has capacity - dock here
        this.warship.setTargetTile(undefined);
        this.warship.updateWarshipState({
          state: "docked",
        });
        return true;
      } else {
        // Port is full - wait near port, but leave if already fully healed
        if (
          this.isFullyHealed() &&
          !isGrounded(this.mg, this.warship.owner())
        ) {
          this.cancelRepairRetreat();
          return false;
        }
        return true;
      }
    }

    this.warship.setTargetTile(berth);
    const result = this.nextStep(berth, this.tollAvoider());
    switch (result.status) {
      case PathStatus.COMPLETE:
        this.moveTo(result.node);
        break;
      case PathStatus.NEXT:
        this.moveTo(this.sailOn(result.node, berth, this.tollAvoider()));
        break;
      case PathStatus.NOT_FOUND: {
        const newPort = this.portPastNoGuns(() =>
          this.findNearestAvailablePortTile(),
        );
        this.warship.updateWarshipState({
          retreatPort: newPort,
        });
        if (newPort === undefined) {
          this.cancelRepairRetreat();
        }
        break;
      }
    }

    return true;
  }

  private refreshRetreatPortTile(): boolean {
    const ports = this.warship.owner().units(UnitType.Port);
    if (ports.length === 0) {
      return false;
    }

    const currentRetreatPort = this.warship.warshipState().retreatPort;

    // Check if current retreat port still exists
    const currentPortExists =
      currentRetreatPort !== undefined &&
      ports.some((port) => port.tile() === currentRetreatPort);

    // Gone, closed, or come within reach of enemy guns: another one.
    if (
      !currentPortExists ||
      (this.mg.ticks() % THINK_INTERVAL === 0 &&
        this.isClosed(ports.find((p) => p.tile() === currentRetreatPort)!))
    ) {
      const newPort = this.portPastNoGuns(() =>
        this.findNearestAvailablePortTile(),
      );
      this.warship.updateWarshipState({
        retreatPort: newPort,
      });
      return newPort !== undefined;
    }

    // Check if current port is now full of healing (not counting arrived warships)
    const currentPort = ports.find((p) => p.tile() === currentRetreatPort);
    if (currentPort && this.isPortFullOfHealing(currentPort)) {
      // Current port is at healing capacity, look for alternatives
      const alternativePort = this.portPastNoGuns(() =>
        this.findNearestAvailablePort(),
      );
      if (alternativePort) {
        this.warship.updateWarshipState({
          retreatPort: alternativePort,
        });
      }
      return this.warship.warshipState().retreatPort !== undefined;
    }

    // Check if a significantly closer port is available
    const closerPort = this.portPastNoGuns(() => this.findBetterPortTile());
    if (closerPort && closerPort !== currentRetreatPort) {
      this.warship.updateWarshipState({
        retreatPort: closerPort,
      });
      return true;
    }

    return true;
  }

  private isPortFullOfHealing(port: Unit, excludeShip?: Unit): boolean {
    const maxShipsHealing = port.level();
    return this.dockedShipsAtPort(port, excludeShip).length >= maxShipsHealing;
  }

  private dockedShipsAtPort(port: Unit, excludeShip?: Unit): Unit[] {
    const dockingRadius = this.mg.config().warshipDockingRange();
    const owner = this.warship.owner();

    return this.mg
      .nearbyUnits(port.tile(), dockingRadius, [UnitType.Warship])
      .filter(({ unit: ship }) => {
        if (excludeShip && ship === excludeShip) return false;
        if (ship.owner() !== owner) return false;
        if (ship.warshipState().state === "patrolling") return false;
        if (ship.targetTile() !== undefined) return false;
        return true;
      })
      .map(({ unit }) => unit);
  }

  private applyActiveDockedHealing(): void {
    const dockedPort = this.currentRetreatPort();
    if (!dockedPort) {
      return;
    }

    const dockedShips = this.dockedShipsAtPort(dockedPort);
    if (!dockedShips.some((ship) => ship === this.warship)) {
      return;
    }

    const healingPool =
      dockedPort.level() * this.mg.config().warshipPortHealingBonusPerLevel();
    if (healingPool <= 0 || dockedShips.length === 0) {
      return;
    }

    // Preserve fractional split healing over time with a per-ship remainder.
    const activeHealing = healingPool / dockedShips.length;
    this.activeHealingRemainder += activeHealing;
    const integerHealing = Math.floor(this.activeHealingRemainder);
    if (integerHealing <= 0) {
      return;
    }

    this.activeHealingRemainder -= integerHealing;
    this.warship.modifyHealth(integerHealing);
  }

  private currentRetreatPort(): Unit | undefined {
    const retreatPort = this.warship.warshipState().retreatPort;
    if (retreatPort === undefined) {
      return undefined;
    }

    return this.warship
      .owner()
      .units(UnitType.Port)
      .find((port) => port.tile() === retreatPort);
  }

  private nearestAvailablePortTile(
    excludeShip?: Unit,
  ): { tile: TileRef; distSquared: number } | undefined {
    const ports = this.warship.owner().units(UnitType.Port);
    const warshipTile = this.warship.tile();
    const warshipComponent = this.mg.getWaterComponent(warshipTile);
    if (warshipComponent === null) {
      return undefined;
    }

    let bestTile: TileRef | undefined = undefined;
    let bestDistance = Infinity;

    for (const port of ports) {
      if (this.isPortFullOfHealing(port, excludeShip)) {
        continue;
      }

      const portTile = port.tile();
      if (
        this.guarded.includes(portTile) ||
        !this.mg.hasWaterComponent(portTile, warshipComponent)
      ) {
        continue;
      }

      const distance = this.mg.euclideanDistSquared(warshipTile, portTile);
      // Not one that is closed, nor under an enemy battery's guns.
      if (distance < bestDistance && !this.isClosed(port)) {
        bestDistance = distance;
        bestTile = portTile;
      }
    }

    return bestTile !== undefined
      ? { tile: bestTile, distSquared: bestDistance }
      : undefined;
  }

  /** No place to mend: out of service, or within reach of enemy guns. */
  private isClosed(port: Unit): boolean {
    return (
      port.isUnderConstruction() ||
      underCoastalGuns(this.mg, this.warship.owner(), port.tile(), GUNS_MARGIN)
    );
  }

  private findNearestAvailablePort(): TileRef | undefined {
    return this.nearestAvailablePortTile()?.tile;
  }

  private findBetterPortTile(): TileRef | undefined {
    const result = this.nearestAvailablePortTile();
    if (!result) return undefined;

    let currentDistance = Infinity;
    const currentRetreatPort = this.warship.warshipState().retreatPort;
    if (currentRetreatPort !== undefined) {
      currentDistance = this.mg.euclideanDistSquared(
        this.warship.tile(),
        currentRetreatPort,
      );
    }

    if (
      result.distSquared <
      currentDistance * this.mg.config().warshipPortSwitchThreshold()
    ) {
      return result.tile;
    }
    return undefined;
  }

  private findNearestAvailablePortTile(): TileRef | undefined {
    return this.nearestAvailablePortTile(this.warship)?.tile;
  }

  private shootTarget() {
    this.warship.updateWarshipState({ isInCombat: true });
    const shellAttackRate = this.mg.config().warshipShellAttackRate();
    if (this.mg.ticks() - this.lastShellAttack > shellAttackRate) {
      if (this.warship.targetUnit()?.type() !== UnitType.TransportShip) {
        // Warships don't need to reload when attacking transport ships.
        this.lastShellAttack = this.mg.ticks();
      }
      this.mg.addExecution(
        new ShellExecution(
          this.warship.tile(),
          this.warship.owner(),
          this.warship,
          this.warship.targetUnit()!,
        ),
      );
      if (!this.warship.targetUnit()!.hasHealth()) {
        // Don't send multiple shells to target that can be oneshotted
        this.alreadySentShell.add(this.warship.targetUnit()!);
        this.warship.setTargetUnit(undefined);
        return;
      }
    }
  }

  private huntDownTradeShip() {
    this.warship.updateWarshipState({ isInCombat: true });
    this.warn(this.warship.targetUnit()!);
    for (let i = 0; i < 2; i++) {
      const target = this.warship.targetUnit()!;
      const targetTile = target.tile();
      const dist = this.mg.manhattanDist(this.warship.tile(), targetTile);

      if (dist <= BOARDING_DIST) {
        const victim = target.owner();
        this.warship.owner().captureUnit(target);
        this.mg.wars().hostile(this.warship.owner(), victim, this.mg.ticks());
        this.warship.recordTradeCapture();
        this.warship.setTargetUnit(undefined);
        this.warship.touch();
        return;
      }

      this.chase(targetTile, this.mg.ticks());
    }
  }

  /** One shot across the bow of the merchant it runs down. */
  private warn(merchant: Unit) {
    const { mg, warship } = this;
    if (this.warned === merchant.id()) return;
    const here = warship.tile();
    const d = mg.euclideanDistSquared(here, merchant.tile());
    if (d > WARNING_RANGE * WARNING_RANGE) return;
    if (!hasWaterLineOfSight(mg, here, merchant.tile())) return;
    this.warned = merchant.id();
    mg.addExecution(
      new ShellExecution(
        here,
        warship.owner(),
        warship,
        merchant,
        undefined,
        true,
      ),
    );
  }

  private patrol() {
    if (this.chaseDst !== null) {
      // Back from a chase: on from here, rather than back to where it was
      // going before.
      this.chaseDst = null;
      if (!this.underWay) this.warship.setTargetTile(undefined);
    }
    this.leaveIce();
    const newLeg = this.warship.targetTile() === undefined;
    if (newLeg) {
      if (this.mg.ticks() < this.lieUntil) {
        this.cruise.slow();
        return;
      }
      this.warship.setTargetTile(this.nextPatrolTile());
      if (this.warship.targetTile() === undefined) {
        return;
      }
    }

    if (this.sailsInCompany()) return;

    const result = this.nextStep(
      this.warship.targetTile()!,
      this.tollAvoider(),
    );
    const leg =
      newLeg && result.status === PathStatus.NEXT ? this.checkLeg() : "clear";
    if (leg !== "clear" && this.isCutOff()) {
      // It runs the guns once, rather than wait on the wrong side for ever.
      this.sailToStation();
      return;
    }
    let stopped = leg === "barred";
    if (result.status === PathStatus.NEXT && this.entersGuns(result.node)) {
      const station = this.station();
      if (station === undefined || this.isBoundFor(station)) {
        // It looks again, should there be more of them than when it left.
        if (this.isBarredFrom(this.warship.targetTile()!, 0)) {
          this.stayOnThisSide();
          return;
        }
      } else if (!this.underWay) {
        // Not for a mere turn round its station.
        stopped = true;
      }
    }
    if (stopped) {
      this.warship.setTargetTile(undefined);
      this.lieUntil = this.mg.ticks() + THINK_INTERVAL;
      return;
    }
    switch (result.status) {
      case PathStatus.COMPLETE:
        this.warship.setTargetTile(undefined);
        this.moveTo(result.node);
        this.arrive();
        break;
      case PathStatus.NEXT:
        if (this.onPassage()) {
          this.moveTo(
            this.sailOn(
              result.node,
              this.warship.targetTile()!,
              this.tollAvoider(),
            ),
            true,
          );
        } else {
          this.cruise.slow();
          this.moveTo(result.node);
        }
        break;
      case PathStatus.NOT_FOUND: {
        this.arrive();
        // Not even through the ice: as close to its station as it can.
        if (this.warship.targetTile() === this.iceGoal) this.iceGoal = null;
        this.warship.setTargetTile(undefined);
        break;
      }
    }
  }

  /** Water it may sail to: open, not about to freeze, and spared by storms. */
  private isSailable(tile: TileRef): boolean {
    return (
      this.mg.isWater(tile) &&
      !freezesSoon(this.mg, tile) &&
      !isInStormPath(this.mg, tile)
    );
  }

  /**
   * Where it keeps station: where it was sent, or as near as the ice and the
   * storms let it. Undefined when its patrol tile is no tile of the map.
   */
  private station(): TileRef | undefined {
    const tile = this.warship.warshipState().patrolTile;
    if (tile === undefined || !this.mg.isValidRef(tile)) return undefined;
    // Sent into the ice, it goes there and stays.
    if (tile === this.iceGoal) return tile;
    const open = winterStation(this.mg, this.warship.tile(), tile);
    // An order is carried out, whatever the weather.
    return this.underWay ? open : stormStation(this.mg, this.warship, open);
  }

  /** The water around it, or where it was going, is about to freeze, or in
   *  the path of a storm. */
  private leaveIce(): void {
    if (this.mg.ticks() % THINK_INTERVAL !== 0) return;
    const to = this.warship.targetTile();
    const there = to ?? this.warship.tile();
    if (!freezesSoon(this.mg, there) && !isInStormPath(this.mg, there)) return;
    const station = this.station();
    if (station !== undefined && station !== to) {
      this.warship.setTargetTile(
        station === this.warship.tile() ? undefined : station,
      );
    }
  }

  /**
   * The next point of its way round its station: the one that turns it the
   * least, or null where the coast is in the way.
   */
  private circuitTile(
    station: TileRef,
    behind: TileRef | null,
  ): TileRef | null {
    const mg = this.mg;
    const here = this.warship.tile();
    let vx = mg.x(here) - mg.x(station);
    let vy = mg.y(here) - mg.y(station);
    if (vx * vx + vy * vy < ARRIVED_DIST * ARRIVED_DIST) {
      // Just there: on ahead first.
      if (behind === null || behind === here) return null;
      vx = mg.x(here) - mg.x(behind);
      vy = mg.y(here) - mg.y(behind);
    }
    const length = Math.sqrt(vx * vx + vy * vy);
    const component = mg.getWaterComponent(here);
    const reach = mg.config().warshipPatrolRange() / 2;
    const choices: TileRef[] = [];
    const start = this.warship.id() % 2 === 0 ? 1 : -1;
    for (const { cos, sin } of CIRCUIT_TURNS) {
      for (const side of [start, -start]) {
        const r =
          (reach * this.random.nextInt(CIRCUIT_MIN_REACH, 100)) / 100 / length;
        const x = Math.round(mg.x(station) + r * (vx * cos - side * vy * sin));
        const y = Math.round(mg.y(station) + r * (side * vx * sin + vy * cos));
        if (!mg.isValidCoord(x, y)) continue;
        const tile = mg.ref(x, y);
        if (!this.isSailable(tile) || mg.isShoreline(tile)) continue;
        if (component !== null && !mg.hasWaterComponent(tile, component)) {
          continue;
        }
        if (this.crowded(tile) || !hasWaterLineOfSight(mg, here, tile)) {
          continue;
        }
        if (this.crossesGuns(tile)) continue;
        choices.push(tile);
      }
    }
    if (choices.length === 0) return null;
    if (behind === null) return choices[0];
    return steadiestCourse(mg, here, behind, choices);
  }

  /**
   * Whether a leg of its patrol to `tile` would take it under the guns of a
   * coast at war with it, once out of those it lies under.
   */
  private crossesGuns(tile: TileRef): boolean {
    const mg = this.mg;
    const owner = this.warship.owner();
    const x = mg.x(this.warship.tile());
    const y = mg.y(this.warship.tile());
    let inside = underCoastalGuns(mg, owner, this.warship.tile());
    const dx = mg.x(tile) - x;
    const dy = mg.y(tile) - y;
    const looks = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / GUNS_STEP);
    for (let i = 1; i <= looks; i++) {
      const on = mg.ref(
        x + Math.round((dx * i) / looks),
        y + Math.round((dy * i) / looks),
      );
      const under = underCoastalGuns(mg, owner, on);
      if (under && !inside) return true;
      inside = under;
    }
    return inside;
  }

  /** Whether it is on its way to its station rather than on patrol round it. */
  private isFarFrom(station: TileRef): boolean {
    const reach = (this.mg.config().warshipPatrolRange() * 3) / 4;
    return (
      this.mg.euclideanDistSquared(this.warship.tile(), station) > reach * reach
    );
  }

  /** Whether the guns of a coast part it from its station. */
  private isCutOff(): boolean {
    const station = this.station();
    if (station === undefined || this.hasArrived() || this.isStationShelled()) {
      return false;
    }
    const shells = this.shellsOnTheWay(station, this.tollAvoider());
    return shells > 0 && Number.isFinite(shells);
  }

  /**
   * A patrol leg just planned that comes under enemy guns on its way (a river
   * winds) stops short of them. Barred when there is hardly any way to go.
   */
  private checkLeg(): "clear" | "cut" | "barred" {
    const mg = this.mg;
    const owner = this.warship.owner();
    const station = this.station();
    if (station === undefined) return "clear";
    const here = this.pilot();
    const to = this.warship.targetTile()!;
    // On its way back from far off, whatever lies between them.
    if (to === station && this.isFarFrom(station)) return "clear";
    const route = this.pathfinder.pathForTraversal(here, to);
    // It sails out from under them first. Beside them it may follow the coast,
    // but it stops well clear.
    let inside = underCoastalGuns(mg, owner, here);
    let stop = 0;
    for (let i = 0; i < route.length; i += GUNS_STEP) {
      const under = underCoastalGuns(mg, owner, route[i]);
      if (under && !inside) {
        if (stop < MIN_CUT_LEG) return "barred";
        this.warship.setTargetTile(route[stop]);
        return "cut";
      }
      inside = under;
      if (!underCoastalGuns(mg, owner, route[i], GUNS_MARGIN)) stop = i;
    }
    return "clear";
  }

  /** The next point of its patrol: ahead of it rather than behind. */
  private nextPatrolTile(): TileRef | undefined {
    const patrolTile = this.station();
    const behind = this.astern();
    if (patrolTile !== undefined) {
      if (patrolTile === this.iceGoal) {
        const here = this.warship.tile();
        if (this.mg.manhattanDist(here, patrolTile) > ARRIVED_DIST) {
          return patrolTile;
        }
        if (this.mg.isSolidIce(patrolTile) || this.mg.isBrokenIce(patrolTile)) {
          // It lies in the hole it made, its guns ready.
          this.lieUntil = this.mg.ticks() + THINK_INTERVAL;
          return undefined;
        }
        this.iceGoal = null;
      }
      if (freezesSoon(this.mg, patrolTile)) {
        // No water in reach stays open: it lies still, and winters here.
        this.lieUntil = this.mg.ticks() + THINK_INTERVAL;
        return undefined;
      }
      if (
        this.mg.ticks() < this.breakOffUntil &&
        this.isStationWatched(patrolTile)
      ) {
        // It waits, out of their reach, for them to go.
        this.lieUntil = this.mg.ticks() + THINK_INTERVAL;
        return undefined;
      }
      if (this.isFarFrom(patrolTile) && this.canSailTo(patrolTile)) {
        if (!this.isBarredFrom(patrolTile)) return patrolTile;
        this.stayOnThisSide();
        return this.warship.targetTile();
      }
      if (this.holds && (!this.isStationShelled() || this.isOnDuty())) {
        return this.post(patrolTile);
      }
      if (isNarrowWater(this.mg, patrolTile)) {
        return this.riverLeg(patrolTile, behind);
      }
      const next = this.circuitTile(patrolTile, behind);
      if (next !== null) return next;
    }
    const first = this.randomTile();
    if (first === undefined || patrolTile === undefined) return first;
    const here = this.warship.tile();
    const component = this.mg.getWaterComponent(here);
    const reach = Math.floor(this.mg.config().warshipPatrolRange() / 2);
    const narrow = this.mg.manhattanDist(here, first) < NARROW_LEG;
    const draws = narrow ? NARROW_PATROL_DRAWS : PATROL_DRAWS;
    const choices = this.crossesGuns(first) ? [] : [first];
    // Not under way yet, any point will do.
    const wanted = behind === null ? 1 : PATROL_CHOICES;
    for (let i = 0; i < draws && choices.length < wanted; i++) {
      const x = this.mg.x(patrolTile) + this.random.nextInt(-reach, reach);
      const y = this.mg.y(patrolTile) + this.random.nextInt(-reach, reach);
      if (!this.mg.isValidCoord(x, y)) continue;
      const tile = this.mg.ref(x, y);
      if (!this.isSailable(tile)) continue;
      if (!narrow && this.mg.isShoreline(tile)) continue;
      if (component !== null && !this.mg.hasWaterComponent(tile, component)) {
        continue;
      }
      if (this.crossesGuns(tile)) continue;
      choices.push(tile);
    }
    // Back to its station rather than under the guns of a coast.
    if (choices.length === 0) return patrolTile;
    if (behind === null) return choices[0];
    const next = steadiestCourse(this.mg, here, behind, choices);
    // Keep clear of sister ships, so a squadron spreads over its zone.
    return choices[0] === first && this.crowded(next) ? first : next;
  }

  /** Back to its station, or beside a ship that lies there. There, it lies. */
  private post(station: TileRef): TileRef | undefined {
    const here = this.warship.tile();
    const berth = this.crowded(station, 1)
      ? berthAt(
          this.mg,
          station,
          this.mg.getWaterComponent(here),
          this.warship.id(),
          PATROL_SPACING,
        )
      : station;
    if (here !== berth) return berth;
    this.lieUntil = this.mg.ticks() + THINK_INTERVAL;
    return undefined;
  }

  /**
   * A river has no way round: the ship goes up to one end of its beat, then
   * down to the other. Between two guns that leave it no room, it lies still.
   */
  private riverLeg(
    station: TileRef,
    behind: TileRef | null,
  ): TileRef | undefined {
    const mg = this.mg;
    const owner = this.warship.owner();
    const here = this.warship.tile();
    const { length, ends } = riverBeat(mg, {
      from: here,
      behind,
      station,
      reach: Math.floor(mg.config().warshipPatrolRange() / 2),
      isOpen: (tile) => this.isSailable(tile),
      danger: (tile) =>
        !underCoastalGuns(mg, owner, tile, GUNS_MARGIN)
          ? 0
          : underCoastalGuns(mg, owner, tile)
            ? 2
            : 1,
    });
    if (ends.length === 0 || length < SHORTEST_BEAT) {
      const isThere = mg.manhattanDist(here, station) <= ARRIVED_DIST;
      if (!isThere || !mg.isWater(here)) return station;
      this.lieUntil = mg.ticks() + RIVER_WATCH;
      return undefined;
    }
    // A short beat is kept at the pace of a guard, with a halt at each end.
    const rested = mg.ticks() === this.lieUntil;
    if (length < RIVER_WATCH && !rested) {
      this.lieUntil = mg.ticks() + RIVER_WATCH - length;
      return undefined;
    }
    // Keep clear of sister ships, so a squadron spreads along the river.
    let next = this.random.randElement(ends);
    for (let i = 0; i < 4 && this.crowded(next); i++) {
      next = this.random.randElement(ends);
    }
    return next;
  }

  private canSailTo(tile: TileRef): boolean {
    if (!this.mg.isWater(tile)) return false;
    const component = this.mg.getWaterComponent(this.warship.tile());
    return component === null || this.mg.hasWaterComponent(tile, component);
  }

  /** Sent somewhere, it goes there first, then patrols around it. */
  private sailToStation(): void {
    const tile = this.station();
    if (tile === undefined || !this.mg.isWater(tile)) return;
    if (tile === this.iceGoal) {
      if (this.isBarredFrom(tile)) this.stayOnThisSide();
      else this.warship.setTargetTile(tile);
      return;
    }
    const component = this.mg.getWaterComponent(this.warship.tile());
    if (component !== null && !this.mg.hasWaterComponent(tile, component)) {
      return;
    }
    if (this.isBarredFrom(tile)) {
      this.stayOnThisSide();
      return;
    }
    // Several sent to one spot lie around it.
    this.warship.setTargetTile(
      this.crowded(tile, 1)
        ? berthAt(this.mg, tile, component, this.warship.id(), PATROL_SPACING)
        : tile,
    );
  }

  isActive(): boolean {
    return this.warship?.isActive();
  }

  isDocked(): boolean {
    return (this.warship?.warshipState().state ?? "patrolling") === "docked";
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  randomTile(allowShoreline: boolean = false): TileRef | undefined {
    let warshipPatrolRange = this.mg.config().warshipPatrolRange();
    const maxAttemptBeforeExpand: number = 500;
    let attempts: number = 0;
    let expandCount: number = 0;
    let crowdedRetries = 0;

    // Get warship's water component for connectivity check
    const warshipComponent = this.mg.getWaterComponent(this.warship.tile());

    const patrolTile = this.station();
    // A non-integer or out-of-range patrolTile makes mg.x()/mg.y() return
    // undefined, so every candidate coordinate below is NaN, isValidCoord is
    // always false, and the loop's out-of-bounds `continue` (which does not
    // advance expandCount) spins forever, hanging the whole synchronous sim.
    // Bail out instead of trusting patrolTile is a valid tile.
    if (patrolTile === undefined) return undefined;

    while (expandCount < 3) {
      const x =
        this.mg.x(patrolTile) +
        this.random.nextInt(-warshipPatrolRange / 2, warshipPatrolRange / 2);
      const y =
        this.mg.y(patrolTile) +
        this.random.nextInt(-warshipPatrolRange / 2, warshipPatrolRange / 2);
      if (!this.mg.isValidCoord(x, y)) {
        continue;
      }
      const tile = this.mg.ref(x, y);
      if (
        !this.isSailable(tile) ||
        (!allowShoreline && this.mg.isShoreline(tile))
      ) {
        attempts++;
        if (attempts === maxAttemptBeforeExpand) {
          expandCount++;
          attempts = 0;
          warshipPatrolRange =
            warshipPatrolRange + Math.floor(warshipPatrolRange / 2);
        }
        continue;
      }
      // Check water component connectivity
      if (
        warshipComponent !== null &&
        !this.mg.hasWaterComponent(tile, warshipComponent)
      ) {
        attempts++;
        if (attempts === maxAttemptBeforeExpand) {
          expandCount++;
          attempts = 0;
          warshipPatrolRange =
            warshipPatrolRange + Math.floor(warshipPatrolRange / 2);
        }
        continue;
      }
      // Keep clear of sister ships, so a squadron spreads over its zone.
      if (crowdedRetries < 4 && this.crowded(tile)) {
        crowdedRetries++;
        continue;
      }
      return tile;
    }
    console.warn(
      `Failed to find random tile for warship for ${this.warship.owner().name()}`,
    );
    if (!allowShoreline) {
      // If we failed to find a tile on the ocean, try again but allow shoreline
      return this.randomTile(true);
    }
    return undefined;
  }

  /** A sister ship sails at or toward `tile`. */
  private crowded(tile: TileRef, spacing = PATROL_SPACING): boolean {
    const owner = this.warship.owner();
    for (const { unit } of this.mg.nearbyUnits(
      tile,
      spacing * 3,
      UnitType.Warship,
    )) {
      if (unit === this.warship || unit.owner() !== owner) continue;
      const near = (t: TileRef | undefined) =>
        t !== undefined &&
        this.mg.euclideanDistSquared(t, tile) <= spacing * spacing;
      if (near(unit.tile()) || near(unit.targetTile())) return true;
    }
    return false;
  }

  /** Its current tactic (for tests). */
  tactic(): Mode {
    return this.mode;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    return WarshipExecutionSnapshot.write({
      input: isUnit(this.input)
        ? { unit: w.unit(this.input) }
        : {
            owner: w.player(this.input.owner),
            patrolTile: this.input.patrolTile,
          },
      initialized: this.mg !== undefined,
      random: this.random === undefined ? null : w.random(this.random),
      warship: this.warship === undefined ? null : w.unit(this.warship),
      pathfinder:
        this.pathfinder === undefined
          ? null
          : waterPathFinderState(this.pathfinder),
      lastShellAttack: this.lastShellAttack,
      alreadySentShell: [...this.alreadySentShell].map((u) => w.unit(u)),
      lastManualMoveTickRetreatDisabled: this.lastManualMoveTickRetreatDisabled,
      lastObservedPatrolTile: this.lastObservedPatrolTile,
      activeHealingRemainder: this.activeHealingRemainder,
      lastEmittedCombat: this.lastEmittedCombat,
      tactics: {
        mode: this.mode,
        tile: this.modeTile,
        unit: this.modeUnit === null ? null : w.unit(this.modeUnit),
        until: this.modeUntil,
        chaseDst: this.chaseDst,
        chaseAt: this.chaseAt,
        ...(this.orderedHull === null ? {} : { orderedHull: this.orderedHull }),
        ...(this.underWay ? { underWay: true } : {}),
        ...(this.holds ? { holds: true } : {}),
        ...(this.lastMission === null ? {} : { mission: this.lastMission }),
        ...(this.breakOffUntil === 0
          ? {}
          : { breakOffUntil: this.breakOffUntil }),
        ...(this.warned === null ? {} : { warned: this.warned }),
        ...(this.ashore?.isActive() === true
          ? { ashore: w.unit(this.ashore) }
          : {}),
        ...(Number.isFinite(this.seenOrder)
          ? { seenOrder: this.seenOrder }
          : {}),
        ...cruiseState(this.cruise, w),
        ...(this.wake === null ? {} : { wake: this.wake }),
        ...(this.lieUntil === 0 ? {} : { lieUntil: this.lieUntil }),
        ...(this.guarded.length === 0 ? {} : { guarded: [...this.guarded] }),
        ...(this.noPortUntil === 0 ? {} : { noPortUntil: this.noPortUntil }),
        ...(this.iceGoal === null && this.iceTile === null && !this.wayOutAt
          ? {}
          : {
              ice: {
                goal: this.iceGoal,
                tile: this.iceTile,
                until: this.iceUntil,
                wayOutAt: this.wayOutAt,
              },
            }),
      },
    });
  }

  restoreSnapshot(s: WarshipExecutionState, r: SnapshotReader): void {
    this.input =
      "unit" in s.input
        ? r.unit(s.input.unit)
        : { owner: r.player(s.input.owner), patrolTile: s.input.patrolTile };
    if (s.initialized) this.mg = r.game;
    if (s.random !== null) this.random = r.random(s.random);
    if (s.warship !== null) this.warship = r.unit(s.warship);
    if (s.pathfinder !== null) {
      this.pathfinder = restoreWaterPathFinder(r.game, s.pathfinder);
    }
    this.lastShellAttack = s.lastShellAttack;
    this.alreadySentShell = new Set(s.alreadySentShell.map((i) => r.unit(i)));
    this.lastManualMoveTickRetreatDisabled =
      s.lastManualMoveTickRetreatDisabled;
    this.lastObservedPatrolTile = s.lastObservedPatrolTile;
    this.activeHealingRemainder = s.activeHealingRemainder;
    this.lastEmittedCombat = s.lastEmittedCombat;
    const t = s.tactics;
    this.mode = t?.mode ?? "patrol";
    this.modeTile = t?.tile ?? null;
    this.modeUnit = t?.unit === null || t === undefined ? null : r.unit(t.unit);
    this.modeUntil = t?.until ?? 0;
    this.chaseDst = t?.chaseDst ?? null;
    this.chaseAt = t?.chaseAt ?? -CHASE_REPLAN_TICKS;
    this.orderedHull = t?.orderedHull ?? null;
    this.underWay = t?.underWay ?? false;
    this.holds = t?.holds ?? false;
    this.lastMission = t?.mission ?? null;
    this.breakOffUntil = t?.breakOffUntil ?? 0;
    this.warned = t?.warned ?? null;
    this.ashore = t?.ashore === undefined ? null : r.unit(t.ashore);
    this.seenOrder = t?.seenOrder ?? -Infinity;
    if (s.warship !== null) {
      this.cruise = new Cruise(r.game, this.warship).restore(t?.cruise, r);
    }
    this.wake = t?.wake ?? null;
    this.lieUntil = t?.lieUntil ?? 0;
    this.guarded = [...(t?.guarded ?? [])];
    this.noPortUntil = t?.noPortUntil ?? 0;
    this.iceGoal = t?.ice?.goal ?? null;
    this.iceTile = t?.ice?.tile ?? null;
    this.iceUntil = t?.ice?.until ?? 0;
    this.wayOutAt = t?.ice?.wayOutAt ?? 0;
  }
}

const WarshipExecutionStateSchema = z.object({
  /** An existing warship, or the params to build one in init(). */
  input: z.union([
    z.object({ unit: zRef() }),
    z.object({ owner: zPlayerRef(), patrolTile: zTile() }),
  ]),
  initialized: z.boolean(),
  random: zRandom().nullable(),
  /** Null before init() or when the spawn failed. */
  warship: zRef().nullable(),
  pathfinder: WaterPathFinderSchema.nullable(),
  lastShellAttack: zInt(),
  /** In insertion order. */
  alreadySentShell: z.array(zRef()),
  lastManualMoveTickRetreatDisabled: zInt(),
  lastObservedPatrolTile: zTile().optional(),
  activeHealingRemainder: zFinite(),
  lastEmittedCombat: z.boolean(),
  /** Absent in snapshots from before warship tactics. */
  tactics: z
    .object({
      mode: z.enum([
        "patrol",
        "regroup",
        "contact",
        "escort",
        "carrierRepair",
        "intercept",
      ]),
      tile: zTile().nullable(),
      unit: zRef().nullable(),
      until: zInt(),
      chaseDst: zTile().nullable(),
      chaseAt: zInt(),
      /** Absent when no order holds it. */
      orderedHull: zFinite().optional(),
      underWay: z.boolean().optional(),
      holds: z.boolean().optional(),
      mission: zInt().optional(),
      breakOffUntil: zInt().optional(),
      warned: zInt().optional(),
      ashore: zRef().optional(),
      seenOrder: zInt().optional(),
      cruise: CruiseStateSchema.optional(),
      wake: z.tuple([zTile(), zTile()]).optional(),
      lieUntil: zInt().optional(),
      guarded: z.array(zTile()).optional(),
      noPortUntil: zInt().optional(),
      /** Absent out of the ice. */
      ice: z
        .object({
          goal: zTile().nullable(),
          tile: zTile().nullable(),
          until: zInt(),
          wayOutAt: zInt(),
        })
        .optional(),
    })
    .optional(),
});
type WarshipExecutionState = z.infer<typeof WarshipExecutionStateSchema>;

export const WarshipExecutionSnapshot = execSnapshotType({
  name: "Warship",
  version: 1,
  schema: WarshipExecutionStateSchema,
  cls: () => WarshipExecution,
});
