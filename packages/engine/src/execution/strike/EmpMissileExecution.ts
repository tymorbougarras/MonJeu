import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  MessageType,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { renderTroops } from "@sovnation/engine-lib/Format";
import {
  EMP_ARC_SHARE,
  EMP_CITY_FACTOR,
  EMP_CITY_MAX_SHARE,
  EMP_CITY_RETURN_SHARE,
  EMP_OFF_TICKS,
  EMP_POST_TICKS,
  EMP_RELATION,
  EMP_SAM_TICKS,
  EMP_SPEED,
} from "@sovnation/engine-lib/game/EmpRules";
import {
  zFinite,
  zInt,
  zPlayerRef,
  zRef,
} from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import type { Execution, Game, Player, Unit } from "../../game/Game";
import { UniversalPathFinding } from "../../pathfinding/PathFinder";
import { execSnapshotType } from "../../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../../snapshot/SnapshotContext";
import { isHostile } from "../air/AirRules";
import { SAMMissileExecution } from "../SAMMissileExecution";
import { empBlock, empsInFlightAt, planEmpShot } from "./EmpShot";

/** It looks out for whoever could stop it every this many ticks. */
const COVER_CHECK_INTERVAL = 3;

/**
 * SovNation: one EMP missile, from its launch to the moment the soldiers of
 * the city it switched off are back (rules: engine-lib/game/EmpRules.ts).
 *
 * Missile launchers and defence posts of whoever it is aimed at shoot it down.
 * The missile looks for them, as planes do (air/SamCover.ts), so a world
 * without any in flight pays nothing.
 */
export class EmpMissileExecution implements Execution {
  private active = true;
  private mg: Game;
  private missile: Unit | null = null;
  /** Once it has hit a city: whose soldiers are cut off, and how many. */
  private city: Unit | null = null;
  private victim: Player | null = null;
  private stranded = 0;

  constructor(
    private player: Player,
    private dst: TileRef,
    /** No launch once this many buildings of the same country are aimed at, its own volley aside (null: no limit). */
    private atMost: number | null = null,
  ) {}

  init(mg: Game, _ticks: number): void {
    this.mg = mg;
  }

  tick(ticks: number): void {
    if (this.city !== null) {
      this.reunite();
    } else if (this.missile === null) {
      this.launch(ticks);
    } else {
      this.fly(this.missile, ticks);
    }
  }

  private launch(ticks: number): void {
    const { mg, player } = this;
    if (player.canBuild(UnitType.EmpMissile, this.dst) === false) {
      this.active = false;
      return;
    }
    const shot = planEmpShot(mg, player, this.dst);
    if (!("launcher" in shot)) {
      this.active = false;
      return;
    }
    const { launcher, target } = shot;
    if (
      this.atMost !== null &&
      empsInFlightAt(mg, target.owner(), { at: target, by: player }) >=
        this.atMost
    ) {
      this.active = false;
      return;
    }
    this.dst = target.tile();
    const trajectory =
      UniversalPathFinding.Parabola(mg, {
        increment: EMP_SPEED,
        arcShare: EMP_ARC_SHARE,
      }).findPath(launcher.tile(), this.dst) ?? [];
    // buildUnit makes it an act of war, as for any bomb.
    this.missile = player.buildUnit(UnitType.EmpMissile, launcher.tile(), {
      targetTile: this.dst,
      targetUnit: target,
      trajectory,
    });
    launcher.noteEmpFired();
    player.noteEmpShot();
    target.owner().updateRelation(player, EMP_RELATION);
    mg.recordMotionPlan({
      kind: "grid",
      unitId: this.missile.id(),
      planId: 1,
      startTick: ticks + 1,
      ticksPerStep: 1,
      path: trajectory,
    });
  }

  private fly(missile: Unit, ticks: number): void {
    if (!missile.isActive()) {
      this.active = false;
      return;
    }
    const path = missile.trajectory();
    const next = missile.trajectoryIndex() + 1;
    if (next < path.length) {
      missile.setTrajectoryIndex(next);
      missile.move(path[next]);
      if ((ticks + missile.id()) % COVER_CHECK_INTERVAL === 0) {
        this.drawFire(missile);
      }
      if (next < path.length - 1) return;
    }
    missile.setReachedTarget();
    missile.delete(false);
    this.hit(missile.targetUnit());
  }

  /**
   * The nearest launcher or defence post that can still stop it does, with a
   * shot kept for this: a launcher's bombs never go through for a small
   * missile fired just before.
   */
  private drawFire(missile: Unit): void {
    if (missile.targetedBySAM()) return;
    const { mg } = this;
    const victim = missile.targetUnit()?.owner();
    if (victim === undefined) return;
    const now = mg.ticks();
    const guards = mg.nearbyUnits(missile.tile(), mg.config().maxSamRange(), [
      UnitType.SAMLauncher,
      UnitType.DefensePost,
    ]);
    guards.sort(
      (a, b) => a.distSquared - b.distSquared || a.unit.id() - b.unit.id(),
    );
    for (const { unit, distSquared } of guards) {
      const sam = unit.type() === UnitType.SAMLauncher;
      const range = sam
        ? mg.config().dynamicSamRange(unit, now)
        : mg.config().defensePostRange();
      if (distSquared > range * range || unit.empGuardReadyAt() > now) continue;
      const owner = unit.owner();
      if (owner !== victim && !owner.isFriendly(victim)) continue;
      if (!isHostile(owner, missile.owner())) continue;
      const meeting = this.meetingPoint(missile, unit.tile());
      if (meeting === null) continue;
      unit.setEmpGuardReadyAt(
        now + (sam ? Math.ceil(EMP_SAM_TICKS / unit.level()) : EMP_POST_TICKS),
      );
      missile.setTargetedBySAM(true);
      mg.addExecution(
        new SAMMissileExecution(unit.tile(), owner, unit, missile, meeting),
      );
      return;
    }
  }

