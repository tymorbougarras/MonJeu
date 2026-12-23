import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  MessageType,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { isCarrierInService } from "@sovnation/engine-lib/game/Airlift";
import {
  CARRIER_PORT_REPAIR_PER_TICK,
  CARRIER_READY_HEALTH,
  CARRIER_REPAIR_PER_TICK,
  CARRIER_REPAIR_RANGE,
  CARRIER_SEA_REPAIR_PER_TICK,
  CARRIER_SERVICE_HEALTH,
} from "@sovnation/engine-lib/game/Balance";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import {
  zFinite,
  zInt,
  zRef,
  zTile,
} from "@sovnation/engine-lib/snapshot/SnapshotType";
import { findMinimumBy } from "@sovnation/engine-lib/Util";
import { z } from "zod";
import { underCoastalGuns } from "../../game/CoastalToll";
import {
  Execution,
  Game,
  isUnit,
  OwnerComp,
  Unit,
  UnitParams,
} from "../../game/Game";
import { isGrounded } from "../../game/influence/Embargo";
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
import { Cruise, CruiseStateSchema, cruiseState } from "../utils/Cruise";
import { engages, sameSide } from "../utils/NavalCombat";
import { keepStationAfloat, launchTile } from "../utils/NavalFormation";
import { GUNS_MARGIN, roadsteadOff, waterClearOf } from "../utils/Seamanship";
import { stormStation, weighStorms } from "../utils/Storms";
import { breakTheWay, CARRIER_ICE_RADIUS, cutOffByIce } from "../utils/Winter";
import {
  CARRIER_AIR_ZONE,
  CARRIER_FIGHTERS,
  FIGHTER_RESPAWN_TICKS,
} from "./AirRules";
import { FighterJetExecution } from "./FighterJetExecution";

/** Hostile warships within this range count as a threat to the carrier. */
export const CARRIER_THREAT_RANGE = 100;
/** Its own warships within this range count as its escort. */
export const CARRIER_ESCORT_RANGE = 40;
/** It withdraws when hostile warships outnumber its escort by this many. */
export const CARRIER_OUTGUNNED_MARGIN = 8;
/** It goes back on station after this long without a threat (ticks). */
const CARRIER_CALM_TICKS = 100;
/** After an order from its owner, it obeys this long before withdrawing. */
const CARRIER_ORDER_GRACE_TICKS = 150;
const THREAT_CHECK_INTERVAL = 10;
/** How far off its port a carrier lies: open water, never ashore. */
const ROADSTEAD_RADIUS = 9;
/**
 * Sent somewhere by a person while out of service, it goes and stays, and
 * only makes for port after losing this much more of its hull.
 */
const ORDER_HULL_MARGIN = 0.15;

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
 * It also opens the way across the oceans (engine-lib/game/Continents.ts).
 * SovNation: the ice of the winter opens before it, and stays open behind it
 * for the boats that follow (utils/Winter.ts).
 * Its weak spot is below the waves: it only sees a submarine that fires. Left
 * alone against a great fleet, it withdraws toward its nearest port, then
 * returns to its station once the sea is calm. Below half its hull it is out
 * of service: no air zone, no landing, no airlift, until it is repaired.
 */
export class AircraftCarrierExecution implements Execution {
  private active = true;
  private mg: Game;
  private carrier: Unit | null = null;
  private pathfinder: WaterPathFinder;
  private lastFighterLaunch = -FIGHTER_RESPAWN_TICKS;
  /** The water off the port it withdraws to, or null on station. */
  private refuge: TileRef | null = null;
  private lastThreat = -CARRIER_CALM_TICKS;
  private lastOrder = -CARRIER_ORDER_GRACE_TICKS;
  private lastStation: TileRef | null = null;
  /** Its hull (0..1) when a person last gave it an order, until repaired. */
  private orderedHull: number | null = null;
  /** The last order it has taken note of (Unit.orderedAt). */
  private seenOrder = -Infinity;
  private cruise: Cruise;
  /** People told it is off their coast (small ids). */
  private warned: number[] = [];

  constructor(
    private input: (UnitParams<UnitType.AircraftCarrier> & OwnerComp) | Unit,
  ) {}

