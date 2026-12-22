import { MessageType, UnitType } from "@sovnation/engine-api/game/GameTypes";
import { renderNumber } from "@sovnation/engine-lib/Format";
import {
  zFinite,
  zPlayerRef,
  zRef,
} from "@sovnation/engine-lib/snapshot/SnapshotType";
import { findClosestBy } from "@sovnation/engine-lib/Util";
import { z } from "zod";
import { Execution, Game, Player, Unit } from "../../game/Game";
import { isCutOff } from "../../game/influence/Embargo";
import { execSnapshotType } from "../../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../../snapshot/SnapshotContext";
import {
  CARGO_GOLD_SHARE,
  CARGO_PLANE_SPEED,
  Flight,
  isAirBase,
} from "./AirRules";

/**
 * A cargo plane: the trade ship of the air. It flies straight from one
 * airport to another, over land and sea, and on landing both airports'
 * owners earn gold like a trade ship would for that distance (times
 * CARGO_GOLD_SHARE, since planes are faster). Warships can't touch it:
 * carriers are to cargo planes what warships are to trade ships. The
 * fighters of a hostile carrier force it down to their nearest air base (the
 * carrier itself, as a rule), and its captor alone earns the trip's gold.
 */
export class CargoPlaneExecution implements Execution {
  private active = true;
  private mg: Game;
  private plane: Unit | null = null;
  private flight = new Flight(0, 0);
  private distance = 0;
  private captured = false;
  /** Flying home: an embargo closed the airport it was going to. */
  private recalled = false;

  constructor(
    private owner_: Player,
    private src: Unit,
    private dst: Unit,
  ) {}

  init(mg: Game, _ticks: number): void {
    this.mg = mg;
    const spawn = this.owner_.canBuild(UnitType.CargoPlane, this.src.tile());
    if (spawn === false) {
      this.active = false;
      return;
    }
    this.plane = this.owner_.buildUnit(UnitType.CargoPlane, spawn, {
      targetUnit: this.dst,
    });
    this.flight = Flight.from(mg, spawn);
    this.distance = Math.floor(
      Math.sqrt(mg.euclideanDistSquared(this.src.tile(), this.dst.tile())),
    );
  }

  tick(_ticks: number): void {
    const plane = this.plane;
    if (plane === null || !plane.isActive()) {
      this.active = false;
      return;
    }
    if (plane.owner() !== this.owner_) this.captured = true;
    if (this.captured ? !this.flyToCaptor(plane) : !this.canStillTrade(plane)) {
      plane.delete(false);
      this.active = false;
      return;
    }
    const t = this.dst.tile();
    const arrived = this.flight.stepToward(
      this.mg.x(t),
      this.mg.y(t),
      CARGO_PLANE_SPEED,
    );
    const tile = this.flight.tile(this.mg);
    if (tile !== plane.tile()) plane.move(tile);
    if (arrived) this.land(plane);
  }

  private canStillTrade(plane: Unit): boolean {
    if (this.recalled) return this.dst.isActive() || this.turnBack(plane);
    const [from, to] = [plane.owner(), this.dst.owner()];
    if (!this.dst.isActive() || to === from) return false;
    if (from.canTrade(to)) return true;
    return isCutOff(this.mg, from) || isCutOff(this.mg, to)
      ? this.turnBack(plane)
      : false;
  }

  /** Back to an airport of its own with its cargo; false without one. */
  private turnBack(plane: Unit): boolean {
    const home = this.isHome(this.src)
      ? this.src
      : findClosestBy(
          this.owner_.units(UnitType.Airport),
          (b) => this.mg.euclideanDistSquared(b.tile(), plane.tile()),
          (b) => this.isHome(b),
        );
    if (home === null) return false;
    this.recalled = true;
    this.dst = home;
    plane.setTargetUnit(home);
    plane.touch();
    return true;
  }

  private isHome(airport: Unit): boolean {
    return airport.isActive() && airport.owner() === this.owner_;
  }