  /** Where a shot from `from` meets it, or null when it lands before that. */
  private meetingPoint(missile: Unit, from: TileRef): TileRef | null {
    const path = missile.trajectory();
    const at = missile.trajectoryIndex();
    const speed = this.mg.config().defaultSamMissileSpeed();
    // The shot leaves a tick from now, and one before the impact is the last.
    for (let i = at + 2; i < path.length - 1; i++) {
      const reach = (i - at - 1) * speed;
      if (this.mg.manhattanDist(from, path[i]) <= reach) return path[i];
    }
    return null;
  }

  /** It breaks nothing: `target` just stops working for a while. */
  private hit(target: Unit | undefined): void {
    this.active = false;
    const { mg, player } = this;
    if (target === undefined || !target.isActive()) return;
    // Another one got there first, it changed hands, a peace was signed…
    if (empBlock(mg, player, target) !== null) return;
    const victim = target.owner();
    const before = mg.config().maxTroops(victim);
    target.disable(EMP_OFF_TICKS);
    if (target.type() === UnitType.City) {
      const lost = (before - mg.config().maxTroops(victim)) / before;
      const share = Math.min(EMP_CITY_MAX_SHARE, lost * EMP_CITY_FACTOR);
      this.stranded = victim.removeTroops(victim.troops() * share);
    }
    if (this.stranded > 0) {
      this.city = target;
      this.victim = victim;
      this.active = true;
    }
    this.report(target, victim);
  }

  /** Most of the soldiers a city was cut from come back with it. */
  private reunite(): void {
    const city = this.city!;
    const victim = this.victim!;
    const waiting =
      city.isActive() && city.owner() === victim && city.isConverting();
    if (waiting) return;
    this.active = false;
    if (!victim.isAlive()) return;
    // Its other cities may be dark for now: they still house everyone.
    const config = this.mg.config();
    const room = config.housedTroops(victim) - config.heldTroops(victim);
    victim.addTroops(
      Math.max(0, Math.min(this.stranded * EMP_CITY_RETURN_SHARE, room)),
    );
  }

  private report(target: Unit, victim: Player): void {
    const { mg, player } = this;
    const params = {
      unit: `unit_type.${target.type().toLowerCase().replace(/ /g, "_")}`,
      seconds: EMP_OFF_TICKS / 10,
    };
    if (player.type() === PlayerType.Human) {
      mg.displayMessage(
        "events_display.emp_missile_landed",
        MessageType.CAPTURED_ENEMY_UNIT,
        player.id(),
        undefined,
        { ...params, name: victim.displayName() },
        undefined,
        victim.id(),
        target.tile(),
      );
    }
    if (victim.type() === PlayerType.Human) {
      mg.displayMessage(
        this.stranded > 0
          ? "events_display.emp_missile_hit_city"
          : "events_display.emp_missile_hit",
        MessageType.UNIT_DESTROYED,
        victim.id(),
        undefined,
        {
          ...params,
          name: player.displayName(),
          troops: renderTroops(this.stranded),
        },
        undefined,
        player.id(),
        target.tile(),
      );
    }
  }

  isActive(): boolean {
    return this.active;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    return EmpMissileSnapshot.write({
      active: this.active,
      initialized: this.mg !== undefined,
      player: w.player(this.player),
      dst: this.dst,
      atMost: this.atMost,
      missile: w.unitOrNull(this.missile),
      city: w.unitOrNull(this.city),
      victim: w.playerOrNull(this.victim),
      stranded: this.stranded,
    });
  }

  restoreSnapshot(s: EmpMissileState, r: SnapshotReader): void {
    this.active = s.active;
    if (s.initialized) this.mg = r.game;
    this.player = r.player(s.player);
    this.dst = s.dst;
    this.atMost = s.atMost;
    this.missile = r.unitOrNull(s.missile);
    this.city = r.unitOrNull(s.city);
    this.victim = r.playerOrNull(s.victim);
    this.stranded = s.stranded;
  }
}

const EmpMissileStateSchema = z.object({
  active: z.boolean(),
  initialized: z.boolean(),
  player: zPlayerRef(),
  // Unvalidated until the launch checks it.
  dst: zInt(),
  atMost: zInt().nullable(),
  missile: zRef().nullable(),
  city: zRef().nullable(),
  victim: zPlayerRef().nullable(),
  stranded: zFinite(),
});
type EmpMissileState = z.infer<typeof EmpMissileStateSchema>;

export const EmpMissileSnapshot = execSnapshotType({
  name: "EmpMissile",
  version: 1,
  schema: EmpMissileStateSchema,
  cls: () => EmpMissileExecution,
});
