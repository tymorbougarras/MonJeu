import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { MessageType, UnitType } from "@sovnation/engine-api/game/GameTypes";
import { renderNumber } from "@sovnation/engine-lib/Format";
import { SEASON_STEP } from "@sovnation/engine-lib/game/Seasons";
import {
  zInt,
  zPlayerRef,
  zRef,
  zTile,
} from "@sovnation/engine-lib/snapshot/SnapshotType";
import { findClosestBy } from "@sovnation/engine-lib/Util";
import { z } from "zod";
import { Execution, Game, Player, Unit } from "../game/Game";
import { isCutOff } from "../game/influence/Embargo";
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
import { weighStorms } from "./utils/Storms";
import { portFreezesSoon, routeWillFreeze } from "./utils/Winter";

/** How often a ship cut off by the ice looks for another port. */
const PORT_SEARCH_TICKS = 20;
/** How often a ship asks whether the ice will shut its way before it. */
const ICE_WATCH_TICKS = SEASON_STEP;

export class TradeShipExecution implements Execution {
  private active = true;
  private mg: Game;
  private tradeShip: Unit | undefined;
  private wasCaptured = false;
  /** SovNation: on its way home, an embargo closed the port it sailed to. */
  private recalled = false;
  private pathFinder: WaterPathFinder;
  private tilesTraveled = 0;
  private motionPlanId = 1;
  private motionPlanDst: TileRef | null = null;

  constructor(
    private origOwner: Player,
    private srcPort: Unit,
    private _dstPort: Unit,
  ) {}

  init(mg: Game, ticks: number): void {
    this.mg = mg;
    const stagger = mg.nextShipStagger("tradeShip");
    this.pathFinder = new WaterPathFinder(mg, stagger, true); // memoized: port tile to port tile repeats
  }

