import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  MessageType,
  PlayerType,
  TerraNullius,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { renderTroops } from "@sovnation/engine-lib/Format";
import { isCarrierInService } from "@sovnation/engine-lib/game/Airlift";
import { COASTAL_WALL_LANDING_LOSS } from "@sovnation/engine-lib/game/CoastalBattery";
import { canLandOn } from "@sovnation/engine-lib/game/Continents";
import { mostBoats } from "@sovnation/engine-lib/game/Islets";
import { MotionPlanRecord } from "@sovnation/engine-lib/game/MotionPlans";
import { BARGE_WAIT_RANGE } from "@sovnation/engine-lib/game/SeaRules";
import { LANDING_RADIUS } from "@sovnation/engine-lib/game/StrikeRules";
import { WORLD_EVENTS } from "@sovnation/engine-lib/game/WorldEvents";
import {
  zFinite,
  zInt,
  zPlayerRef,
  zRef,
  zTile,
} from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { type ArmyField, armyField, returnTroopsAt } from "../game/ArmyField";
import { Execution, Game, Player, Unit } from "../game/Game";
import {
  boatsLeftFor,
  launchShore,
  targetTransportTile,
} from "../game/TransportShipUtils";
import { worldEvents } from "../game/WorldEventState";
import { WaterPathFinder } from "../pathfinding/PathFinder";
import { SpatialQuery } from "../pathfinding/spatial/SpatialQuery";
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
import { AttackExecution } from "./AttackExecution";
import { seizeZone } from "./Bridgehead";
import { isWalledCoast } from "./CoastalBatteryExecution";
import { weighStorms } from "./utils/Storms";
import { homeBehindIce } from "./utils/Winter";

const malusForRetreat = 25;

/** Longest a landing's boat waits offshore for its carrier (ticks, 1 min). */
const LANDING_WAIT_TICKS = 600;
/** Share of a landing's troops that digs in on the beach. */
const LANDING_HOLD = 0.35;

/** Cells around the coast whose troops board a boat at once. */
export const BOARD_RADIUS = 2;
/** With this share of them there, a boat leaves without the others. */
const MOST_ABOARD = 0.9;
/** Tiles around the soldiers within which their boat finds a shore. */
const SHORE_REACH = 48;

export class TransportShipExecution implements Execution {
  private active = true;

  // TODO: make this configurable
  private ticksPerMove = 1;
  private lastMove: number;

  private mg: Game;
  private target: Player | TerraNullius;
  private pathFinder: WaterPathFinder;

  private dst: TileRef | null;
  private src: TileRef | null;
  private retreatDst: TileRef | false | null = null;
  private boat: Unit;
  private motionPlanId = 1;
  private motionPlanDst: TileRef | null = null;

  private originalOwner: Player;

  /** SovNation: nobody left to fight on arrival, so everyone sails home. */
  private turnedBack = false;
  /** Ticks a landing's boat has waited offshore for its carrier. */
  private waited = 0;

