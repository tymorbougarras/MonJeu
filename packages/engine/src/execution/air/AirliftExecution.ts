import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  MessageType,
  TerraNullius,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { renderTroops } from "@sovnation/engine-lib/Format";
import { canLandOn } from "@sovnation/engine-lib/game/Continents";
import { worldEventFlagAt } from "@sovnation/engine-lib/game/WorldEvents";
import {
  zFinite,
  zInt,
  zPlayerRef,
  zRef,
  zTile,
} from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { armyField, returnTroopsAt } from "../../game/ArmyField";
import { Execution, Game, Player, Unit } from "../../game/Game";
import { isGrounded } from "../../game/influence/Embargo";
import { worldEvents } from "../../game/WorldEventState";
import { execSnapshotType } from "../../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../../snapshot/SnapshotContext";
import { seizeZone } from "../Bridgehead";
import {
  AIRDROP_HOLD,
  AIRDROP_RADIUS,
  AIRLIFT_SPEED,
  airliftCapacity,
  Flight,
  isAirBase,
  nearestAirBase,
} from "./AirRules";
import { drawSamFire } from "./SamCover";

/**
 * An airlift: a transport plane takes troops from the nearest airport or
 * carrier (within AIRLIFT_RANGE of the drop point) straight to a land tile,
 * over sea, mountains and ice alike. On its own land they take position
 * around the landing point; anywhere else it lands and attacks from the drop point, like a
 * beach landing. Hostile fighters and missile launchers can shoot it down,
 * troops and all.
 */
export class AirliftExecution implements Execution {
  private active = true;
  private mg: Game;
  private plane: Unit | null = null;
  private flight = new Flight(0, 0);

  constructor(
    private owner_: Player,
    private dst: TileRef,
    private troops: number,
    /** The base it takes off from; the nearest one by default. */
    private from: Unit | null = null,
    /** Whose land it is for (small id): whoever holds the spot as it leaves,
     *  by default. */
    private aimedAt?: number,
  ) {}

  init(mg: Game, _ticks: number): void {
    this.mg = mg;
    if (!mg.isLand(this.dst) || mg.isImpassable(this.dst)) {
      this.active = false;
      return;
    }
    const target = mg.owner(this.dst);
    if (
      target.isPlayer() &&
      target !== this.owner_ &&
      (this.owner_.isFriendly(target as Player) ||
        !this.owner_.canAttackPlayer(target as Player))
    ) {
      this.active = false;
      return;
    }
    this.aimedAt ??= target.isPlayer() ? (target as Player).smallID() : 0;
    if (this.takenByAnother(target)) {
      this.sayTaken(target as Player, this.troops);
      this.active = false;
      return;
    }
    if (target !== this.owner_ && !canLandOn(mg, this.owner_, this.dst)) {
      mg.displayMessage(
        "events_display.needs_carrier",
        MessageType.ATTACK_FAILED,
        this.owner_.id(),
      );
      this.active = false;
      return;
    }
    // The planes of an assault were let go together (AirAssaultExecution).
    if (this.from === null && isGrounded(mg, this.owner_)) {
      mg.displayMessage(
        "events_display.grounded_planes",
        MessageType.ATTACK_FAILED,
        this.owner_.id(),
      );
      this.active = false;
      return;
    }
    // Volcanic ash: no drop into the cloud, no take-off from under it.
    const events = worldEvents(mg);
    const shut = (tile: TileRef) =>
      worldEventFlagAt(mg, events, tile, mg.ticks(), "groundsAir");
    const own =
      this.from !== null &&
      isAirBase(this.from) &&
      this.from.owner() === this.owner_
        ? this.from
        : null;
    const base =
      (own !== null && !shut(own.tile()) ? own : null) ??
      nearestAirBase(mg, this.owner_, this.dst, shut) ??
      own ??
      nearestAirBase(mg, this.owner_, this.dst);
    if (base === null) {
      this.active = false;
      return;
    }
    if (shut(this.dst) || shut(base.tile())) {
      mg.displayMessage(
        "events_display.airlift_grounded",
        MessageType.ATTACK_CANCELLED,
        this.owner_.id(),
      );
      this.active = false;
      return;
    }
    const troops = Math.min(
      this.troops,
      airliftCapacity(base),
      this.owner_.troops(),
    );
    if (troops < 1) {
      this.active = false;
      return;
    }
    // Those nearest the runway board; buildUnit takes them from the total.
    this.troops = Math.floor(troops);
    const field = armyField(mg);
    if (field !== null) {
      const taken = field.take(this.owner_, base.tile(), this.troops, Infinity);
      this.troops = Math.floor(taken);
      field.deposit(this.owner_, base.tile(), taken - this.troops);
      if (this.troops < 1) {
        this.active = false;
        return;
      }
    }
    this.plane = this.owner_.buildUnit(UnitType.TransportPlane, base.tile(), {
      troops: this.troops,
      targetTile: this.dst,
    });
    this.flight = Flight.from(mg, base.tile());
    // The planes of an assault are announced together (AirAssaultExecution).
    if (this.from === null && target.isPlayer() && target !== this.owner_) {
      mg.displayIncomingUnit(
        this.plane.id(),
        "events_display.airlift_incoming",
        MessageType.NAVAL_INVASION_INBOUND,
        (target as Player).id(),
      );
    }
  }

