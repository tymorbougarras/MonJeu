import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import {
  SUBMARINE_RELOAD_SECONDS,
  TORPEDO_DAMAGE,
  TORPEDO_RANGE,
  TORPEDO_RELOAD_TICKS,
  TORPEDO_REVEAL_TICKS,
} from "@sovnation/engine-lib/game/Balance";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { zInt, zRef, zTile } from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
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
import { sameSide } from "./utils/NavalCombat";
import { keepStationAfloat, launchTile } from "./utils/NavalFormation";
import { hasWaterLineOfSight } from "./utils/WaterLineOfSight";
import { winterStation } from "./utils/Winter";

/** Enemy ships, ports and airports spot a submarine this close (tiles). */
export const SUBMARINE_DETECTION_RANGE = 30;
/** After firing, a submarine stays revealed this long (ticks, 20 s). */
export const SUBMARINE_REVEAL_TICKS = 200;
/** Reload time of its salvo of cruise missiles (ticks). */
export const SUBMARINE_RELOAD_TICKS = SUBMARINE_RELOAD_SECONDS * 10;
/** Moves one tile every this many ticks, as fast as a warship. */
export const SUBMARINE_TICKS_PER_TILE = 1;
/** Detection is re-checked every this many ticks. */
const DETECTION_INTERVAL = 5;
/** It stalks carriers and landing craft this close to it... */
export const SUBMARINE_HUNT_RANGE = 60;
/** ...as long as the hunt stays this close to its station. */
export const SUBMARINE_LEASH = 90;
/** Targets are looked for every this many ticks. */
const HUNT_INTERVAL = 5;
/** Its route to a moving prey is re-planned this often (ticks). */
const STALK_REPLAN_TICKS = 5;
/** Once spotted, it slips away for this long (ticks)... */
const EVADE_TICKS = 120;
/** ...or until this far from the warship that spotted it. */
const EVADE_CLEARANCE = SUBMARINE_DETECTION_RANGE + 15;

/**
 * Sonar: warships, ports and airports. A carrier can't see below the waves:
 * that is the submarine's prey.
 */
const DETECTORS = [UnitType.Warship, UnitType.Port, UnitType.Airport];

/** What its torpedoes hit. */
const TORPEDO_TARGETS = [
  UnitType.AircraftCarrier,
  UnitType.Warship,
  UnitType.TransportShip,
] as const;