  init(mg: Game, ticks: number): void {
    this.mg = mg;
    this.pathfinder = new WaterPathFinder(mg);
    if (isUnit(this.input)) {
      this.carrier = this.input;
      this.lastStation = this.carrier.warshipState().patrolTile ?? null;
      this.seenOrder = this.carrier.orderedAt();
      this.cruise = new Cruise(mg, this.carrier);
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
    this.cruise = new Cruise(mg, this.carrier);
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
    this.checkService(carrier);
    this.lastFighterLaunch = staffFighters(
      this.mg,
      carrier,
      CARRIER_FIGHTERS,
      this.lastFighterLaunch,
    );

    const sent = carrier.warshipState().patrolTile ?? null;
    const moved = keepStationAfloat(this.mg, carrier);
    const station = carrier.warshipState().patrolTile ?? null;
    if (moved && sent === this.lastStation) this.lastStation = station;
    // Sent again where it was going, or where it fled from, it goes.
    const orderedAt = carrier.orderedAt();
    const isSentAgain =
      carrier.owner().type() === PlayerType.Human &&
      orderedAt !== this.seenOrder;
    this.seenOrder = orderedAt;
    if (station !== this.lastStation || isSentAgain) {
      // A new order from its owner: obey it first.
      this.lastStation = station;
      this.lastOrder = ticks;
      this.refuge = null;
      if (carrier.owner().type() === PlayerType.Human) {
        this.orderedHull = carrier.health() / carrier.maxHealth();
      }
    }
    // SovNation: an embargo and no oil: it lies off its nearest port, or
    // where it is, until it is over (checkThreat then lets it go again).
    const grounded = isGrounded(this.mg, carrier.owner());
    if (ticks % THREAT_CHECK_INTERVAL === 0) {
      if (grounded) this.refuge ??= this.nearestRoadstead(carrier);
      else this.checkThreat(carrier, ticks);
      this.warnCoasts(carrier);
      // SovNation: at anchor in a sea that freezes, it keeps its basin open.
      if (this.mg.isSolidIce(carrier.tile())) {
        this.mg.breakIce(carrier.tile(), CARRIER_ICE_RADIUS, carrier.type());
      }
    }
    if (grounded && this.refuge === null) return;

    const sea = this.mg.sea();
    const here = sea.pilotOf(carrier);
    const dst =
      this.refuge ??
      (station === null ? null : stormStation(this.mg, carrier, station));
    // SovNation: aground in a dry river, it waits for the water.
    if (dst === null || dst === here || this.mg.isDryBed(carrier.tile())) {
      this.cruise.slow();
      return;
    }
    const isBound = dst === station;
    const company = isBound ? this.cruise.inCompany() : null;
    if (company !== null) {
      sea.sail(carrier, company.tile, { passage: true, guide: company.guide });
      return;
    }
    if (!sea.isClose(carrier)) return;
    // SovNation: round a storm, or no further until it has passed.
    weighStorms(this.mg, carrier, this.pathfinder, here, dst, {
      pace: this.cruise.speed(),
      ordered: isBound && carrier.owner().type() === PlayerType.Human,
    });
    const tiles = this.cruise.tiles(this.mg.manhattanDist(here, dst));
    let at = here;
    for (let i = 0; i < tiles; i++) {
      const next = this.nextTile(carrier, at, dst, i > 0);
      if (next === null) break;
      at = next;
    }
    sea.sail(carrier, at, { passage: isBound });
  }

  /**
   * One tile further on its way, or null where it stops. The ice doesn't stop
   * it, but holds it to a tile at a time.
   */
  private nextTile(
    carrier: Unit,
    here: TileRef,
    dst: TileRef,
    onlyOpen: boolean,
  ): TileRef | null {
    // SovNation: it keeps clear of the guns of foreign coasts, where the way
    // round is short.
    const result = this.pathfinder.next(
      here,
      dst,
      undefined,
      carrier.owner(),
      1,
    );
    if (result.status === PathStatus.NEXT) {
      if (onlyOpen && this.mg.isSolidIce(result.node)) return null;
      breakTheWay(
        this.mg,
        here,
        result.node,
        CARRIER_ICE_RADIUS,
        carrier.type(),
      );
      return result.node;
    }
    if (result.status === PathStatus.COMPLETE) return result.node;
    if (result.status === PathStatus.NOT_FOUND) {
      if (this.refuge !== null) {
        this.refuge = null;
      } else {
        // Unreachable: stay put.
        carrier.updateWarshipState({ patrolTile: carrier.tile() });
        this.lastStation = carrier.tile();
      }
    }
    return null;
  }

  /**
   * The floating dock: its own warships around it mend, and so does the
   * carrier near one of its ports. A doomed side repairs nothing.
   */
  private repair(carrier: Unit) {
    const owner = carrier.owner();
    if (owner.inDoomsdayClock()) return;
    if (carrier.health() < carrier.maxHealth()) {
      if (this.isNearPort(carrier)) {
        carrier.modifyHealth(CARRIER_PORT_REPAIR_PER_TICK);
      } else if (!isCarrierInService(carrier)) {
        carrier.modifyHealth(CARRIER_SEA_REPAIR_PER_TICK);
      }
    }
    if (!isCarrierInService(carrier)) return;
    for (const { unit } of this.mg.nearbyUnits(
      carrier.tile(),
      CARRIER_REPAIR_RANGE,
      [UnitType.Warship, UnitType.Submarine],
    )) {
      if (unit.owner() !== owner || !unit.isActive()) continue;
      if (unit.health() < unit.maxHealth()) {
        unit.modifyHealth(CARRIER_REPAIR_PER_TICK);
      }
    }
  }

  private isNearPort(carrier: Unit): boolean {
    const range = this.mg.config().warshipPassiveHealingRange();
    return carrier
      .owner()
      .units(UnitType.Port)
      .some(
        (p) =>
          !p.isUnderConstruction() &&
          this.mg.euclideanDistSquared(p.tile(), carrier.tile()) <=
            range * range,
      );
  }

  /**
   * Badly hit, it goes out of service ("retreating"): its zone closes and it
   * makes for its nearest port until its hull is sound again.
   */
  private checkService(carrier: Unit) {
    const working = carrier.warshipState().state === "patrolling";
    const hull = carrier.health() / carrier.maxHealth();
    if (working && hull < CARRIER_SERVICE_HEALTH) {
      carrier.updateWarshipState({ state: "retreating" });
      this.mg.displayMessage(
        "events_display.carrier_out_of_service",
        MessageType.UNIT_DESTROYED,
        carrier.owner().id(),
        undefined,
        undefined,
        carrier.id(),
      );
    } else if (!working && hull >= CARRIER_READY_HEALTH) {
      carrier.updateWarshipState({ state: "patrolling" });
      this.refuge = null;
      this.orderedHull = null;
      this.mg.displayMessage(
        "events_display.carrier_back_in_service",
        MessageType.CAPTURED_ENEMY_UNIT,
        carrier.owner().id(),
        undefined,
        undefined,
        carrier.id(),
      );
    }
  }

  /** Withdraws when hostile warships outnumber its escort; returns when calm. */
  private checkThreat(carrier: Unit, ticks: number) {
    const owner = carrier.owner();
    if (!isCarrierInService(carrier)) {
      const hull = carrier.health() / carrier.maxHealth();
      const held =
        this.orderedHull !== null &&
        hull >= this.orderedHull - ORDER_HULL_MARGIN;
      if (!held && ticks - this.lastOrder >= CARRIER_ORDER_GRACE_TICKS) {
        this.refuge = this.nearestRoadstead(carrier);
        this.giveUpBarredStation(carrier);
      }
      return;
    }
    let hostile = 0;
    for (const { unit } of this.mg.nearbyUnits(
      carrier.tile(),
      CARRIER_THREAT_RANGE,
      UnitType.Warship,
    )) {
      if (!unit.isActive() || unit.warshipState().state === "docked") continue;
      if (engages(this.mg, owner, unit)) hostile++;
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
        this.refuge = this.nearestRoadstead(carrier);
      }
    } else if (
      this.refuge !== null &&
      ticks - this.lastThreat >= CARRIER_CALM_TICKS
    ) {
      this.refuge = null;
    }
  }

