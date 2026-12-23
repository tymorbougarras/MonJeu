import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  MessageType,
  Structures,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { renderTroops } from "@sovnation/engine-lib/Format";
import {
  DEPTH_CHARGE_FACTOR,
  DUEL_DAMAGE_PERCENT,
  WARSHIP_SONAR_RANGE,
} from "@sovnation/engine-lib/game/Balance";
import { COASTAL_BATTERY_BOAT_LOSS } from "@sovnation/engine-lib/game/CoastalBattery";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import {
  zInt,
  zPlayerRef,
  zRandom,
  zRef,
  zTile,
} from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { Execution, Game, Player, Unit } from "../game/Game";
import { PathFinding } from "../pathfinding/PathFinder";
import { PathStatus, SteppingPathFinder } from "../pathfinding/types";
import { execSnapshotType } from "../snapshot/ExecutionSnapshot";
import {
  AirPathFinderSchema,
  airPathFinderState,
  restoreAirPathFinder,
} from "../snapshot/PathfinderSnapshots";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../snapshot/SnapshotContext";
import { shellBuilding } from "./strike/ShoreFire";
import { shipSeed } from "./utils/NavalFormation";

/** How far short of the merchant a warning shot falls (tiles). */
const WARNING_SHORT = 5;

export class ShellExecution implements Execution {
  private active = true;
  private pathFinder: SteppingPathFinder<TileRef>;
  private shell: Unit | undefined;
  private mg: Game;
  private destroyAtTick: number = -1;
  private random: PseudoRandom;
  /** Where its target was last seen: a submarine that dived is lost there. */
  private lostAt: TileRef | null = null;

  constructor(
    private spawn: TileRef,
    private _owner: Player,
    private ownerUnit: Unit,
    private target: Unit,
    /**
     * SovNation: a fixed hit (a fighter's bomb, a submarine's torpedo, a
     * coastal battery's shell) instead of the rolled shell damage.
     */
    private damage?: number,
    /**
     * SovNation: a shot across the bow of a merchant. It falls in the water
     * just short of it and hurts nobody.
     */
    private isWarning = false,
  ) {}

  init(mg: Game, ticks: number): void {
    this.pathFinder = PathFinding.Air(mg);
    this.mg = mg;
    // Shells of the same moment roll apart, or every duel would be a draw.
    this.random = new PseudoRandom(shipSeed(mg.ticks(), this.ownerUnit.id()));
  }

  tick(ticks: number): void {
    this.shell ??= this._owner.buildUnit(UnitType.Shell, this.spawn, {});
    if (!this.shell.isActive()) {
      this.active = false;
      return;
    }
    if (
      !this.target.isActive() ||
      this.target.owner() === this.shell.owner() ||
      this.isShooterSunk() ||
      (this.destroyAtTick !== -1 && this.mg.ticks() >= this.destroyAtTick)
    ) {
      this.shell.delete(false);
      this.active = false;
      return;
    }

    if (this.destroyAtTick === -1 && !this.ownerUnit.isActive()) {
      this.destroyAtTick = this.mg.ticks() + this.mg.config().shellLifetime();
    }

    if (
      this.target.type() === UnitType.Submarine &&
      !this.target.isTargetable()
    ) {
      this.lostAt ??= this.target.tile();
    } else {
      this.lostAt = null;
    }
    for (let i = 0; i < 3; i++) {
      if (this.isWarning && this.isAcrossItsBow()) {
        this.shell.delete(false);
        this.active = false;
        return;
      }
      const result = this.pathFinder.next(
        this.shell.tile(),
        this.lostAt ?? this.target.tile(),
      );
      if (result.status === PathStatus.COMPLETE) {
        this.active = false;
        if (this.lostAt !== null) {
          // Into the water.
          this.shell.delete(false);
          return;
        }
        const targetType = this.target.type();
        const targetWasActive = this.target.isActive();
        if (Structures.has(targetType)) {
          shellBuilding(this.mg, this.target);
        } else if (
          targetType === UnitType.TransportShip &&
          this.ownerUnit.type() === UnitType.CoastalBattery
        ) {
          this.woundBoat();
        } else {
          this.target.modifyHealth(
            -this.effectOnTarget(),
            this._owner,
            this.ownerUnit,
          );
        }
        this.keepsWarGoing();
        // Award veterancy to the firing warship when this shell lands the
        // killing blow on an enemy warship or transport ship.
        if (
          targetWasActive &&
          !this.target.isActive() &&
          this.ownerUnit.isActive() &&
          this.ownerUnit.type() === UnitType.Warship
        ) {
          this.ownerUnit.recordKill(targetType);
        }
        this.shell.setReachedTarget();
        this.shell.delete(false);
        return;
      } else if (result.status === PathStatus.NEXT) {
        this.shell.move(result.node);
      }
    }
  }

  private isAcrossItsBow(): boolean {
    const d = this.mg.euclideanDistSquared(
      this.shell!.tile(),
      this.target.tile(),
    );
    return d <= WARNING_SHORT * WARNING_SHORT;
  }

  /**
   * Between warships, the one that sinks takes its last shells with it: the
   * other has won. They used to sink each other almost every time.
   */
  private isShooterSunk(): boolean {
    return (
      this.ownerUnit.type() === UnitType.Warship &&
      this.target.type() === UnitType.Warship &&
      !this.ownerUnit.isActive()
    );
  }