  tick(ticks: number): void {
    if (this.pathFinder.rebuilt) {
      this.motionPlanDst = null; // Force motion plan re-recording
    }

    if (this.tradeShip === undefined) {
      const spawn = this.origOwner.canBuild(
        UnitType.TradeShip,
        this.srcPort.tile(),
      );
      if (spawn === false) {
        console.warn(`cannot build trade ship`);
        this.active = false;
        return;
      }
      this.tradeShip = this.origOwner.buildUnit(UnitType.TradeShip, spawn, {
        targetUnit: this._dstPort,
        lastSetSafeFromPirates: ticks,
      });
      this.tradeShip.setVoyage(
        this.mg.manhattanDist(this.srcPort.tile(), this._dstPort.tile()),
      );
      this.mg.stats().boatSendTrade(this.origOwner, this._dstPort.owner());
    }

    if (!this.tradeShip.isActive()) {
      this.active = false;
      return;
    }

    const tradeShipOwner = this.tradeShip.owner();
    const dstPortOwner = this._dstPort.owner();
    if (this.wasCaptured !== true && this.origOwner !== tradeShipOwner) {
      // Store as variable in case ship is recaptured by previous owner
      this.wasCaptured = true;
      this.mg.displayMessage(
        "events_display.trade_ship_captured",
        MessageType.UNIT_DESTROYED,
        this.origOwner.id(),
        undefined,
        { name: tradeShipOwner.displayName() },
        this.tradeShip.id(),
        tradeShipOwner.id(),
      );
    }

    // If a player captures another player's port while trading we should delete
    // the ship.
    if (!this.recalled && dstPortOwner.id() === this.srcPort.owner().id()) {
      this.tradeShip.delete(false);
      this.active = false;
      return;
    }

    if (this.recalled && !this.wasCaptured) {
      if (!this.isHomePort(this._dstPort) && !this.turnBack()) return;
    } else if (
      !this.wasCaptured &&
      (!this._dstPort.isActive() || !tradeShipOwner.canTrade(dstPortOwner))
    ) {
      if (
        this._dstPort.isActive() &&
        (isCutOff(this.mg, tradeShipOwner) || isCutOff(this.mg, dstPortOwner))
      ) {
        if (!this.turnBack()) return;
      } else {
        this.tradeShip.delete(false);
        this.active = false;
        return;
      }
    }

    const curTile = this.tradeShip.tile();

    // SovNation: caught in the ice, it waits for the thaw.
    if (this.mg.isIcebound(curTile)) {
      this.lieStill(ticks, curTile);
      return;
    }

    if (
      this.wasCaptured &&
      (tradeShipOwner !== dstPortOwner || !this._dstPort.isActive())
    ) {
      const myComponent = this.mg.getWaterComponent(curTile);
      const nearestPort = findClosestBy(
        tradeShipOwner.units(UnitType.Port),
        (port) => this.mg.manhattanDist(port.tile(), curTile),
        (port) =>
          port.isActive() &&
          !port.isMarkedForDeletion() &&
          !port.isUnderConstruction() &&
          myComponent !== null &&
          this.mg.hasWaterComponent(port.tile(), myComponent),
      );
      if (nearestPort === null) {
        this.tradeShip.delete(false);
        this.active = false;
        return;
      } else {
        this._dstPort = nearestPort;
        this.tradeShip.setTargetUnit(this._dstPort);
        // Plan-driven units don't emit per-tick unit updates, so force a sync for the new target.
        this.tradeShip.touch();
      }
    }

    if (curTile === this.dstPort()) {
      this.arrive(ticks, curTile);
      return;
    }

    const dst = this._dstPort.tile();
    // SovNation: round a storm, or no further until it has passed.
    const { mg, tradeShip, pathFinder } = this;
    const sails = { pace: 1, avoidTollsOf: tradeShipOwner };
    if (
      weighStorms(mg, tradeShip, pathFinder, curTile, dst, sails) === "round"
    ) {
      this.motionPlanDst = null; // The screen is told its new way.
    }
    if (pathFinder.waitsForStorm(curTile, dst)) {
      this.lieStill(ticks, curTile);
      return;
    }
    // SovNation: nobody steers a trade ship, so it skirts foreign coastal
    // batteries' zones (their tolls) when the detour is short.
    const result = this.pathFinder.next(
      curTile,
      dst,
      undefined,
      tradeShipOwner,
    );

    switch (result.status) {
      case PathStatus.NEXT:
        if (
          !this.wasCaptured &&
          !this.recalled &&
          (ticks + this.tradeShip.id()) % ICE_WATCH_TICKS === 0 &&
          this.fleesTheIce(result.node, dst)
        ) {
          // Its next step is on the way to another port.
          return;
        }
        if (dst !== this.motionPlanDst) {
          this.motionPlanId++;
          const from = result.node;
          const path = this.pathFinder.pathForTraversal(
            from,
            dst,
            tradeShipOwner,
          );

          this.mg.recordMotionPlan({
            kind: "grid",
            unitId: this.tradeShip.id(),
            planId: this.motionPlanId,
            startTick: ticks + 1,
            ticksPerStep: 1,
            path,
          });
          this.motionPlanDst = dst;
        }
        // Update safeFromPirates status
        if (this.mg.isWater(result.node) && this.mg.isShoreline(result.node)) {
          this.tradeShip.setSafeFromPirates();
        }
        this.tradeShip.move(result.node);
        this.tilesTraveled++;
        break;
      case PathStatus.COMPLETE:
        this.arrive(ticks, curTile);
        return;
      case PathStatus.NOT_FOUND:
        if (this.mg.joinedInSummer(curTile, dst)) {
          this.portIcedUp(ticks, curTile);
          return;
        }
        console.warn("captured trade ship cannot find route");
        if (this.tradeShip.isActive()) {
          this.tradeShip.delete(false);
        }
        this.active = false;
        return;
    }
  }

  /** Whether it can put in at `port`, one of its own. */
  private isHomePort(port: Unit): boolean {
    return (
      port.isActive() &&
      !port.isMarkedForDeletion() &&
      port.owner() === this.origOwner
    );
  }