  tick(_ticks: number): void {
    const plane = this.plane;
    if (plane === null || !plane.isActive()) {
      // Shot down: the troops are lost.
      this.active = false;
      return;
    }
    const arrived = this.flight.stepToward(
      this.mg.x(this.dst),
      this.mg.y(this.dst),
      AIRLIFT_SPEED,
    );
    const tile = this.flight.tile(this.mg);
    if (tile !== plane.tile()) plane.move(tile);
    if (arrived) this.land(plane);
    else drawSamFire(this.mg, plane);
  }

  private land(plane: Unit) {
    const owner = plane.owner();
    const troops = plane.troops();
    plane.delete(false);
    this.active = false;
    const target = this.mg.owner(this.dst);
    if (target === owner) {
      returnTroopsAt(this.mg, owner, this.dst, troops, true);
      return;
    }
    // The drop zone can vanish mid-flight (a water nuke), or its country
    // become an ally: fly home.
    if (
      !this.mg.isLand(this.dst) ||
      this.mg.isImpassable(this.dst) ||
      (target.isPlayer() &&
        (owner.isFriendly(target as Player) ||
          !owner.canAttackPlayer(target as Player)))
    ) {
      this.flyHome(owner, troops, "events_display.airlift_returned");
      return;
    }
    if (this.takenByAnother(target)) {
      owner.addTroops(troops);
      this.sayTaken(target as Player, troops);
      return;
    }
    if (!canLandOn(this.mg, owner, this.dst)) {
      this.flyHome(owner, troops, "events_display.airlift_carrier_gone");
      return;
    }
    // The drop zone: the paratroopers seize the land around the drop point
    // at once, and a share of them digs in there, so the beachhead holds
    // while the rest attacks from it. Without a counter-attack (or fighters
    // to shoot the plane down), the drop gets a foothold. Walled in on every
    // side, it stands for a while all the same (Bridgehead.ts).
    seizeZone(
      this.mg,
      owner,
      target,
      this.dst,
      troops,
      AIRDROP_RADIUS,
      AIRDROP_HOLD,
    );
  }

  /**
   * Whether a country the order was not for holds the spot now, one not at war
   * with us: like boats, a plane starts no war nobody asked for. For our own
   * land, lost meanwhile, it fights.
   */
  private takenByAnother(holder: Player | TerraNullius): boolean {
    const owner = this.owner_;
    return (
      holder.isPlayer() &&
      this.aimedAt !== undefined &&
      holder.smallID() !== this.aimedAt &&
      owner.smallID() !== this.aimedAt &&
      holder !== owner &&
      !this.mg.wars().atWar(owner, holder as Player)
    );
  }

  private sayTaken(holder: Player, troops: number): void {
    this.mg.displayMessage(
      "events_display.airlift_taken",
      MessageType.ATTACK_CANCELLED,
      this.owner_.id(),
      undefined,
      { name: holder.displayName(), troops: renderTroops(troops) },
      undefined,
      holder.id(),
      this.dst,
    );
  }

  private flyHome(owner: Player, troops: number, why: string): void {
    owner.addTroops(troops);
    this.mg.displayMessage(
      why,
      MessageType.ATTACK_CANCELLED,
      owner.id(),
      undefined,
      { troops: renderTroops(troops) },
    );
  }

  isActive(): boolean {
    return this.active;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    return AirliftSnapshot.write({
      active: this.active,
      owner: w.player(this.owner_),
      dst: this.dst,
      troops: this.troops,
      from: this.from === null ? undefined : w.unit(this.from),
      aimedAt: this.aimedAt,
      init:
        this.mg === undefined
          ? null
          : {
              plane: this.plane === null ? null : w.unit(this.plane),
              x: this.flight.x,
              y: this.flight.y,
            },
    });
  }

  restoreSnapshot(s: AirliftState, r: SnapshotReader): void {
    this.active = s.active;
    this.owner_ = r.player(s.owner);
    this.dst = s.dst;
    this.troops = s.troops;
    this.from = s.from === undefined ? null : r.unit(s.from);
    this.aimedAt = s.aimedAt;
    if (s.init !== null) {
      this.mg = r.game;
      this.plane = s.init.plane === null ? null : r.unit(s.init.plane);
      this.flight = new Flight(s.init.x, s.init.y);
    }
  }
}

const AirliftStateSchema = z.object({
  active: z.boolean(),
  owner: zPlayerRef(),
  dst: zTile(),
  troops: zFinite(),
  /** Absent for the nearest base, and in older snapshots. */
  from: zRef().optional(),
  /** Absent in older snapshots: it lands whoever holds the spot. */
  aimedAt: zInt().optional(),
  init: z
    .object({
      plane: zRef().nullable(),
      x: zFinite(),
      y: zFinite(),
    })
    .nullable(),
});
type AirliftState = z.infer<typeof AirliftStateSchema>;

export const AirliftSnapshot = execSnapshotType({
  name: "Airlift",
  version: 1,
  schema: AirliftStateSchema,
  cls: () => AirliftExecution,
});
