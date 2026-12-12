import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import {
  CARRIER_PORT_REPAIR_PER_TICK,
  CARRIER_REPAIR_PER_TICK,
  CARRIER_REPAIR_RANGE,
} from "@sovnation/engine-lib/game/Balance";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { zInt, zRef, zTile } from "@sovnation/engine-lib/snapshot/SnapshotType";
import { findMinimumBy } from "@sovnation/engine-lib/Util";
import { z } from "zod";
import {
  Execution,
  Game,
  isUnit,
  OwnerComp,
  Unit,
  UnitParams,
} from "../../game/Game";
import { WaterPathFinder } from "../../pathfinding/PathFinder";
import { PathStatus } from "../../pathfinding/types";
import { execSnapshotType } from "../../snapshot/ExecutionSnapshot";
import {
  restoreWaterPathFinder,
  WaterPathFinderSchema,
  waterPathFinderState,
} from "../../snapshot/PathfinderSnapshots";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../../snapshot/SnapshotContext";
import { sameSide } from "../utils/NavalCombat";
import { launchTile } from "../utils/NavalFormation";
import {
  CARRIER_FIGHTERS,
  CARRIER_TICKS_PER_TILE,
  FIGHTER_RESPAWN_TICKS,
} from "./AirRules";
import { FighterJetExecution } from "./FighterJetExecution";

/** Hostile warships within this range count as a threat to the carrier. */
export const CARRIER_THREAT_RANGE = 100;
/** Its own warships within this range count as its escort. */
export const CARRIER_ESCORT_RANGE = 40;
/** It withdraws when hostile warships outnumber its escort by this many. */
export const CARRIER_OUTGUNNED_MARGIN = 3;
/** It goes back on station after this long without a threat (ticks). */
const CARRIER_CALM_TICKS = 100;
/** After an order from its owner, it obeys this long before withdrawing. */
const CARRIER_ORDER_GRACE_TICKS = 150;
const THREAT_CHECK_INTERVAL = 10;

/** Fighters currently based on `base`. */
export function fightersOf(base: Unit): number {
  let n = 0;
  for (const jet of base.owner().units(UnitType.FighterJet)) {
    if (jet.isActive() && jet.targetUnit() === base) n++;
  }
  return n;
}

/**
 * Keeps `carrier` staffed with `wanted` fighters, one launch per
 * FIGHTER_RESPAWN_TICKS. Returns the tick of the last launch.
 */
export function staffFighters(
  mg: Game,
  carrier: Unit,
  wanted: number,
  lastLaunch: number,
): number {
  if (mg.ticks() - lastLaunch < FIGHTER_RESPAWN_TICKS) return lastLaunch;
  if (fightersOf(carrier) >= wanted) return lastLaunch;
  mg.addExecution(new FighterJetExecution(carrier.owner(), carrier));
  return mg.ticks();
}

/**
 * An aircraft carrier: a huge, slow, gunless ship built at a port and sent
 * where you click, like a warship. It is the sea's apex predator through
 * its air wing (see FighterJetExecution): CARRIER_FIGHTERS fighters that
 * bomb enemy ships farther than guns reach and shoot down planes that come
 * near. Even when idle it works for its side:
 * - it repairs its own warships around it (a floating dock);
 * - its own and its allies' trade ships near it can't be captured;
 * - it is an air base for airlifts.
 * Its weak spot is below the waves: it can't see submarines. Left alone
 * against a fleet, it withdraws toward its nearest port, then returns to
 * its station once the sea is calm.
 */
export class AircraftCarrierExecution implements Execution {
  private active = true;
  private mg: Game;
  private carrier: Unit | null = null;
  private pathfinder: WaterPathFinder;
  private lastFighterLaunch = -FIGHTER_RESPAWN_TICKS;
  /** The port tile it withdraws to while outgunned, or null on station. */
  private refuge: TileRef | null = null;
  private lastThreat = -CARRIER_CALM_TICKS;
  private lastOrder = -CARRIER_ORDER_GRACE_TICKS;
  private lastStation: TileRef | null = null;

