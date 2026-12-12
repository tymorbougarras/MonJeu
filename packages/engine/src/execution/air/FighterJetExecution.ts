import { MessageType, UnitType } from "@sovnation/engine-api/game/GameTypes";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import {
  zFinite,
  zPlayerRef,
  zRandom,
  zRef,
} from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { Execution, Game, Player, Unit } from "../../game/Game";
import { execSnapshotType } from "../../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../../snapshot/SnapshotContext";
import {
  AIR_UNITS,
  FIGHTER_ENGAGE_DIST,
  FIGHTER_PATROL_RADIUS,
  FIGHTER_SIGHT,
  FIGHTER_SPEED,
  FIGHTER_ZONE,
  Flight,
  isHostile,
} from "./AirRules";

/**
 * A fighter bound to its base (an airport or a carrier). It patrols random
 * waypoints around the base and hunts hostile planes that enter its zone,
 * never leaving it. Cargo and transport planes it catches are shot down; a
 * dogfight between two fighters is a coin toss. It crashes when its base
 * is lost.
 */
export class FighterJetExecution implements Execution {
  private active = true;
  private mg: Game;
  private random: PseudoRandom;
  private jet: Unit | null = null;
  private flight = new Flight(0, 0);
  private waypoint: Flight | null = null;
  private target: Unit | null = null;

  constructor(
    private owner_: Player,
    private base: Unit,
  ) {}

  init(mg: Game, ticks: number): void {
    this.mg = mg;
    this.random = new PseudoRandom(ticks * 31 + this.base.id());
    const spawn = this.owner_.canBuild(UnitType.FighterJet, this.base.tile());
    if (spawn === false) {
      this.active = false;
      return;
    }
    this.jet = this.owner_.buildUnit(UnitType.FighterJet, spawn, {
      targetUnit: this.base,
    });
    this.flight = Flight.from(mg, spawn);
  }

  tick(ticks: number): void {
    const jet = this.jet;
    if (jet === null || !jet.isActive()) {
      this.active = false;
      return;
    }
    if (!this.base.isActive() || this.base.owner() !== jet.owner()) {
      // No base to come back to.
      jet.delete(false);
      this.active = false;
      return;
    }
    if (this.target !== null && !this.validTarget(this.target)) {
      this.target = null;
    }
    if (this.target === null && ticks % 3 === 0) {
      this.target = this.findTarget();
    }

    if (this.target !== null) {
      const t = this.target.tile();
      this.flight.stepToward(this.mg.x(t), this.mg.y(t), FIGHTER_SPEED);
      this.moveJet();
      if (
        this.mg.euclideanDistSquared(jet.tile(), t) <=
        FIGHTER_ENGAGE_DIST * FIGHTER_ENGAGE_DIST
      ) {
        this.engage(this.target);
      }
      return;
    }

    this.waypoint ??= this.pickWaypoint();
    if (
      this.flight.stepToward(
        this.waypoint.x,
        this.waypoint.y,
        FIGHTER_SPEED * 0.6,
      )
    ) {
      this.waypoint = null;
    }
    this.moveJet();
  }

  private moveJet() {
    const tile = this.flight.tile(this.mg);
    if (tile !== this.jet!.tile()) this.jet!.move(tile);
  }

  private inZone(unit: Unit): boolean {
    return (
      this.mg.euclideanDistSquared(unit.tile(), this.base.tile()) <=
      FIGHTER_ZONE * FIGHTER_ZONE
    );
  }

  private validTarget(unit: Unit): boolean {
    const owner = this.jet!.owner();
    if (!unit.isActive() || !isHostile(owner, unit.owner())) return false;
    // Like warships with trade ships: a cargo plane flying to our airport,
    // or an ally's, is trade, not a target.
    if (unit.type() === UnitType.CargoPlane) {
      const dst = unit.targetUnit()?.owner();
      if (dst !== undefined && (dst === owner || owner.isFriendly(dst))) {
        return false;
      }
    }
    return this.inZone(unit);
  }

  private findTarget(): Unit | null {
    let best: Unit | null = null;
    let bestD = Infinity;
    for (const { unit, distSquared } of this.mg.nearbyUnits(
      this.jet!.tile(),
      FIGHTER_SIGHT,
      AIR_UNITS,
    )) {
      if (unit === this.jet || !this.validTarget(unit)) continue;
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

  private pickWaypoint(): Flight {
    const bx = this.mg.x(this.base.tile());
    const by = this.mg.y(this.base.tile());
    const r = FIGHTER_PATROL_RADIUS;
    const x = Math.min(
      this.mg.width() - 1,
      Math.max(0, bx + this.random.nextInt(-r, r + 1)),
    );
    const y = Math.min(
      this.mg.height() - 1,
      Math.max(0, by + this.random.nextInt(-r, r + 1)),
    );
    return new Flight(x, y);
  }

  private engage(target: Unit) {
    const jet = this.jet!;
    this.target = null;
    if (target.type() === UnitType.FighterJet) {
      // Dogfight: one of the two goes down.
      const loser = this.random.chance(2) ? target : jet;
      const winner = loser === jet ? target.owner() : jet.owner();
      this.shotDown(loser, winner);
      if (loser === jet) this.active = false;
      return;
    }
    this.shotDown(target, jet.owner());
  }

  private shotDown(unit: Unit, by: Player) {
    if (unit.type() === UnitType.TransportPlane) {
      this.mg.displayMessage(
        "events_display.transport_plane_shot_down",
        MessageType.UNIT_DESTROYED,
        unit.owner().id(),
        undefined,
        { name: by.displayName() },
      );
    }
    unit.delete(false, by);
  }

  isActive(): boolean {
    return this.active;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    return FighterJetSnapshot.write({
      active: this.active,
      owner: w.player(this.owner_),
      base: w.unit(this.base),
      init:
        this.mg === undefined
          ? null
          : {
              random: w.random(this.random),
              jet: this.jet === null ? null : w.unit(this.jet),
              x: this.flight.x,
              y: this.flight.y,
              waypoint:
                this.waypoint === null
                  ? null
                  : { x: this.waypoint.x, y: this.waypoint.y },
              target: this.target === null ? null : w.unit(this.target),
            },
    });
  }

  restoreSnapshot(s: FighterJetState, r: SnapshotReader): void {
    this.active = s.active;
    this.owner_ = r.player(s.owner);
    this.base = r.unit(s.base);
    if (s.init !== null) {
      this.mg = r.game;
      this.random = r.random(s.init.random);
      this.jet = s.init.jet === null ? null : r.unit(s.init.jet);
      this.flight = new Flight(s.init.x, s.init.y);
      this.waypoint =
        s.init.waypoint === null
          ? null
          : new Flight(s.init.waypoint.x, s.init.waypoint.y);
      this.target = s.init.target === null ? null : r.unit(s.init.target);
    }
  }
}

const FighterJetStateSchema = z.object({
  active: z.boolean(),
  owner: zPlayerRef(),
  base: zRef(),
  init: z
    .object({
      random: zRandom(),
      jet: zRef().nullable(),
      x: zFinite(),
      y: zFinite(),
      waypoint: z.object({ x: zFinite(), y: zFinite() }).nullable(),
      target: zRef().nullable(),
    })
    .nullable(),
});
type FighterJetState = z.infer<typeof FighterJetStateSchema>;

export const FighterJetSnapshot = execSnapshotType({
  name: "FighterJet",
  version: 1,
  schema: FighterJetStateSchema,
  cls: () => FighterJetExecution,
});
