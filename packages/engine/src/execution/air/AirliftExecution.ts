import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { MessageType, UnitType } from "@sovnation/engine-api/game/GameTypes";
import { renderTroops } from "@sovnation/engine-lib/Format";
import { canLandOn } from "@sovnation/engine-lib/game/Continents";
import { worldEventFlagAt } from "@sovnation/engine-lib/game/WorldEvents";
import {
  zFinite,
  zPlayerRef,
  zRef,
  zTile,
} from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { returnTroopsAt } from "../../game/ArmyField";
import { Execution, Game, Player, Unit } from "../../game/Game";
import { worldEvents } from "../../game/WorldEventState";
import { execSnapshotType } from "../../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../../snapshot/SnapshotContext";
import { AttackExecution } from "../AttackExecution";
import { openBridgehead } from "../Bridgehead";
import {
  AIRDROP_HOLD,
  AIRDROP_RADIUS,
  AIRLIFT_SPEED,
  airliftCapacity,
  Flight,
  nearestAirBase,
} from "./AirRules";

/**
 * An airlift: a transport plane takes troops from the nearest airport or
 * carrier (within AIRLIFT_RANGE of the drop point) straight to a land tile,
 * over sea, mountains and ice alike. On its own land they take position
 * around the landing point; anywhere else it lands and attacks from the drop point, like a
 * beach landing. Hostile fighters can shoot it down, troops and all.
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
    if (target !== this.owner_ && !canLandOn(mg, this.owner_, this.dst)) {
      mg.displayMessage(
        "events_display.needs_carrier",
        MessageType.ATTACK_FAILED,
        this.owner_.id(),
      );
      this.active = false;
      return;
    }
    const base = nearestAirBase(mg, this.owner_, this.dst);
    if (base === null) {
      this.active = false;
      return;
    }
    // Volcanic ash: no drop into the cloud, no take-off from under it.
    const events = worldEvents(mg);
    if (
      worldEventFlagAt(mg, events, this.dst, mg.ticks(), "groundsAir") ||
      worldEventFlagAt(mg, events, base.tile(), mg.ticks(), "groundsAir")
    ) {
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
    this.troops = this.owner_.removeTroops(troops);
    this.plane = this.owner_.buildUnit(UnitType.TransportPlane, base.tile(), {
      troops: this.troops,
      targetTile: this.dst,
    });
    this.flight = Flight.from(mg, base.tile());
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
    if (!canLandOn(this.mg, owner, this.dst)) {
      this.flyHome(owner, troops, "events_display.airlift_carrier_gone");
      return;
    }
    // The drop zone: the paratroopers seize the land around the drop point
    // at once, and a share of them digs in there, so the beachhead holds
    // while the rest attacks from it. Without a counter-attack (or fighters
    // to shoot the plane down), the drop gets a foothold. Walled in on every
    // side, it stands for a while all the same (Bridgehead.ts).
    owner.conquer(this.dst);
    const zone: TileRef[] = [this.dst];
    const r = AIRDROP_RADIUS;
    const x0 = this.mg.x(this.dst);
    const y0 = this.mg.y(this.dst);
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy > r * r) continue;
        const x = x0 + dx;
        const y = y0 + dy;
        if (!this.mg.isValidCoord(x, y)) continue;
        const t = this.mg.ref(x, y);
        if (!this.mg.isLand(t) || this.mg.isImpassable(t)) continue;
        if (this.mg.owner(t) !== target) continue;
        owner.conquer(t);
        zone.push(t);
      }
    }
    if (target.isPlayer()) openBridgehead(this.mg, owner, this.dst);
    const hold = Math.floor(troops * AIRDROP_HOLD);
    returnTroopsAt(this.mg, owner, this.dst, hold, true);
    // The others attack from the edge of the zone (its middle no longer
    // touches the target's land).
    const edge =
      zone.find((t) =>
        this.mg.neighbors(t).some((n) => this.mg.owner(n) === target),
      ) ?? this.dst;
    this.mg.addExecution(
      new AttackExecution(troops - hold, owner, target.id(), edge, false),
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