  constructor(
    private input: (UnitParams<UnitType.AircraftCarrier> & OwnerComp) | Unit,
  ) {}

  init(mg: Game, ticks: number): void {
    this.mg = mg;
    this.pathfinder = new WaterPathFinder(mg);
    if (isUnit(this.input)) {
      this.carrier = this.input;
      this.lastStation = this.carrier.warshipState().patrolTile ?? null;
      return;
    }
    const owner = this.input.owner;
    const spawn = owner.canBuild(
      UnitType.AircraftCarrier,
      this.input.patrolTile,
    );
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
    const station = this.input.patrolTile;
    this.carrier = owner.buildUnit(UnitType.AircraftCarrier, start, {
      patrolTile: station,
    });
    this.input = this.carrier;
    this.lastStation = station;
  }

  tick(ticks: number): void {
    const carrier = this.carrier;
    if (carrier === null || !carrier.isActive()) {
      this.active = false;
      return;
    }
    if (carrier.health() <= 0) {
      carrier.delete();
      this.active = false;
      return;
    }
    this.repair(carrier);
    this.lastFighterLaunch = staffFighters(
      this.mg,
      carrier,
      CARRIER_FIGHTERS,
      this.lastFighterLaunch,
    );

    const station = carrier.warshipState().patrolTile ?? null;
    if (station !== this.lastStation) {
      // A new order from its owner: obey it first.
      this.lastStation = station;
      this.lastOrder = ticks;
      this.refuge = null;
    }
    if (ticks % THREAT_CHECK_INTERVAL === 0) this.checkThreat(carrier, ticks);

    if (ticks % CARRIER_TICKS_PER_TILE !== 0) return;
    const dst = this.refuge ?? station;
    if (dst === null || dst === carrier.tile()) return;
    const result = this.pathfinder.next(carrier.tile(), dst);
    if (result.status === PathStatus.NEXT) {
      carrier.move(result.node);
    } else if (result.status === PathStatus.COMPLETE) {
      if (result.node !== carrier.tile()) carrier.move(result.node);
    } else if (result.status === PathStatus.NOT_FOUND) {
      if (this.refuge !== null) {
        this.refuge = null;
      } else {
        // Unreachable: stay put.
        carrier.updateWarshipState({ patrolTile: carrier.tile() });
        this.lastStation = carrier.tile();
      }
    }
  }

  /**
   * The floating dock: its own warships around it mend, and so does the
   * carrier near one of its ports. A doomed side repairs nothing.
   */
  private repair(carrier: Unit) {
    const owner = carrier.owner();
    if (owner.inDoomsdayClock()) return;
    for (const { unit } of this.mg.nearbyUnits(
      carrier.tile(),
      CARRIER_REPAIR_RANGE,
      UnitType.Warship,
    )) {
      if (unit.owner() !== owner || !unit.isActive()) continue;
      if (unit.health() < unit.maxHealth()) {
        unit.modifyHealth(CARRIER_REPAIR_PER_TICK);
      }
    }
    if (carrier.health() >= carrier.maxHealth()) return;
    const range = this.mg.config().warshipPassiveHealingRange();
    const nearPort = owner
      .units(UnitType.Port)
      .some(
        (p) =>
          this.mg.euclideanDistSquared(p.tile(), carrier.tile()) <=
          range * range,
      );
    if (nearPort) carrier.modifyHealth(CARRIER_PORT_REPAIR_PER_TICK);
  }

  /** Withdraws when hostile warships outnumber its escort; returns when calm. */
  private checkThreat(carrier: Unit, ticks: number) {
    const owner = carrier.owner();
    let hostile = 0;
    for (const { unit } of this.mg.nearbyUnits(
      carrier.tile(),
      CARRIER_THREAT_RANGE,
      UnitType.Warship,
    )) {
      if (!unit.isActive() || sameSide(unit.owner(), owner)) continue;
      if (unit.warshipState().state === "docked") continue;
      if (!owner.canAttackPlayer(unit.owner(), true)) continue;
      hostile++;
    }
    let escort = 0;
    if (hostile > 0) {
      for (const { unit } of this.mg.nearbyUnits(
        carrier.tile(),
        CARRIER_ESCORT_RANGE,
        UnitType.Warship,
      )) {
        if (unit.isActive() && sameSide(unit.owner(), owner)) escort++;
      }
    }
    const outgunned =
      hostile > 0 && hostile >= escort + CARRIER_OUTGUNNED_MARGIN;
    if (outgunned) {
      this.lastThreat = ticks;
      if (
        this.refuge === null &&
        ticks - this.lastOrder >= CARRIER_ORDER_GRACE_TICKS
      ) {
        this.refuge = this.nearestPort(carrier);
      }
    } else if (
      this.refuge !== null &&
      ticks - this.lastThreat >= CARRIER_CALM_TICKS
    ) {
      this.refuge = null;
    }
  }

