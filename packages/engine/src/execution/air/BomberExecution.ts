import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  MessageType,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  BOMB_SPREAD,
  BOMBER_REARM_SECONDS,
  BOMBER_SPEED,
} from "@sovnation/engine-lib/game/StrikeRules";
import {
  zFinite,
  zInt,
  zPlayerRef,
  zRef,
} from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { Execution, Game, Player, Unit } from "../../game/Game";
import { isGrounded } from "../../game/influence/Embargo";
import { execSnapshotType } from "../../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../../snapshot/SnapshotContext";
import {
  bombImpact,
  noToll,
  reportBombs,
  resentStrike,
  strikeTarget,
  strikeTargets,
} from "../strike/Strike";
import { Flight, freeHangar, isHome } from "./AirRules";
import { drawSamFire } from "./SamCover";

/**
 * A bomber: bought like a ship, based at an airport or on a carrier. It
 * waits in its hangar, out of reach, until a bomb run (BombRunExecution)
 * gives it a target; then it flies there, drops its load (Strike.ts) and
 * flies home to rearm for BOMBER_REARM_SECONDS. In flight, missile launchers
 * and carriers' fighters shoot it down. Without its base it moves to another
 * one with room, or is lost.
 */
export class BomberExecution implements Execution {
  private active = true;
  private mg: Game;
  private bomber: Unit | null = null;
  private flight = new Flight(0, 0);
  private phase: "parked" | "out" | "back" = "parked";
  /** Whose land it left to bomb (small id); null for the ice. */
  private aimedAt: number | null | undefined;
  /** Its load, one tick in the air: what the screen shows of the impact. */
  private load: Unit | null = null;

  constructor(
    private owner_: Player,
    /** Where it is wanted: the base nearest to it takes it in. */
    private near: TileRef,
    /** Given, not bought (the test panel): no price, no date. */
    private gift = false,
  ) {}

  init(mg: Game, _ticks: number): void {
    this.mg = mg;
    const base = freeHangar(mg, this.owner_, this.near);
    if (
      base === null ||
      (!this.gift && this.owner_.canBuild(UnitType.Bomber, this.near) === false)
    ) {
      this.active = false;
      return;
    }
    this.bomber = this.owner_.buildUnit(
      UnitType.Bomber,
      base.tile(),
      { targetUnit: base },
      this.gift,
    );
    this.bomber.setTargetable(false);
    this.flight = Flight.from(mg, base.tile());
  }

  tick(ticks: number): void {
    if (this.load !== null) {
      if (this.load.isActive()) {
        this.load.setReachedTarget();
        this.load.delete(false);
      }
      this.load = null;
    }
    const bomber = this.bomber;
    if (bomber === null || !bomber.isActive()) {
      this.active = false;
      return;
    }
    if (!isHome(bomber) && !this.findNewHome(bomber)) return;
    if (this.phase === "parked") this.wait(bomber, ticks);
    else this.fly(bomber);
  }

  private wait(bomber: Unit, ticks: number): void {
    // A carrier takes its bombers along.
    const home = bomber.targetUnit()!.tile();
    if (bomber.tile() !== home) bomber.move(home);
    const since = bomber.missileTimerQueue()[0];
    if (since !== undefined && ticks - since >= BOMBER_REARM_SECONDS * 10) {
      bomber.reloadMissile();
    }
    if (bomber.targetTile() === undefined) return;
    // SovNation: no fuel (an embargo): it stays on the ground.
    if (isGrounded(this.mg, bomber.owner())) {
      bomber.setTargetTile(undefined);
      return;
    }
    this.phase = "out";
    this.aimedAt =
      strikeTarget(this.mg, bomber.owner(), bomber.targetTile()!)?.smallID() ??
      null;
    this.flight = Flight.from(this.mg, home);
    bomber.launch();
    bomber.setTargetable(true);
  }

  private fly(bomber: Unit): void {
    const target = bomber.targetTile();
    if (
      this.phase === "out" &&
      (target === undefined ||
        isGrounded(this.mg, bomber.owner()) ||
        // At sea it goes for the ice, broken or not since.
        (this.mg.isLand(target) &&
          strikeTarget(this.mg, bomber.owner(), target) === null))
    ) {
      // Nothing to bomb any more: a friend now, or our own land.
      this.turnHome(bomber);
    } else if (this.phase === "out" && this.takenByAnother(bomber, target!)) {
      this.turnHome(bomber);
    }
    const dst = this.phase === "out" ? target! : bomber.targetUnit()!.tile();
    const arrived = this.flight.bankToward(
      this.mg.x(dst),
      this.mg.y(dst),
      BOMBER_SPEED,
    );
    const tile = this.flight.tile(this.mg);
    if (tile !== bomber.tile()) bomber.move(tile);
    drawSamFire(this.mg, bomber);
    if (!arrived) return;
    if (this.phase === "out") {
      this.bomb(bomber, dst);
      this.turnHome(bomber);
      return;
    }
    // Down: the rearming starts now, whatever the flight took.
    this.phase = "parked";
    while (bomber.missileTimerQueue().length > 0) bomber.reloadMissile();
    bomber.launch();
    bomber.setTargetable(false);
  }