  /** A hit in a war keeps it going; alone, it starts none. */
  private keepsWarGoing(): void {
    const wars = this.mg.wars();
    const victim = this.target.owner();
    if (wars.atWar(this._owner, victim)) {
      wars.hostile(this._owner, victim, this.mg.ticks());
    }
  }

  /**
   * SovNation: a coastal battery's shell on a boat costs it part of its
   * troops. A boat has no hull: any other hit sinks it with all hands.
   */
  private woundBoat(): void {
    const boat = this.target;
    const left = Math.floor(boat.troops() * (1 - COASTAL_BATTERY_BOAT_LOSS));
    if (left < 1) {
      boat.modifyHealth(-this.effectOnTarget(), this._owner, this.ownerUnit);
      return;
    }
    const lost = boat.troops() - left;
    boat.setTroops(left);
    this.mg.displayMessage(
      "events_display.boat_shelled",
      MessageType.ATTACK_FAILED,
      boat.owner().id(),
      undefined,
      { name: this._owner.displayName(), troops: renderTroops(lost) },
      boat.id(),
      this._owner.id(),
    );
  }

  private effectOnTarget(): number {
    if (this.damage !== undefined) return this.damage;
    const { damage } = this.mg.config().unitInfo(UnitType.Shell);
    const baseDamage = damage ?? 250;

    const roll = this.random.nextInt(1, 6);
    let damageMultiplier = (roll - 1) * 25 + 200;

    // Veteran warships hit harder — scale the (integer) multiplier by the firing
    // unit's veterancy. Integer percent math keeps the engine float-free.
    const veterancy = this.ownerUnit.veterancy();
    if (veterancy > 0) {
      const bonusPercent = this.mg.config().warshipVeterancyShellDamageBonus();
      damageMultiplier = Math.floor(
        (damageMultiplier * (100 + veterancy * bonusPercent)) / 100,
      );
    }

    const hit = Math.round((baseDamage / 250) * damageMultiplier);
    return Math.round((hit * this.duelPercent()) / 100);
  }

  /** Between warships, and on submarines, a fight lasts (Balance.ts). */
  private duelPercent(): number {
    if (this.ownerUnit.type() !== UnitType.Warship) return 100;
    switch (this.target.type()) {
      case UnitType.Warship:
        return DUEL_DAMAGE_PERCENT;
      case UnitType.Submarine:
        return this.mg.euclideanDistSquared(
          this.ownerUnit.tile(),
          this.target.tile(),
        ) <=
          WARSHIP_SONAR_RANGE * WARSHIP_SONAR_RANGE
          ? DUEL_DAMAGE_PERCENT * DEPTH_CHARGE_FACTOR
          : DUEL_DAMAGE_PERCENT;
      default:
        return 100;
    }
  }

  public getEffectOnTargetForTesting(): number {
    return this.effectOnTarget();
  }

  isActive(): boolean {
    return this.active;
  }
  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    return ShellExecutionSnapshot.write({
      active: this.active,
      // mg, the pathfinder and the PRNG are all set by init.
      init:
        this.mg === undefined
          ? null
          : {
              pathFinder: airPathFinderState(this.pathFinder),
              random: w.random(this.random),
            },
      shell: this.shell === undefined ? null : w.unit(this.shell),
      destroyAtTick: this.destroyAtTick,
      spawn: this.spawn,
      owner: w.player(this._owner),
      ownerUnit: w.unit(this.ownerUnit),
      target: w.unit(this.target),
      damage: this.damage ?? null,
      ...(this.lostAt === null ? {} : { lostAt: this.lostAt }),
      ...(this.isWarning ? { isWarning: true } : {}),
    });
  }

  restoreSnapshot(s: ShellState, r: SnapshotReader): void {
    this.active = s.active;
    if (s.init !== null) {
      this.mg = r.game;
      this.pathFinder = restoreAirPathFinder(r.game, s.init.pathFinder);
      this.random = r.random(s.init.random);
    }
    if (s.shell !== null) this.shell = r.unit(s.shell);
    this.destroyAtTick = s.destroyAtTick;
    this.spawn = s.spawn;
    this._owner = r.player(s.owner);
    this.ownerUnit = r.unit(s.ownerUnit);
    this.target = r.unit(s.target);
    this.damage = s.damage ?? undefined;
    this.lostAt = s.lostAt ?? null;
    this.isWarning = s.isWarning ?? false;
  }
}

const ShellStateSchema = z.object({
  active: z.boolean(),
  init: z
    .object({ pathFinder: AirPathFinderSchema, random: zRandom() })
    .nullable(),
  shell: zRef().nullable(),
  destroyAtTick: zInt(),
  spawn: zTile(),
  owner: zPlayerRef(),
  ownerUnit: zRef(),
  target: zRef(),
  /** Absent in snapshots from before fixed hits existed. */
  damage: zInt().nullable().optional(),
  lostAt: zTile().optional(),
  isWarning: z.boolean().optional(),
});
type ShellState = z.infer<typeof ShellStateSchema>;

export const ShellExecutionSnapshot = execSnapshotType({
  name: "Shell",
  version: 1,
  schema: ShellStateSchema,
  cls: () => ShellExecution,
});