  constructor(
    private attacker: Player,
    private ref: TileRef,
    private troops: number,
    /** The troops already walked to the coast for it (see orderEmbark). */
    private fromField = false,
    /** Where they stand (a tile of that coast), for a transfer's start. */
    private from: TileRef | null = null,
    /**
     * One of a landing's boats (LandingExecution): it takes the troops
     * mustered around `from`, waits offshore for its carrier rather than turn
     * back, and seizes a stretch of the beach instead of one tile.
     */
    private landing = false,
    /** It waited for its soldiers: it had its place among the boats then. */
    private ordered = false,
    /** The mission of the fleet that opens its way (FleetExecution): it waits
     *  for it out of the guns' reach, and goes home when it gives up. */
    private convoy: number | null = null,
  ) {
    this.originalOwner = this.attacker;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  init(mg: Game, ticks: number) {
    if (!mg.isValidRef(this.ref)) {
      console.warn(`TransportShipExecution: ref ${this.ref} not valid`);
      this.active = false;
      return;
    }

    this.lastMove = ticks;
    this.mg = mg;
    this.target = mg.owner(this.ref);
    const stagger = mg.nextShipStagger("transportShip");
    this.pathFinder = new WaterPathFinder(mg, stagger);

    this.dst = targetTransportTile(this.mg, this.attacker, this.ref);
    const landing = this.dst ?? this.ref;
    if (!this.ordered && boatsLeftFor(mg, this.attacker, landing) < 1) {
      mg.displayMessage(
        "events_display.no_boats_available",
        MessageType.ATTACK_FAILED,
        this.attacker.id(),
        undefined,
        { max: mostBoats(mg, landing, mg.config().boatMaxNumber()) },
      );
      this.active = false;
      return;
    }

    // SovNation: the army's own boats (fromField) may carry troops to the
    // player's own land beyond the sea, a transfer; any other boat to one's
    // own land is refused.
    const transfer = this.target === this.attacker;
    if (transfer && !this.fromField) {
      this.active = false;
      return;
    }

    if (this.target.isPlayer() && !transfer) {
      const targetPlayer = this.target as Player;
      if (
        targetPlayer.type() !== PlayerType.Bot &&
        this.attacker.type() !== PlayerType.Bot
      ) {
        this.rejectIncomingAllianceRequests(targetPlayer);
      }
    }

    if (
      !transfer &&
      this.target.isPlayer() &&
      !this.attacker.canAttackPlayer(this.target)
    ) {
      // Say why nothing sails (the army's troops wait on the coast).
      if (this.attacker.type() === PlayerType.Human) {
        const other = this.target as Player;
        mg.displayMessage(
          this.attacker.isFriendly(other)
            ? "events_display.boat_target_friendly"
            : mg.wars().atPeace(this.attacker, other)
              ? "events_display.boat_target_peace"
              : "events_display.boat_target_protected",
          MessageType.ATTACK_FAILED,
          this.attacker.id(),
          undefined,
          { name: other.displayName() },
          undefined,
          other.id(),
        );
      }
      this.active = false;
      return;
    }

    this.troops ??= this.mg
      .config()
      .boatAttackAmount(this.attacker, this.target);
    this.troops = Math.floor(Math.min(this.troops, this.attacker.troops()));
    if (this.troops <= 0) {
      if (this.ordered) this.refuse("events_display.boat_called_off");
      this.active = false;
      return;
    }

    if (this.dst === null) {
      this.refuse("events_display.boat_no_way");
      return;
    }

    // A transfer sails from our coast where the troops stand, not from our
    // shore nearest the landing (that would be the landing itself).
    let src: TileRef | false;
    if (transfer) {
      src =
        new SpatialQuery(mg).closestReachableShore(
          this.attacker,
          this.attacker,
          this.from ?? this.dst,
          60,
        ) ?? false;
      if (src === this.dst) src = false;
    } else if (this.from !== null) {
      // (A landing's carrier may still be on its way: see waitsForCarrier.)
      src = this.shoreBeside(this.from, this.dst);
    } else {
      src = this.attacker.canBuild(UnitType.TransportShip, this.dst);
    }

    if (src === false && !transfer && !this.mayLand(this.dst)) {
      // Not a mistake: crossing an ocean takes a carrier.
      mg.displayMessage(
        "events_display.needs_carrier",
        MessageType.ATTACK_FAILED,
        this.attacker.id(),
      );
      this.active = false;
      return;
    }

    if (src === false) {
      this.refuse(
        this.ordered
          ? "events_display.boat_called_off"
          : "events_display.boat_no_way",
      );
      return;
    }

    // From the land its troops stand on, not from the last beach they took.
    this.src =
      transfer || this.from !== null
        ? src
        : launchShore(mg, this.attacker, this.dst, src, this.troops, true);

    // SovNation living army: the soldiers walk to the coast, then board
    // (orderEmbark launches this boat again). Those already on that coast sail
    // at once; nobody appears aboard out of nowhere.
    const field = armyField(mg);
    if (field !== null && !this.fromField && !this.landing) {
      const near = field.restNear(this.attacker, this.src, BOARD_RADIUS);
      if (near < this.troops * MOST_ABOARD) {
        this.callToCoast(field);
        this.active = false;
        return;
      }
      this.troops = Math.floor(Math.min(this.troops, near));
    }
    if (field !== null) {
      const taken = field.take(
        this.attacker,
        this.src,
        this.troops,
        // G's crowd may stand along a wide stretch of the coast.
        this.landing || this.ordered ? BOARD_RADIUS : Infinity,
      );
      this.troops = Math.floor(taken);
      if (taken > this.troops) {
        field.deposit(this.attacker, this.src, taken - this.troops);
      }
      if (this.troops <= 0) {
        this.refuse("events_display.boat_no_troops_free");
        return;
      }
    }

    this.boat = this.attacker.buildUnit(UnitType.TransportShip, this.src, {
      troops: this.troops,
      targetTile: this.dst,
    });

    const fullPath = this.pathFinder.setOut(
      this.src,
      this.dst,
      this.tollAvoider(),
    );

    const motionPlan: MotionPlanRecord = {
      kind: "grid",
      unitId: this.boat.id(),
      planId: this.motionPlanId,
      startTick: ticks + this.ticksPerMove,
      ticksPerStep: this.ticksPerMove,
      path: fullPath,
    };
    this.mg.recordMotionPlan(motionPlan);
    this.motionPlanDst = this.dst;

    // Notify the target player about the incoming naval invasion
    if (this.target.isPlayer() && !transfer) {
      mg.displayIncomingUnit(
        this.boat.id(),
        "events_display.naval_invasion_inbound",
        MessageType.NAVAL_INVASION_INBOUND,
        this.target.id(),
      );
    }

    // Record stats
    this.mg
      .stats()
      .boatSendTroops(this.attacker, this.target, this.boat.troops());
  }

  /** No boat leaves, and a person is told why. */
  private refuse(message: string): void {
    this.active = false;
    if (this.attacker.type() !== PlayerType.Human) return;
    this.mg.displayMessage(
      message,
      MessageType.ATTACK_FAILED,
      this.attacker.id(),
    );
  }

  /** The soldiers set off for the coast: the boat waits for them there. */
  private callToCoast(field: ArmyField): void {
    const { sent, left } = field.orderEmbark(
      this.attacker,
      this.src!,
      this.ref,
      this.dst!,
      this.troops,
    );
    if (sent < 1) return this.refuse("events_display.boat_no_troops_free");
    if (this.attacker.type() !== PlayerType.Human) return;
    // Until it leaves, nothing else says that the order was heard.
    this.mg.displayMessage(
      "events_display.boat_troops_marching",
      MessageType.ATTACK_REQUEST,
      this.attacker.id(),
      undefined,
      { troops: renderTroops(sent), seconds: Math.round(left / 10) },
    );
  }

  /** Our shore a boat to `dst` leaves from, among those around `from`. */
  private shoreBeside(from: TileRef, dst: TileRef): TileRef | false {
    const mg = this.mg;
    if (mg.owner(from) === this.attacker && mg.isShore(from)) return from;
    const near = (t: TileRef) =>
      mg.euclideanDistSquared(t, from) <= SHORE_REACH * SHORE_REACH;
    return (
      new SpatialQuery(mg).closestShoreByWater(this.attacker, dst, near) ??
      false
    );
  }

  tick(ticks: number) {
    if (this.dst === null) {
      this.active = false;
      return;
    }
    if (!this.active) {
      return;
    }
    if (!this.boat.isActive()) {
      this.active = false;
      return;
    }
    if (ticks - this.lastMove < this.ticksPerMove) {
      return;
    }
    this.lastMove = ticks;

    // Team mate can conquer disconnected player and get their ships
    // captureUnit has changed the owner of the unit, now update attacker
    const boatOwner = this.boat.owner();
    if (
      this.originalOwner.isDisconnected() &&
      boatOwner !== this.originalOwner &&
      boatOwner.isOnSameTeam(this.originalOwner)
    ) {
      this.attacker = boatOwner;
      this.originalOwner = boatOwner; // for when this owner disconnects too
    }

    if (this.pathFinder.rebuilt) {
      this.motionPlanDst = null; // Force motion plan re-recording
    }

    // SovNation: caught in the ice, it waits for the thaw.
    if (this.mg.isIcebound(this.boat.tile())) {
      this.lieStill(ticks);
      return;
    }

    // Auto-retreat if destination was destroyed by nuke (turned to water)
    // Checked every tick (not just on graph rebuild) because graph rebuilds
    // are throttled and the tile may already be water before the version bumps.
    if (this.dst !== null && this.mg.isWater(this.dst)) {
      if (!this.boat.transportShipState().isRetreating) {
        this.boat.updateTransportShipState({ isRetreating: true });
      }
      // Reset cached retreat destination so it's recomputed from current position
      this.retreatDst = null;
    }

    if (this.boat.transportShipState().isRetreating) {
      // Resolve retreat destination once, based on current boat location when retreat begins.
      this.retreatDst ??= this.attacker.bestTransportShipSpawn(
        this.boat.tile(),
      );

      if (
        this.retreatDst === false &&
        homeBehindIce(this.mg, this.attacker, this.boat.tile())
      ) {
        // SovNation: every coast of ours is behind the ice: it waits. With no
        // coast left at all, it would wait for ever: not that one.
        this.retreatDst = null;
        this.lieStill(ticks);
        return;
      }
      if (this.retreatDst === false) {
        console.warn(
          `TransportShipExecution: retreating but no retreat destination found`,
        );
        returnTroopsAt(this.mg, this.attacker, this.src, this.boat.troops());
        this.boat.delete(false);
        this.active = false;
        return;
      } else {
        this.dst = this.retreatDst;

        if (this.boat.targetTile() !== this.dst) {
          this.boat.setTargetTile(this.dst);
        }
      }
    }

    if (this.waitsForFleet(this.dst)) {
      this.lieStill(ticks);
      return;
    }

    // SovNation: round a storm, or no further until it has passed.
    const { mg, boat, pathFinder, dst } = this;
    const avoidTollsOf = this.tollAvoider();
    const sails = { pace: 1 / this.ticksPerMove, avoidTollsOf };
    if (
      weighStorms(mg, boat, pathFinder, boat.tile(), dst, sails) === "round"
    ) {
      this.motionPlanDst = null; // The screen is told its new way.
    }
    if (pathFinder.waitsForStorm(boat.tile(), dst)) {
      this.lieStill(ticks);
      return;
    }

    const result = this.pathFinder.next(
      this.boat.tile(),
      this.dst,
      undefined,
      avoidTollsOf,
    );
    switch (result.status) {
      case PathStatus.COMPLETE: {
        // The first boats of a landing may have taken this beach already: the
        // next ones widen the foothold and fight on.
        const ours = this.mg.owner(this.dst) === this.attacker;
        const retreating = this.boat.transportShipState().isRetreating === true;
        const followsUp =
          this.landing &&
          ours &&
          !retreating &&
          this.target.isPlayer() &&
          this.target.isAlive() &&
          this.attacker.canAttackPlayer(this.target);
        if (ours && !followsUp) {
          // A boat its owner called back pays for it. The others land whole:
          // a transfer, a boat that had to turn back, and one whose beach
          // became ours on the way.
          const calledBack =
            retreating && this.target !== this.attacker && !this.turnedBack;
          const deaths = calledBack
            ? this.boat.troops() * (malusForRetreat / 100)
            : 0;
          const survivors = this.boat.troops() - deaths;
          // Sent there with G: they stay where they landed.
          returnTroopsAt(
            this.mg,
            this.attacker,
            this.dst,
            survivors,
            this.target === this.attacker,
          );
          this.boat.delete(false);
          this.active = false;

          // Record stats
          this.mg
            .stats()
            .boatArriveTroops(this.attacker, this.target, survivors);
          if (deaths) {
            this.mg.displayMessage(
              "events_display.attack_cancelled_retreat",
              MessageType.ATTACK_CANCELLED,
              this.attacker.id(),
              undefined,
              { troops: renderTroops(deaths) },
            );
          }
          return;
        }
        if (!followsUp && this.landingIsOff(this.dst)) {
          if (this.waitsForCarrier(this.dst)) return;
          this.turnBack(this.dst);
          return;
        }
        // SovNation: a coastal battery's wall bleeds a landing.
        if (
          this.target.isPlayer() &&
          !this.attacker.isFriendly(this.target) &&
          isWalledCoast(this.mg, this.target, this.dst)
        ) {
          this.boat.setTroops(
            Math.floor(this.boat.troops() * (1 - COASTAL_WALL_LANDING_LOSS)),
          );
        }
        if (this.landing) {
          seizeZone(
            this.mg,
            this.attacker,
            this.target,
            this.dst,
            this.boat.troops(),
            LANDING_RADIUS,
            LANDING_HOLD,
          );
        } else {
          this.attacker.conquer(this.dst);
        }
        if (this.landing) {
          // Ashore already.
        } else if (
          this.target.isPlayer() &&
          this.attacker.isFriendly(this.target)
        ) {
          returnTroopsAt(this.mg, this.attacker, this.dst, this.boat.troops());
        } else {
          this.mg.addExecution(
            new AttackExecution(
              this.boat.troops(),
              this.attacker,
              this.target.id(),
              this.dst,
              false,
            ),
          );
        }
        this.boat.delete(false);
        this.active = false;

        // Record stats
        this.mg
          .stats()
          .boatArriveTroops(this.attacker, this.target, this.boat.troops());
        return;
      }
      case PathStatus.NEXT:
        this.boat.move(result.node);
        break;
      case PathStatus.NOT_FOUND: {
        if (this.mg.joinedInSummer(this.boat.tile(), this.dst)) {
          // SovNation: the sea froze on the way. Home, then, or wait here.
          if (this.boat.transportShipState().isRetreating) {
            this.retreatDst = null;
          } else {
            this.turnBackFromIce();
          }
          this.lieStill(ticks);
          return;
        }
        // TODO: add to poisoned port list
        const map = this.mg.map();
        const boatTile = this.boat.tile();
        console.warn(
          `TransportShip path not found: boat@(${map.x(boatTile)},${map.y(boatTile)}) -> dst@(${map.x(this.dst)},${map.y(this.dst)}), attacker=${this.attacker.id()}, target=${this.target.id()}`,
        );
        returnTroopsAt(this.mg, this.attacker, this.src, this.boat.troops());
        this.boat.delete(false);
        this.active = false;
        return;
      }
    }

    if (this.dst !== null && this.dst !== this.motionPlanDst) {
      this.motionPlanId++;
      // The very route next() follows: a fresh query from here may differ
      // from it, and the client would draw the boat beside its real place.
      const fullPath = this.pathFinder.pathForTraversal(
        this.boat.tile(),
        this.dst,
        this.tollAvoider(),
      );

      this.mg.recordMotionPlan({
        kind: "grid",
        unitId: this.boat.id(),
        planId: this.motionPlanId,
        startTick: ticks + this.ticksPerMove,
        ticksPerStep: this.ticksPerMove,
        path: fullPath,
      });
      this.motionPlanDst = this.dst;
    }
  }

  owner(): Player {
    return this.attacker;
  }

  isActive(): boolean {
    return this.active;
  }

  /**
   * SovNation: whether the coast is no longer the one the boat sailed for:
   * another country took it on the way, or its owner became a friend. A
   * landing there took one tile, even under the truce, then had nobody to
   * fight: a beach of one tile stayed stuck on that coast. Across an ocean,
   * it is also off once no carrier covers that coast any more.
   */
  private landingIsOff(dst: TileRef): boolean {
    if (!this.mayLand(dst)) return true;
    const holder = this.mg.owner(dst);
    if (!holder.isPlayer()) return false;
    return holder !== this.target || !this.attacker.canAttackPlayer(holder);
  }

  /** A landing's boats give their carrier a while to come. */
  private waitsForCarrier(dst: TileRef): boolean {
    if (!this.landing || this.mayLand(dst)) return false;
    this.waited += this.ticksPerMove;
    return (
      this.waited <= LANDING_WAIT_TICKS &&
      this.attacker.units(UnitType.AircraftCarrier).some(isCarrierInService)
    );
  }

  /** Whether the fleet it goes with still fights the guns of its beach. */
  private waitsForFleet(dst: TileRef): boolean {
    if (this.convoy === null) return false;
    if (this.boat.transportShipState().isRetreating) return false;
    const fleet = this.attacker.fleetMissions.find(
      (m) => m.id === this.convoy && m.beaches.includes(this.ref),
    );
    if (fleet?.stage === "boats") {
      this.convoy = null;
      return false;
    }
    if (fleet === undefined || fleet.order !== "land") {
      // Called off, or the guns hold: they go home whole.
      this.convoy = null;
      this.turnedBack = true;
      this.retreatDst = null;
      this.boat.updateTransportShipState({ isRetreating: true });
      return true;
    }
    return (
      this.mg.euclideanDistSquared(this.boat.tile(), dst) <=
      BARGE_WAIT_RANGE * BARGE_WAIT_RANGE
    );
  }

  private mayLand(dst: TileRef): boolean {
    return canLandOn(this.mg, this.attacker, dst);
  }

  private turnBack(dst: TileRef): void {
    const holder = this.mg.owner(dst);
    this.turnedBack = true;
    this.retreatDst = null;
    this.boat.updateTransportShipState({ isRetreating: true });
    if (this.attacker.type() !== PlayerType.Human) return;
    if (!this.mayLand(dst)) {
      this.mg.displayMessage(
        "events_display.boat_carrier_gone",
        MessageType.ATTACK_CANCELLED,
        this.attacker.id(),
      );
    } else if (holder.isPlayer()) {
      this.mg.displayMessage(
        this.attacker.isFriendly(holder)
          ? "events_display.boat_land_allied"
          : this.mg.wars().atPeace(this.attacker, holder)
            ? "events_display.boat_land_peace"
            : "events_display.boat_land_taken",
        MessageType.ATTACK_CANCELLED,
        this.attacker.id(),
        undefined,
        { name: holder.displayName() },
        undefined,
        holder.id(),
      );
    }
  }

  private turnBackFromIce(): void {
    this.turnedBack = true;
    this.retreatDst = null;
    this.boat.updateTransportShipState({ isRetreating: true });
    this.mg.displayMessage(
      this.ranDry(this.boat.tile())
        ? "events_display.boat_river_dry"
        : "events_display.boat_sea_frozen",
      MessageType.ATTACK_CANCELLED,
      this.attacker.id(),
      undefined,
      undefined,
      this.boat.id(),
    );
  }

  /** Whether a drought, not the ice, closed the water around. */
  private ranDry(tile: TileRef): boolean {
    const now = this.mg.ticks();
    return worldEvents(this.mg).some(
      (e) =>
        WORLD_EVENTS[e.kind].water === "dry" &&
        now >= e.startAt &&
        this.mg.euclideanDistSquared(e.tile, tile) <= (e.radius * 2) ** 2,
    );
  }

  /** The screen draws the boat along its last plan: this one keeps it here. */
  private lieStill(ticks: number): void {
    const here = this.boat.tile();
    if (this.motionPlanDst === here) return;
    this.motionPlanDst = here;
    this.mg.recordMotionPlan({
      kind: "grid",
      unitId: this.boat.id(),
      planId: ++this.motionPlanId,
      startTick: ticks + this.ticksPerMove,
      ticksPerStep: this.ticksPerMove,
      path: [here],
    });
  }

  private rejectIncomingAllianceRequests(target: Player) {
    const request = this.attacker
      .incomingAllianceRequests()
      .find((ar) => ar.requestor() === target);
    if (request !== undefined) {
      request.reject();
    }
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    // Fields init() leaves unset on an early return are stored as undefined.
    return TransportShipExecutionSnapshot.write({
      active: this.active,
      initialized: this.mg !== undefined,
      ticksPerMove: this.ticksPerMove,
      lastMove: this.lastMove,
      target: this.target === undefined ? undefined : w.owner(this.target),
      pathFinder:
        this.pathFinder === undefined
          ? undefined
          : waterPathFinderState(this.pathFinder),
      dst: this.dst,
      src: this.src,
      retreatDst: this.retreatDst,
      boat: this.boat === undefined ? undefined : w.unit(this.boat),
      motionPlanId: this.motionPlanId,
      motionPlanDst: this.motionPlanDst,
      originalOwner: w.player(this.originalOwner),
      attacker: w.player(this.attacker),
      ref: this.ref,
      troops: this.troops,
      ...(this.fromField ? { fromField: true } : {}),
      ...(this.from !== null ? { from: this.from } : {}),
      ...(this.turnedBack ? { turnedBack: true } : {}),
      ...(this.landing ? { landing: true, waited: this.waited } : {}),
      ...(this.ordered ? { ordered: true } : {}),
      ...(this.convoy !== null ? { convoy: this.convoy } : {}),
    });
  }

  /** Whose boat keeps clear of foreign batteries when the detour is short. */
  private tollAvoider(): Player {
    return this.attacker;
  }

  restoreSnapshot(s: TransportShipExecutionState, r: SnapshotReader): void {
    this.active = s.active;
    if (s.initialized) this.mg = r.game;
    this.ticksPerMove = s.ticksPerMove;
    if (s.lastMove !== undefined) this.lastMove = s.lastMove;
    if (s.target !== undefined) this.target = r.owner(s.target);
    if (s.pathFinder !== undefined) {
      this.pathFinder = restoreWaterPathFinder(r.game, s.pathFinder);
    }
    if (s.dst !== undefined) this.dst = s.dst;
    if (s.src !== undefined) this.src = s.src;
    this.retreatDst = s.retreatDst;
    if (s.boat !== undefined) this.boat = r.unit(s.boat);
    this.motionPlanId = s.motionPlanId;
    this.motionPlanDst = s.motionPlanDst;
    this.originalOwner = r.player(s.originalOwner);
    this.attacker = r.player(s.attacker);
    this.ref = s.ref;
    this.troops = s.troops;
    this.fromField = s.fromField ?? false;
    this.from = s.from ?? null;
    this.turnedBack = s.turnedBack ?? false;
    this.landing = s.landing ?? false;
    this.waited = s.waited ?? 0;
    this.ordered = s.ordered ?? false;
    this.convoy = s.convoy ?? null;
  }
}

const TransportShipExecutionStateSchema = z.object({
  active: z.boolean(),
  initialized: z.boolean(),
  ticksPerMove: zInt(),
  lastMove: zInt().optional(),
  target: zPlayerRef().optional(),
  pathFinder: WaterPathFinderSchema.optional(),
  dst: zTile().nullable().optional(),
  src: zTile().nullable().optional(),
  /** Unresolved (null), none found (false), or the retreat tile. */
  retreatDst: z.union([zTile(), z.literal(false)]).nullable(),
  boat: zRef().optional(),
  motionPlanId: zInt(),
  motionPlanDst: zTile().nullable(),
  originalOwner: zPlayerRef(),
  attacker: zPlayerRef(),
  // Unvalidated until init() checks it.
  ref: zInt(),
  troops: zFinite(),
  fromField: z.boolean().optional(),
  from: zTile().optional(),
  turnedBack: z.boolean().optional(),
  landing: z.boolean().optional(),
  waited: zInt().optional(),
  ordered: z.boolean().optional(),
  convoy: zInt().optional(),
});
type TransportShipExecutionState = z.infer<
  typeof TransportShipExecutionStateSchema
>;

export const TransportShipExecutionSnapshot = execSnapshotType({
  name: "TransportShip",
  version: 1,
  schema: TransportShipExecutionStateSchema,
  cls: () => TransportShipExecution,
});