  /** Heads for an air base of whoever took the plane; false without one. */
  private flyToCaptor(plane: Unit): boolean {
    const captor = plane.owner();
    if (this.dst.owner() === captor && isAirBase(this.dst)) return true;
    const base = findClosestBy(
      captor.units(UnitType.AircraftCarrier, UnitType.Airport),
      (b) => this.mg.euclideanDistSquared(b.tile(), plane.tile()),
      isAirBase,
    );
    if (base === null) return false;
    this.dst = base;
    plane.setTargetUnit(base);
    plane.touch();
    return true;
  }

  private land(plane: Unit) {
    plane.delete(false);
    this.active = false;
    if (this.captured) {
      this.payCaptor(plane.owner());
      return;
    }
    if (this.recalled) return;
    const from = plane.owner();
    const to = this.dst.owner();
    const fromGold = this.goldFor(from);
    const toGold = this.goldFor(to);
    from.addGold(fromGold, this.src.isActive() ? this.src.tile() : undefined);
    to.addGold(toGold, this.dst.tile());
    from.addTradeGold(fromGold);
    to.addTradeGold(toGold);
  }

  private goldFor(p: Player): bigint {
    const gold = this.mg.config().tradeShipGold(this.distance, p);
    return BigInt(Math.floor(Number(gold) * CARGO_GOLD_SHARE));
  }

  private payCaptor(captor: Player): void {
    const gold = this.goldFor(captor);
    captor.addGold(gold, this.dst.tile());
    // Retaken by its owner: the payout stands, but nobody pirated it.
    if (captor === this.owner_) return;
    captor.addPiracyGold(gold);
    this.mg.displayMessage(
      "events_display.received_gold_from_captured_plane",
      MessageType.CAPTURED_ENEMY_UNIT,
      captor.id(),
      gold,
      { gold: renderNumber(gold), name: this.owner_.displayName() },
      undefined,
      this.owner_.id(),
    );
  }

  isActive(): boolean {
    return this.active;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    return CargoPlaneSnapshot.write({
      active: this.active,
      owner: w.player(this.owner_),
      src: w.unit(this.src),
      dst: w.unit(this.dst),
      init:
        this.mg === undefined
          ? null
          : {
              plane: this.plane === null ? null : w.unit(this.plane),
              x: this.flight.x,
              y: this.flight.y,
              distance: this.distance,
              captured: this.captured,
              recalled: this.recalled,
            },
    });
  }

  restoreSnapshot(s: CargoPlaneState, r: SnapshotReader): void {
    this.active = s.active;
    this.owner_ = r.player(s.owner);
    this.src = r.unit(s.src);
    this.dst = r.unit(s.dst);
    this.captured = s.init?.captured ?? false;
    this.recalled = s.init?.recalled ?? false;
    if (s.init !== null) {
      this.mg = r.game;
      this.plane = s.init.plane === null ? null : r.unit(s.init.plane);
      this.flight = new Flight(s.init.x, s.init.y);
      this.distance = s.init.distance;
    }
  }
}

const CargoPlaneStateSchema = z.object({
  active: z.boolean(),
  owner: zPlayerRef(),
  src: zRef(),
  dst: zRef(),
  init: z
    .object({
      plane: zRef().nullable(),
      x: zFinite(),
      y: zFinite(),
      distance: zFinite(),
      captured: z.boolean(),
      /** Absent in saves from before Influence. */
      recalled: z.boolean().optional(),
    })
    .nullable(),
});
type CargoPlaneState = z.infer<typeof CargoPlaneStateSchema>;

export const CargoPlaneSnapshot = execSnapshotType({
  name: "CargoPlane",
  version: 2,
  migrations: {
    // v1: fighters shot cargo planes down instead of capturing them.
    1: (d) => ({
      ...d,
      init: d.init === null ? null : { ...(d.init as object), captured: false },
    }),
  },
  schema: CargoPlaneStateSchema,
  cls: () => CargoPlaneExecution,
});