  /**
   * Badly hit on a station under the guns of a coast, once mended it lies in
   * the closest water that they don't reach, like a warship.
   */
  private giveUpBarredStation(carrier: Unit) {
    const owner = carrier.owner();
    const station = carrier.warshipState().patrolTile;
    if (
      this.refuge === null ||
      station === undefined ||
      station === this.refuge ||
      !underCoastalGuns(this.mg, owner, station) ||
      underCoastalGuns(this.mg, owner, this.refuge)
    ) {
      return;
    }
    const { mg } = this;
    const post =
      waterClearOf(mg, station, mg.getWaterComponent(carrier.tile()), (tile) =>
        underCoastalGuns(mg, owner, tile, GUNS_MARGIN),
      ) ?? this.refuge;
    carrier.updateWarshipState({ patrolTile: post });
    this.lastStation = post;
    this.mg.displayMessage(
      "events_display.carrier_driven_back",
      MessageType.UNIT_DESTROYED,
      owner.id(),
      undefined,
      undefined,
      carrier.id(),
    );
  }

  /** Tells people, once per visit, that it can reach their coast. */
  private warnCoasts(carrier: Unit) {
    const owner = carrier.owner();
    const working = isCarrierInService(carrier);
    for (const p of this.mg.players()) {
      if (p.type() !== PlayerType.Human || sameSide(p, owner)) continue;
      const known = this.warned.includes(p.smallID());
      // Told once, then again only after it has clearly gone.
      const reach = CARRIER_AIR_ZONE + (known ? 30 : 0);
      let near = false;
      if (working && owner.canAttackPlayer(p, true)) {
        for (const tile of p.borderTiles()) {
          if (
            this.mg.euclideanDistSquared(tile, carrier.tile()) <=
            reach * reach
          ) {
            near = true;
            break;
          }
        }
      }
      if (near && !known) {
        this.warned.push(p.smallID());
        this.mg.displayMessage(
          "events_display.enemy_carrier_near",
          MessageType.NAVAL_INVASION_INBOUND,
          p.id(),
          undefined,
          { name: owner.displayName() },
          carrier.id(),
          owner.id(),
        );
      } else if (!near && known) {
        this.warned = this.warned.filter((id) => id !== p.smallID());
      }
    }
  }