/**
 * A nuclear attack submarine, built at a port and sent where you click, like
 * a warship. It carries a salvo of cruise missiles for coasts
 * (CoastalStrikeExecution), and torpedoes. It is stealthy rather than
 * invisible: it can't be targeted (and enemies don't see it) unless it sails
 * near an enemy warship, port or airport, or has just fired. On its own it:
 * - torpedoes enemy carriers (two submarines sink one), warships and landing
 *   craft within TORPEDO_RANGE, across open water;
 * - stalks carriers and landing craft near its station;
 * - dives away from the warship that spotted it rather than duel it (a
 *   warship's sonar and guns beat it), unless a carrier is in its sights.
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
  /** Where the warship that spotted it was, while it slips away. */
  private evadeFrom: TileRef | null = null;
  private evadeUntil = 0;
  private cruise: Cruise;

  constructor(
    private input: (UnitParams<UnitType.Submarine> & OwnerComp) | Unit,
  ) {}

  init(mg: Game, ticks: number): void {
    this.mg = mg;
    this.pathfinder = new WaterPathFinder(mg);
    if (isUnit(this.input)) {
      this.sub = this.input;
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
      sub.setTargetable(isSubmarineSpotted(this.mg, sub.tile(), sub));
    }

    if (ticks >= this.torpedoReadyAt && ticks % HUNT_INTERVAL === 0) {
      this.maybeFireTorpedo(sub, ticks);
    }
    if (ticks % SUBMARINE_TICKS_PER_TILE !== 0) return;
    // SovNation: caught in the ice, its torpedoes still run.
    if (this.mg.isIcebound(sub.tile())) return;

    // Spotted by a warship: dive away rather than duel it, and keep going
    // until well clear (not back and forth on the edge of its sonar).
    const hunter = this.nearestHostileWarship(sub);
    if (hunter !== null && !this.carrierInSights(sub)) {
      this.evadeFrom = hunter.tile();
      this.evadeUntil = ticks + EVADE_TICKS;
    }
    if (
      this.evadeFrom !== null &&
      ticks < this.evadeUntil &&
      this.mg.euclideanDistSquared(sub.tile(), this.evadeFrom) <
        EVADE_CLEARANCE * EVADE_CLEARANCE
    ) {
      this.prey = null;
      const away = this.stepAwayFrom(sub.tile(), this.evadeFrom);
      // Cornered in a bay, it lies still: sailing back to its station would
      // take it to the warship, then away again, and so on.
      if (away !== null) sub.move(away);
      return;
    } else {
      this.evadeFrom = null;
    }

    if (ticks % (HUNT_INTERVAL * SUBMARINE_TICKS_PER_TILE) === 0) {
      this.prey = this.findPrey(sub);
    }
    if (this.prey !== null && !this.validPrey(sub, this.prey)) {
      this.prey = null;
    }
    if (this.prey !== null) {
      const d2 = this.mg.euclideanDistSquared(sub.tile(), this.prey.tile());
      // Close enough to fire: hold still, it's quieter.
      if (
        d2 <= (TORPEDO_RANGE - 4) * (TORPEDO_RANGE - 4) &&
        hasWaterLineOfSight(this.mg, sub.tile(), this.prey.tile())
      ) {
        return;
      }
      const step = this.stalk(sub.tile(), this.prey.tile(), ticks);
      if (step !== null) {
        sub.move(step);
        return;
      }
    }

    keepStationAfloat(this.mg, sub);
    const station = sub.warshipState().patrolTile;
    if (station === undefined) return;
    const dst = winterStation(this.mg, sub.tile(), station);
    if (dst === sub.tile()) {
      this.cruise.slow();
      return;
    }
    let at = sub.tile();
    const tiles = this.cruise.tiles(this.mg.manhattanDist(at, dst));
    for (let i = 0; i < tiles; i++) {
      // Unseen or not, it keeps clear of the guns of foreign coasts.
      const result = this.pathfinder.next(at, dst, undefined, sub.owner());
      if (result.status === PathStatus.NOT_FOUND) {
        sub.updateWarshipState({ patrolTile: sub.tile() });
      }
      if (result.status !== PathStatus.NEXT) break;
      if (i > 0 && this.mg.isSolidIce(result.node)) break;
      at = result.node;
    }
    if (at !== sub.tile()) sub.move(at);
  }

  private hostile(sub: Unit, unit: Unit): boolean {
    return (
      unit.isActive() &&
      !sameSide(unit.owner(), sub.owner()) &&
      sub.owner().canAttackPlayer(unit.owner(), true)
    );
  }

  /**
   * Torpedoes the best target in range across open water: carriers first,
   * then the most damaged warship, then landing craft. Firing gives it away
   * for a moment.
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
      if (
        unit.type() === UnitType.Warship &&
        unit.warshipState().state === "docked"
      ) {
        continue;
      }
      if (!hasWaterLineOfSight(this.mg, sub.tile(), unit.tile())) continue;
      const rank =
        unit.type() === UnitType.AircraftCarrier
          ? 0
          : unit.type() === UnitType.Warship
            ? 1
            : 2;
      const key = [
        rank,
        unit.hasHealth() ? unit.health() : 0,
        distSquared,
        unit.id(),
      ];
      if (bestKey === null || lexLess(key, bestKey)) {
        best = unit;
        bestKey = key;
      }
    }
    if (best === null) return;
    this.mg.addExecution(
      new ShellExecution(sub.tile(), sub.owner(), sub, best, TORPEDO_DAMAGE),
    );
    this.torpedoReadyAt = ticks + TORPEDO_RELOAD_TICKS;
    this.revealedUntil = ticks + TORPEDO_REVEAL_TICKS;
    sub.setTargetable(true);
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

  /** The nearest hostile warship that has it on sonar, or null. */
  private nearestHostileWarship(sub: Unit): Unit | null {
    let best: Unit | null = null;
    let bestD = Infinity;
    for (const { unit, distSquared } of this.mg.nearbyUnits(
      sub.tile(),
      SUBMARINE_DETECTION_RANGE,
      UnitType.Warship,
    )) {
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

  /** Carriers, then landing craft, near it and near its station. */
  private findPrey(sub: Unit): Unit | null {
    let best: Unit | null = null;
    let bestKey: number[] | null = null;
    for (const { unit, distSquared } of this.mg.nearbyUnits(
      sub.tile(),
      SUBMARINE_HUNT_RANGE,
      [UnitType.AircraftCarrier, UnitType.TransportShip],
    )) {
      if (!this.validPrey(sub, unit)) continue;
      const key = [
        unit.type() === UnitType.AircraftCarrier ? 0 : 1,
        distSquared,
        unit.id(),
      ];
      if (bestKey === null || lexLess(key, bestKey)) {
        best = unit;
        bestKey = key;
      }
    }
    return best;
  }

  private validPrey(sub: Unit, prey: Unit): boolean {
    if (!this.hostile(sub, prey)) return false;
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
      ...cruiseState(this.cruise),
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
    if (s.sub !== null) {
      this.sub = r.unit(s.sub);
      this.input = this.sub;
      this.cruise = new Cruise(r.game, this.sub).restore(s.cruise);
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

/** True when an enemy warship, port or airport is close to `tile`. */
export function isSubmarineSpotted(
  mg: Game,
  tile: TileRef,
  sub: Unit,
): boolean {
  const owner = sub.owner();
  return mg.anyUnitNearby(
    tile,
    SUBMARINE_DETECTION_RANGE,
    DETECTORS,
    (u) =>
      u.isActive() &&
      u.owner() !== owner &&
      !u.owner().isPeacefulWith(owner) &&
      !u.isUnderConstruction(),
  );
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
});
type SubmarineState = z.infer<typeof SubmarineStateSchema>;

export const SubmarineSnapshot = execSnapshotType({
  name: "Submarine",
  version: 1,
  schema: SubmarineStateSchema,
  cls: () => SubmarineExecution,
});