  /**
   * SovNation: nobody trades with one of the two any more. It turns round
   * and sails home the way it came with its cargo, for nothing. False when it
   * has no home left: it is gone.
   */
  private turnBack(): boolean {
    const ship = this.tradeShip!;
    const here = ship.tile();
    const sea = this.mg.getWaterComponent(here);
    const home = this.isHomePort(this.srcPort)
      ? this.srcPort
      : findClosestBy(
          this.origOwner.units(UnitType.Port),
          (port) => this.mg.manhattanDist(port.tile(), here),
          (port) =>
            this.isHomePort(port) &&
            sea !== null &&
            this.mg.hasWaterComponent(port.tile(), sea),
        );
    if (home === null) {
      ship.delete(false);
      this.active = false;
      return false;
    }
    this.recalled = true;
    this.pathFinder.turnRound(here, home.tile());
    this.sailFor(home);
    return true;
  }

  /**
   * SovNation: captains know the calendar (utils/Winter.ts): when the ice will
   * shut the way before the ship is through, it sells its cargo in the nearest
   * port that stays open. Only a cold wave catches it at sea. Whether it
   * changed course.
   */
  private fleesTheIce(here: TileRef, dst: TileRef): boolean {
    if (!this.mg.config().seasons()) return false;
    const route = this.pathFinder.pathForTraversal(
      here,
      dst,
      this.tradeShip!.owner(),
    );
    if (!routeWillFreeze(this.mg, route)) return false;
    const port = this.nearestOpenPort(
      here,
      (p) => !portFreezesSoon(this.mg, p.tile()),
    );
    if (port === null || port === this._dstPort) return false;
    this.sailFor(port);
    return true;
  }

  /**
   * SovNation: the sea froze between the ship and its port: it sells its
   * cargo in the nearest one still open, or waits where it is.
   */
  private portIcedUp(ticks: number, here: TileRef): void {
    const mayLook = !this.wasCaptured && !this.recalled;
    if (mayLook && ticks % PORT_SEARCH_TICKS === 0) {
      const port = this.nearestOpenPort(here);
      if (port !== null) {
        this.sailFor(port);
        return;
      }
    }
    this.lieStill(ticks, here);
  }

  private nearestOpenPort(
    here: TileRef,
    suits: (port: Unit) => boolean = () => true,
  ): Unit | null {
    const owner = this.tradeShip!.owner();
    return this.nearestPortOf(
      this.mg.players().filter((p) => p !== owner && owner.canTrade(p)),
      here,
      suits,
    );
  }

  private nearestPortOf(
    players: readonly Player[],
    here: TileRef,
    suits: (port: Unit) => boolean = () => true,
  ): Unit | null {
    const sea = this.mg.getWaterComponent(here);
    if (sea === null) return null;
    return findClosestBy(
      players.flatMap((p) => p.units(UnitType.Port)),
      (p) => this.mg.manhattanDist(p.tile(), here),
      (p) =>
        p.isActive() &&
        !p.isUnderConstruction() &&
        !p.isMarkedForDeletion() &&
        this.mg.hasWaterComponent(p.tile(), sea) &&
        suits(p),
    );
  }

  private sailFor(port: Unit): void {
    this._dstPort = port;
    this.tradeShip!.setTargetUnit(port);
    // Plan-driven units don't emit per-tick unit updates, so force a sync.
    this.tradeShip!.touch();
  }

  /** The screen draws the ship along its last plan: this one keeps it here. */
  private lieStill(ticks: number, here: TileRef): void {
    if (this.motionPlanDst === here) return;
    this.motionPlanDst = here;
    this.mg.recordMotionPlan({
      kind: "grid",
      unitId: this.tradeShip!.id(),
      planId: ++this.motionPlanId,
      startTick: ticks + 1,
      ticksPerStep: 1,
      path: [here],
    });
  }

  /**
   * SovNation: nobody unloads in a port that is closed. The ship sells its
   * cargo in the nearest one that is open, or it is lost.
   */
  private arrive(ticks: number, here: TileRef): void {
    if (!this.recalled && this._dstPort.isUnderConstruction()) {
      const port = this.wasCaptured
        ? this.nearestPortOf([this.tradeShip!.owner()], here)
        : this.nearestOpenPort(here);
      if (port !== null) {
        this.sailFor(port);
        this.lieStill(ticks, here);
        return;
      }
      this.tradeShip!.delete(false);
      this.active = false;
      return;
    }
    this.complete();
  }