  /** A country it did not leave to bomb, and is not at war with us, holds the
   *  target now: whether it is so, and says it. */
  private takenByAnother(bomber: Unit, target: TileRef): boolean {
    if (typeof this.aimedAt !== "number") return false;
    const owner = bomber.owner();
    const holder = strikeTarget(this.mg, owner, target);
    if (
      holder === null ||
      holder.smallID() === this.aimedAt ||
      this.mg.wars().atWar(owner, holder)
    ) {
      return false;
    }
    if (owner.type() === PlayerType.Human) {
      this.mg.displayMessage(
        "events_display.bomber_target_taken",
        MessageType.ATTACK_CANCELLED,
        owner.id(),
        undefined,
        { name: holder.displayName(), count: 1 },
        undefined,
        holder.id(),
        target,
      );
    }
    return true;
  }

  private turnHome(bomber: Unit): void {
    this.phase = "back";
    bomber.setTargetTile(undefined);
    bomber.touch();
  }

  private bomb(bomber: Unit, dst: TileRef): void {
    const mg = this.mg;
    const by = bomber.owner();
    const victim = strikeTarget(mg, by, dst);
    if (victim === null) {
      if (mg.isLand(dst)) return;
      this.load = by.buildUnit(UnitType.CruiseMissile, dst, {
        targetTile: dst,
      });
      bombImpact(mg, by, dst, null, noToll());
      return;
    }
    const toll = noToll();
    const building =
      strikeTargets(mg, victim, dst, BOMB_SPREAD, false).find(
        (b) => b.tile() === dst,
      ) ?? null;
    this.load = by.buildUnit(UnitType.CruiseMissile, dst, { targetTile: dst });
    bombImpact(mg, by, dst, building, toll);
    resentStrike(victim, by);
    reportBombs(mg, by, victim, toll, dst);
  }

  /** Its base is gone: another one with room, or it is lost. */
  private findNewHome(bomber: Unit): boolean {
    const base = freeHangar(this.mg, bomber.owner(), bomber.tile());
    if (base !== null) {
      bomber.setTargetUnit(base);
      if (this.phase === "parked") {
        this.phase = "back";
        this.flight = Flight.from(this.mg, bomber.tile());
        bomber.setTargetable(true);
      }
      return true;
    }
    this.mg.displayMessage(
      "events_display.bomber_no_base",
      MessageType.UNIT_DESTROYED,
      bomber.owner().id(),
    );
    bomber.delete(false);
    this.active = false;
    return false;
  }

  isActive(): boolean {
    return this.active;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    return BomberSnapshot.write({
      active: this.active,
      initialized: this.mg !== undefined,
      owner: w.player(this.owner_),
      near: this.near,
      gift: this.gift ? true : undefined,
      bomber: this.bomber === null ? null : w.unit(this.bomber),
      x: this.flight.x,
      y: this.flight.y,
      hx: this.flight.hx,
      hy: this.flight.hy,
      phase: this.phase,
      aimedAt: this.aimedAt,
      load: this.load === null ? null : w.unit(this.load),
    });
  }

  restoreSnapshot(s: BomberState, r: SnapshotReader): void {
    this.active = s.active;
    if (s.initialized) this.mg = r.game;
    this.owner_ = r.player(s.owner);
    this.near = s.near;
    this.gift = s.gift ?? false;
    this.bomber = s.bomber === null ? null : r.unit(s.bomber);
    this.flight = new Flight(s.x, s.y, s.hx ?? 0, s.hy ?? 0);
    this.phase = s.phase;
    this.aimedAt = s.aimedAt;
    this.load = s.load === null ? null : r.unit(s.load);
  }
}

const BomberStateSchema = z.object({
  active: z.boolean(),
  initialized: z.boolean(),
  owner: zPlayerRef(),
  // Unvalidated until init() checks it.
  near: zInt(),
  gift: z.boolean().optional(),
  bomber: zRef().nullable(),
  x: zFinite(),
  y: zFinite(),
  // Absent in snapshots from before planes banked.
  hx: zFinite().optional(),
  hy: zFinite().optional(),
  phase: z.enum(["parked", "out", "back"]),
  // Absent in older snapshots: it bombs whoever holds the target.
  aimedAt: zInt().nullable().optional(),
  load: zRef().nullable(),
});
type BomberState = z.infer<typeof BomberStateSchema>;

export const BomberSnapshot = execSnapshotType({
  name: "Bomber",
  version: 1,
  schema: BomberStateSchema,
  cls: () => BomberExecution,
});