  private nearestRoadstead(carrier: Unit): TileRef | null {
    const here = carrier.tile();
    const sea = this.mg.getWaterComponent(here);
    const owner = carrier.owner();
    const open = (p: Unit) =>
      sea !== null && this.mg.hasWaterComponent(p.tile(), sea);
    const ports = owner
      .units(UnitType.Port)
      .filter(
        (p) =>
          p.isActive() &&
          !p.isUnderConstruction() &&
          (open(p) || cutOffByIce(this.mg, here, p.tile())),
      );
    const distance = (p: Unit) =>
      this.mg.euclideanDistSquared(p.tile(), carrier.tile());
    // Off a port that enemy batteries can't reach, if there is one.
    const port =
      findMinimumBy(
        ports,
        distance,
        (p) => !underCoastalGuns(this.mg, owner, p.tile(), ROADSTEAD_RADIUS),
      ) ?? findMinimumBy(ports, distance);
    return port === null
      ? null
      : roadsteadOff(
          this.mg,
          port.tile(),
          open(port) ? sea : null,
          ROADSTEAD_RADIUS,
        );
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
      warned: [...this.warned],
      ...(this.orderedHull === null ? {} : { orderedHull: this.orderedHull }),
      ...(Number.isFinite(this.seenOrder) ? { seenOrder: this.seenOrder } : {}),
      ...cruiseState(this.cruise, w),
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
    this.warned = s.warned ?? [];
    this.orderedHull = s.orderedHull ?? null;
    this.seenOrder = s.seenOrder ?? -Infinity;
    if (s.carrier !== null) {
      this.carrier = r.unit(s.carrier);
      this.cruise = new Cruise(r.game, this.carrier).restore(s.cruise, r);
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
  warned: z.array(zInt()).optional(),
  // Absent when no order holds it.
  orderedHull: zFinite().optional(),
  seenOrder: zInt().optional(),
  cruise: CruiseStateSchema.optional(),
});
type CarrierState = z.infer<typeof CarrierStateSchema>;

export const AircraftCarrierSnapshot = execSnapshotType({
  name: "AircraftCarrier",
  version: 1,
  schema: CarrierStateSchema,
  cls: () => AircraftCarrierExecution,
});
