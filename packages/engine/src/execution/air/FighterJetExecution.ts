import { MessageType, UnitType } from "@sovnation/engine-api/game/GameTypes";
import { isCarrierInService } from "@sovnation/engine-lib/game/Airlift";
import {
  FIGHTER_BOMB_DAMAGE,
  FIGHTER_REARM_TICKS,
  FIGHTER_SUBMARINE_DAMAGE,
  WARSHIP_AA_MAX_PERCENT,
  WARSHIP_AA_PER_ESCORT_PERCENT,
  WARSHIP_AA_PERCENT,
  WARSHIP_AA_SUPPORT_RANGE,
} from "@sovnation/engine-lib/game/Balance";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import {
  zFinite,
  zInt,
  zPlayerRef,
  zRandom,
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
import { ShellExecution } from "../ShellExecution";
import { isEscorted } from "../utils/NavalCombat";
import {
  AIR_UNITS,
  CARRIER_AIR_ZONE,
  FIGHTER_BOMB_DIST,
  FIGHTER_ENGAGE_DIST,
  FIGHTER_INTERCEPT_RADIUS,
  FIGHTER_PATROL_RADIUS,
  FIGHTER_SPEED,
  Flight,
  isHostile,
} from "./AirRules";

/** Ships a carrier's fighters bomb; submarines only while they show themselves. */
const SHIP_TARGETS = [
  UnitType.TransportShip,
  UnitType.Warship,
  UnitType.AircraftCarrier,
  UnitType.Submarine,
] as const;

/** Points drawn for each leg of its patrol. */
const WAYPOINT_CHOICES = 5;
/** A shorter leg would have it turn round and round. */
const SHORT_LEG = 25;

/**
 * A fighter of a carrier's air wing (airports have none). It patrols over
 * its carrier and:
 * - shoots down hostile transports, bombers and fighters that come into its
 *   carrier's air zone (a dogfight is a coin toss), and captures the cargo
 *   planes trading with someone else, as warships capture trade ships;
 * - bombs enemy ships up to CARRIER_AIR_ZONE from the carrier, farther than
 *   a warship's guns reach: first whoever is shooting at the carrier (a
 *   submarine that just fired included), then
 *   landing craft, then the most damaged warship, then enemy carriers. A
 *   bomb hits like a shell; then the fighter flies back to rearm. A warship
 *   it dives on may shoot it down, more surely with sister ships close by.
 * With its carrier out of service (badly hit), it only defends it against the
 * ships shooting at it. It crashes when its carrier is lost.
 */
export class FighterJetExecution implements Execution {
  private active = true;
  private mg: Game;
  private random: PseudoRandom;
  private jet: Unit | null = null;
  private flight = new Flight(0, 0);
  private waypoint: Flight | null = null;
  private target: Unit | null = null;
  /** Tick from which it may bomb a ship again. */
  private armedAt = 0;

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
    if (
      !this.base.isActive() ||
      this.base.owner() !== jet.owner() ||
      this.base.type() !== UnitType.AircraftCarrier
    ) {
      // No carrier to come back to (airports no longer base fighters).
      jet.delete(false);
      this.active = false;
      return;
    }
    if (this.target !== null && !this.validTarget(this.target)) {
      this.target = null;
    }
    if (this.target === null && ticks % 3 === 0) {
      this.target = this.findTarget(ticks);
    }

    if (this.target !== null) {
      const t = this.target.tile();
      this.flight.bankToward(this.mg.x(t), this.mg.y(t), FIGHTER_SPEED);
      this.moveJet();
      const d2 = this.mg.euclideanDistSquared(jet.tile(), t);
      if (isPlane(this.target)) {
        if (d2 <= FIGHTER_ENGAGE_DIST * FIGHTER_ENGAGE_DIST) {
          this.engage(this.target);
        }
      } else if (d2 <= FIGHTER_BOMB_DIST * FIGHTER_BOMB_DIST) {
        this.bomb(this.target, ticks);
      }
      return;
    }

    this.waypoint ??= this.pickWaypoint();
    // Back to rearm at full speed, then a slower patrol.
    const speed = ticks < this.armedAt ? FIGHTER_SPEED : FIGHTER_SPEED * 0.6;
    if (this.flight.bankToward(this.waypoint.x, this.waypoint.y, speed)) {
      this.waypoint = null;
    }
    this.moveJet();
  }

  private moveJet() {
    const tile = this.flight.tile(this.mg);
    if (tile !== this.jet!.tile()) this.jet!.move(tile);
  }

  private withinOfBase(unit: Unit, range: number): boolean {
    return (
      this.mg.euclideanDistSquared(unit.tile(), this.base.tile()) <=
      range * range
    );
  }

  private validTarget(unit: Unit): boolean {
    if (!unit.isActive()) return false;
    if (isPlane(unit)) return this.validPlane(unit);
    return this.validShip(unit, CARRIER_AIR_ZONE + 10);
  }

  private validPlane(unit: Unit): boolean {
    const owner = this.jet!.owner();
    if (!isHostile(owner, unit.owner())) return false;
    // In its hangar, nothing reaches a bomber.
    if (unit.type() === UnitType.Bomber && !unit.isTargetable()) return false;
    // Like warships with trade ships: a cargo plane flying to our airport,
    // or an ally's, is trade, not a target.
    if (unit.type() === UnitType.CargoPlane) {
      const dst = unit.targetUnit()?.owner();
      if (dst !== undefined && (dst === owner || owner.isFriendly(dst))) {
        return false;
      }
    }
    return this.withinOfBase(unit, FIGHTER_INTERCEPT_RADIUS + 10);
  }

  private validShip(unit: Unit, range: number): boolean {
    const owner = this.jet!.owner();
    if (unit.owner() === owner) return false;
    if (!owner.canAttackPlayer(unit.owner(), true)) return false;
    if (
      unit.type() === UnitType.Warship &&
      unit.warshipState().state === "docked"
    ) {
      return false;
    }
    if (unit.type() === UnitType.Submarine && !unit.isTargetable()) {
      return false;
    }
    // An escorted landing has its escort's anti-aircraft cover.
    if (unit.type() === UnitType.TransportShip && isEscorted(this.mg, unit)) {
      return false;
    }
    return this.withinOfBase(unit, range);
  }

  private findTarget(ticks: number): Unit | null {
    // SovNation: without fuel it only defends its base (Influence).
    if (
      !isCarrierInService(this.base) ||
      isGrounded(this.mg, this.base.owner())
    ) {
      return ticks >= this.armedAt ? this.findShip(true) : null;
    }
    return this.findPlane() ?? (ticks >= this.armedAt ? this.findShip() : null);
  }

  /** Hostile planes near the carrier: transports, then fighters, then cargo. */
  private findPlane(): Unit | null {
    let best: Unit | null = null;
    let bestRank = Infinity;
    let bestD = Infinity;
    for (const { unit } of this.mg.nearbyUnits(
      this.base.tile(),
      FIGHTER_INTERCEPT_RADIUS,
      AIR_UNITS,
    )) {
      if (unit === this.jet || !this.validPlane(unit)) continue;
      const rank = planeRank(unit.type());
      const d = this.mg.euclideanDistSquared(this.jet!.tile(), unit.tile());
      if (
        rank < bestRank ||
        (rank === bestRank &&
          (d < bestD ||
            (d === bestD && best !== null && unit.id() < best.id())))
      ) {
        best = unit;
        bestRank = rank;
        bestD = d;
      }
    }
    return best;
  }

  /**
   * The ship to bomb: whoever shoots at the carrier, then landing craft,
   * then warships (the most damaged first, so the wing finishes them), then
   * carriers. Ties go to the nearest to the carrier, then the lower id.
   * `defend`: only whoever shoots at the carrier.
   */
  private findShip(defend = false): Unit | null {
    let best: Unit | null = null;
    let bestKey: [number, number, number, number] | null = null;
    for (const { unit, distSquared } of this.mg.nearbyUnits(
      this.base.tile(),
      CARRIER_AIR_ZONE,
      SHIP_TARGETS,
    )) {
      if (!this.validShip(unit, CARRIER_AIR_ZONE)) continue;
      const type = unit.type();
      const rank =
        type === UnitType.Submarine ||
        (type === UnitType.Warship && unit.targetUnit() === this.base)
          ? 0
          : type === UnitType.TransportShip
            ? 1
            : type === UnitType.Warship
              ? 2
              : 3;
      if (defend && rank !== 0) continue;
      const key: [number, number, number, number] = [
        rank,
        unit.hasHealth() ? unit.health() : 0,
        distSquared,
        unit.id(),
      ];
      if (bestKey === null || lexLess(key, bestKey)) {
        best = unit;
        bestKey = key;
      }
    }
    return best;
  }

  /** The next point of its patrol: of a few, the one most ahead of it. */
  private pickWaypoint(): Flight {
    const bx = this.mg.x(this.base.tile());
    const by = this.mg.y(this.base.tile());
    const r = FIGHTER_PATROL_RADIUS;
    let best: Flight | null = null;
    let bestAhead = -Infinity;
    for (let i = 0; i < WAYPOINT_CHOICES; i++) {
      const x = Math.min(
        this.mg.width() - 1,
        Math.max(0, bx + this.random.nextInt(-r, r + 1)),
      );
      const y = Math.min(
        this.mg.height() - 1,
        Math.max(0, by + this.random.nextInt(-r, r + 1)),
      );
      const dx = x - this.flight.x;
      const dy = y - this.flight.y;
      const d = Math.sqrt(dx * dx + dy * dy);
      const ahead =
        d < SHORT_LEG ? -2 : (dx * this.flight.hx + dy * this.flight.hy) / d;
      if (ahead > bestAhead) {
        best = new Flight(x, y);
        bestAhead = ahead;
      }
    }
    return best!;
  }

  private engage(target: Unit) {
    const jet = this.jet!;
    this.target = null;
    if (target.type() === UnitType.FighterJet) {
      // Dogfight: one of the two goes down.
      const loser = this.random.chance(2) ? target : jet;
      const winner = loser === jet ? target.owner() : jet.owner();
      this.shotDown(loser, winner);
      // Not always: nothing brings down an invincible country's (Cheats.ts).
      if (!jet.isActive()) this.active = false;
      return;
    }
    if (target.type() === UnitType.CargoPlane) {
      this.capture(target, jet.owner());
      return;
    }
    this.shotDown(target, jet.owner());
  }

  /** The plane turns round and lands for its captor (CargoPlaneExecution). */
  private capture(plane: Unit, by: Player) {
    this.mg.displayMessage(
      "events_display.cargo_plane_captured",
      MessageType.UNIT_DESTROYED,
      plane.owner().id(),
      undefined,
      { name: by.displayName() },
      plane.id(),
      by.id(),
    );
    by.captureUnit(plane);
  }

  /** Dives on a ship: its flak may get the fighter first. */
  private bomb(target: Unit, ticks: number) {
    const jet = this.jet!;
    this.target = null;
    this.armedAt = ticks + FIGHTER_REARM_TICKS;
    // Head home to rearm over the carrier.
    this.waypoint = Flight.from(this.mg, this.base.tile());
    if (this.random.nextInt(0, 100) < this.flakPercent(target)) {
      jet.delete(false, target.owner());
      if (!jet.isActive()) {
        this.active = false;
        return;
      }
    }
    this.mg.addExecution(
      new ShellExecution(
        jet.tile(),
        jet.owner(),
        jet,
        target,
        target.type() === UnitType.Submarine
          ? FIGHTER_SUBMARINE_DAMAGE
          : FIGHTER_BOMB_DAMAGE,
      ),
    );
  }

  /**
   * Percent chance a warship guns down a fighter diving on it: more with
   * sister ships (its side's or allies') close by. Transports and carriers
   * have no guns.
   */
  private flakPercent(target: Unit): number {
    if (target.type() !== UnitType.Warship) return 0;
    const side = target.owner();
    let escorts = 0;
    for (const { unit } of this.mg.nearbyUnits(
      target.tile(),
      WARSHIP_AA_SUPPORT_RANGE,
      UnitType.Warship,
    )) {
      if (unit === target || !unit.isActive()) continue;
      if (unit.owner() === side || unit.owner().isFriendly(side)) escorts++;
    }
    return Math.min(
      WARSHIP_AA_MAX_PERCENT,
      WARSHIP_AA_PERCENT + escorts * WARSHIP_AA_PER_ESCORT_PERCENT,
    );
  }

  private shotDown(unit: Unit, by: Player) {
    if (
      unit.type() === UnitType.TransportPlane ||
      unit.type() === UnitType.Bomber
    ) {
      this.mg.displayMessage(
        unit.type() === UnitType.Bomber
          ? "events_display.bomber_shot_down"
          : "events_display.transport_plane_shot_down",
        MessageType.UNIT_DESTROYED,
        unit.owner().id(),
        undefined,
        { name: by.displayName() },
        undefined,
        by.id(),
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
              hx: this.flight.hx,
              hy: this.flight.hy,
              waypoint:
                this.waypoint === null
                  ? null
                  : { x: this.waypoint.x, y: this.waypoint.y },
              target: this.target === null ? null : w.unit(this.target),
              armedAt: this.armedAt,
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
      this.flight = new Flight(
        s.init.x,
        s.init.y,
        s.init.hx ?? 0,
        s.init.hy ?? 0,
      );
      this.waypoint =
        s.init.waypoint === null
          ? null
          : new Flight(s.init.waypoint.x, s.init.waypoint.y);
      this.target = s.init.target === null ? null : r.unit(s.init.target);
      this.armedAt = s.init.armedAt ?? 0;
    }
  }
}

function isPlane(unit: Unit): boolean {
  return (AIR_UNITS as readonly UnitType[]).includes(unit.type());
}

function planeRank(type: UnitType): number {
  switch (type) {
    case UnitType.TransportPlane:
    case UnitType.Bomber:
      return 0;
    case UnitType.FighterJet:
      return 1;
    default:
      return 2;
  }
}

function lexLess(a: readonly number[], b: readonly number[]): boolean {
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return a[i] < b[i];
  }
  return false;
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
      /** Absent in snapshots from before planes banked. */
      hx: zFinite().optional(),
      hy: zFinite().optional(),
      waypoint: z.object({ x: zFinite(), y: zFinite() }).nullable(),
      target: zRef().nullable(),
      /** Absent in snapshots from before fighters bombed ships. */
      armedAt: zInt().optional(),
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