  private nearestPort(carrier: Unit): TileRef | null {
    const component = this.mg.getWaterComponent(carrier.tile());
    if (component === null) return null;
    const port = findMinimumBy(
      carrier.owner().units(UnitType.Port),
      (p) => this.mg.euclideanDistSquared(p.tile(), carrier.tile()),
      (p) =>
        p.isActive() &&
        !p.isUnderConstruction() &&
        this.mg.hasWaterComponent(p.tile(), component),
    );
    return port?.tile() ?? null;
  }

  /** Whether it is withdrawing from a stronger fleet (for tests and AI). */
  isWithdrawing(): boolean {
    return this.refuge !== null;
  }

  isActive(): boolean {
    return this.active;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    const ai = {
      refuge: this.refuge,
      lastThreat: this.lastThreat,
      lastOrder: this.lastOrder,
      lastStation: this.lastStation,
    };
    if (!isUnit(this.input) && this.carrier === null) {
      // Never initialized: nothing to restore but the order itself.
      return AircraftCarrierSnapshot.write({
        active: this.active,
        carrier: null,
        pathfinder: null,
        owner: w.player(this.input.owner),
        patrolTile: this.input.patrolTile,
        lastFighterLaunch: this.lastFighterLaunch,
        ...ai,
      });
    }
    const carrier = this.carrier ?? (this.input as Unit);
    return AircraftCarrierSnapshot.write({
      active: this.active,
      carrier: w.unit(carrier),
      pathfinder: waterPathFinderState(this.pathfinder),
      owner: w.player(carrier.owner()),
      patrolTile: carrier.tile(),
      lastFighterLaunch: this.lastFighterLaunch,
      ...ai,
    });
  }

  restoreSnapshot(s: CarrierState, r: SnapshotReader): void {
    this.active = s.active;
    this.lastFighterLaunch = s.lastFighterLaunch;
    this.refuge = s.refuge ?? null;
    this.lastThreat = s.lastThreat ?? -CARRIER_CALM_TICKS;
    this.lastOrder = s.lastOrder ?? -CARRIER_ORDER_GRACE_TICKS;
    this.lastStation = s.lastStation ?? null;
    if (s.carrier !== null) {
      this.carrier = r.unit(s.carrier);
      this.input = this.carrier;
      this.mg = r.game;
      this.pathfinder =
        s.pathfinder !== null
          ? restoreWaterPathFinder(r.game, s.pathfinder)
          : new WaterPathFinder(r.game);
    } else {
      this.carrier = null;
      this.input = { owner: r.player(s.owner), patrolTile: s.patrolTile };
    }
  }
}

const CarrierStateSchema = z.object({
  active: z.boolean(),
  carrier: zRef().nullable(),
  pathfinder: WaterPathFinderSchema.nullable(),
  owner: zInt(),
  patrolTile: zInt(),
  lastFighterLaunch: zInt(),
  // Absent in snapshots from before carriers withdrew.
  refuge: zTile().nullable().optional(),
  lastThreat: zInt().optional(),
  lastOrder: zInt().optional(),
  lastStation: zTile().nullable().optional(),
});
type CarrierState = z.infer<typeof CarrierStateSchema>;

export const AircraftCarrierSnapshot = execSnapshotType({
  name: "AircraftCarrier",
  version: 1,
  schema: CarrierStateSchema,
  cls: () => AircraftCarrierExecution,
});