  private complete() {
    this.active = false;
    this.tradeShip!.delete(false);
    if (this.recalled && !this.wasCaptured) return;
    const gold = this.mg
      .config()
      .tradeShipGold(this.tilesTraveled, this.tradeShip!.owner());
    // SovNation: less what it left at the passages it went through. Its
    // partner is paid in full.
    const left = (gold * BigInt(this.tradeShip!.cargoLeft())) / 1000n;

    if (this.wasCaptured && this.tradeShip!.owner() === this.origOwner) {
      // Retaken by its original owner: the payout stands, but nobody pirated it.
      this.origOwner.addGold(left, this._dstPort.tile());
    } else if (this.wasCaptured) {
      this.tradeShip!.owner().addGold(left, this._dstPort.tile());
      this.tradeShip!.owner().addPiracyGold(left);
      this.mg.displayMessage(
        "events_display.received_gold_from_captured_ship",
        MessageType.CAPTURED_ENEMY_UNIT,
        this.tradeShip!.owner().id(),
        left,
        {
          gold: renderNumber(left),
          name: this.origOwner.displayName(),
        },
        undefined,
        this.origOwner.id(),
      );
      // Record stats
      this.mg
        .stats()
        .boatCapturedTrade(this.tradeShip!.owner(), this.origOwner, left);
    } else {
      this.srcPort.owner().addGold(left, this.srcPort.tile());
      this._dstPort.owner().addGold(gold, this._dstPort.tile());
      this.srcPort.owner().addTradeGold(left);
      this._dstPort.owner().addTradeGold(gold);
      // Record stats
      this.mg
        .stats()
        .boatArriveTrade(this.srcPort.owner(), this._dstPort.owner(), gold);
    }
    return;
  }

  isActive(): boolean {
    return this.active;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  dstPort(): TileRef {
    return this._dstPort.tile();
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    return TradeShipExecutionSnapshot.write({
      active: this.active,
      initialized: this.mg !== undefined,
      tradeShip: this.tradeShip === undefined ? null : w.unit(this.tradeShip),
      wasCaptured: this.wasCaptured,
      pathFinder:
        this.pathFinder === undefined
          ? null
          : waterPathFinderState(this.pathFinder),
      tilesTraveled: this.tilesTraveled,
      motionPlanId: this.motionPlanId,
      motionPlanDst: this.motionPlanDst,
      origOwner: w.player(this.origOwner),
      srcPort: w.unit(this.srcPort),
      dstPort: w.unit(this._dstPort),
      recalled: this.recalled,
    });
  }

  restoreSnapshot(s: TradeShipExecutionState, r: SnapshotReader): void {
    this.active = s.active;
    if (s.initialized) this.mg = r.game;
    this.tradeShip = s.tradeShip === null ? undefined : r.unit(s.tradeShip);
    this.wasCaptured = s.wasCaptured;
    if (s.pathFinder !== null) {
      this.pathFinder = restoreWaterPathFinder(r.game, s.pathFinder);
    }
    this.tilesTraveled = s.tilesTraveled;
    this.motionPlanId = s.motionPlanId;
    this.motionPlanDst = s.motionPlanDst;
    this.origOwner = r.player(s.origOwner);
    this.srcPort = r.unit(s.srcPort);
    this._dstPort = r.unit(s.dstPort);
    this.recalled = s.recalled ?? false;
  }
}

const TradeShipExecutionStateSchema = z.object({
  active: z.boolean(),
  initialized: z.boolean(),
  tradeShip: zRef().nullable(),
  wasCaptured: z.boolean(),
  /** Null before init(). */
  pathFinder: WaterPathFinderSchema.nullable(),
  tilesTraveled: zInt(),
  motionPlanId: zInt(),
  motionPlanDst: zTile().nullable(),
  origOwner: zPlayerRef(),
  srcPort: zRef(),
  dstPort: zRef(),
  /** Absent in saves from before Influence. */
  recalled: z.boolean().optional(),
});
type TradeShipExecutionState = z.infer<typeof TradeShipExecutionStateSchema>;

export const TradeShipExecutionSnapshot = execSnapshotType({
  name: "TradeShip",
  version: 1,
  schema: TradeShipExecutionStateSchema,
  cls: () => TradeShipExecution,
});
