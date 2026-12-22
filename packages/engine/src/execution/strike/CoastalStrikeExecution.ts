import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  MessageType,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  CRUISE_MISSILE_SPEED,
  Harm,
  isCoastal,
  readySubmarines,
  SALVO_MISSILES,
  SALVO_NOTICE_TICKS,
  SALVO_SPREAD,
} from "@sovnation/engine-lib/game/StrikeRules";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import {
  zFinite,
  zInt,
  zPlayerRef,
  zRef,
  zTile,
} from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { Execution, Game, Player, Unit } from "../../game/Game";
import { execSnapshotType } from "../../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../../snapshot/SnapshotContext";
import { Flight } from "../air/AirRules";
import {
  iceTargets,
  missileImpact,
  noToll,
  tollParams,
  resentStrike,
  strikeTarget,
  strikeTargets,
  StrikeToll,
} from "./Strike";

interface Missile {
  unit: Unit;
  flight: Flight;
  dst: TileRef;
  building: Unit | null;
}

/** Most missiles of one salvo on the same building: stopped, then damaged. */
const MISSILES_PER_BUILDING = 2;

/**
 * A salvo of cruise missiles on an enemy coast: every submarine in range that
 * is loaded surfaces for SALVO_NOTICE_TICKS (its moment of weakness), then
 * fires SALVO_MISSILES missiles. No launcher can shoot them down; sinking the
 * submarines before they fire is the answer, and a coastal battery keeps the
 * buildings around it from being destroyed. See Strike.ts for the damage.
 * SovNation: aimed at a frozen sea, the salvo breaks the ice.
 */
export class CoastalStrikeExecution implements Execution {
  private active = true;
  private mg: Game;
  private subs: Unit[] = [];
  private fireAt = 0;
  private missiles: Missile[] = [];
  private toll: StrikeToll = noToll();
  private victim: Player | null = null;

  constructor(
    private attacker: Player,
    private dst: TileRef,
    /** Most submarines to use. */
    private most: number = Infinity,
  ) {}

  init(mg: Game, ticks: number): void {
    this.mg = mg;
    const victim = strikeTarget(mg, this.attacker, this.dst);
    // SovNation: on the ice of a frozen sea, it opens a way for ships.
    const onIce = mg.isValidRef(this.dst) && mg.isSolidIce(this.dst);
    if (!onIce && (victim === null || !isCoastal(mg, this.dst))) {
      this.active = false;
      return;
    }
    const ready = readySubmarines(
      mg,
      this.attacker.units(UnitType.Submarine),
      this.dst,
    );
    const price = mg.config().salvoPrice(this.attacker);
    for (const sub of ready) {
      if (this.subs.length >= this.most) break;
      if (this.attacker.gold() < price) break;
      this.attacker.removeGold(price);
      // Starts its reload, and brings it to the surface.
      sub.launch();
      this.subs.push(sub);
    }
    if (this.subs.length === 0) {
      mg.displayMessage(
        ready.length === 0
          ? "events_display.salvo_no_submarine"
          : "events_display.salvo_no_gold",
        MessageType.ATTACK_FAILED,
        this.attacker.id(),
      );
      this.active = false;
      return;
    }
    this.victim = victim;
    this.fireAt = ticks + SALVO_NOTICE_TICKS;
    if (victim === null) return;
    resentStrike(victim, this.attacker);
    mg.wars().hostile(this.attacker, victim, ticks);
    mg.displayMessage(
      "events_display.salvo_incoming",
      MessageType.NAVAL_INVASION_INBOUND,
      victim.id(),
      undefined,
      {
        name: this.attacker.displayName(),
        seconds: SALVO_NOTICE_TICKS / 10,
      },
      this.subs[0].id(),
      this.attacker.id(),
      this.dst,
    );
  }

  tick(ticks: number): void {
    if (ticks < this.fireAt) return;
    if (this.subs.length > 0) {
      this.fire(ticks);
      this.subs = [];
      if (this.missiles.length === 0) this.active = false;
      return;
    }
    this.missiles = this.missiles.filter((m) => !this.fly(m));
    if (this.missiles.length === 0) {
      this.active = false;
      this.report();
    }
  }

  /** Every submarine still afloat sends its missiles. */
  private fire(ticks: number): void {
    const attacker = this.attacker;
    const subs = this.subs.filter(
      (s) => s.isActive() && s.owner() === attacker,
    );
    const victim = strikeTarget(this.mg, attacker, this.dst);
    if (subs.length === 0) {
      this.mg.displayMessage(
        "events_display.salvo_sunk",
        MessageType.ATTACK_CANCELLED,
        attacker.id(),
      );
      return;
    }
    const count = subs.length * SALVO_MISSILES;
    const holes =
      victim === null && !this.mg.isLand(this.dst)
        ? iceTargets(this.mg, this.dst, count)
        : null;
    if (victim === null && holes === null) return;
    this.victim = victim;
    const targets =
      victim === null
        ? []
        : strikeTargets(this.mg, victim, this.dst, SALVO_SPREAD, true);
    const random = new PseudoRandom(ticks * 7919 + this.dst);
    let n = 0;
    for (const sub of subs) {
      for (let i = 0; i < SALVO_MISSILES; i++, n++) {
        const building =
          n < targets.length * MISSILES_PER_BUILDING
            ? targets[n % targets.length]
            : null;
        const dst =
          building?.tile() ??
          (victim === null ? holes![n] : this.groundNear(victim, random));
        this.missiles.push({
          unit: attacker.buildUnit(UnitType.CruiseMissile, sub.tile(), {
            targetTile: dst,
          }),
          flight: Flight.from(this.mg, sub.tile()),
          dst,
          building,
        });
      }
    }
  }

  /** A tile of `victim`'s coast around the spot clicked. */
  private groundNear(victim: Player, random: PseudoRandom): TileRef {
    const mg = this.mg;
    for (let i = 0; i < 12; i++) {
      const x = mg.x(this.dst) + random.nextInt(-12, 13);
      const y = mg.y(this.dst) + random.nextInt(-12, 13);
      if (!mg.isValidCoord(x, y)) continue;
      const tile = mg.ref(x, y);
      if (mg.owner(tile) === victim) return tile;
    }
    return this.dst;
  }

  /** One tick of flight; true once it has fallen. */
  private fly(m: Missile): boolean {
    if (!m.unit.isActive()) return true;
    const arrived = m.flight.stepToward(
      this.mg.x(m.dst),
      this.mg.y(m.dst),
      CRUISE_MISSILE_SPEED,
    );
    const tile = m.flight.tile(this.mg);
    if (tile !== m.unit.tile()) m.unit.move(tile);
    if (!arrived) return false;
    missileImpact(this.mg, m.unit.owner(), m.dst, m.building, this.toll);
    m.unit.setReachedTarget();
    m.unit.delete(false);
    return true;
  }

  private report(): void {
    if (this.victim === null) return;
    // A peace took its missiles out of the sky: nothing to report.
    if (this.mg.wars().atPeace(this.attacker, this.victim)) return;
    const params = tollParams(this.toll);
    if (this.attacker.type() === PlayerType.Human) {
      this.mg.displayMessage(
        "events_display.salvo_report",
        MessageType.CAPTURED_ENEMY_UNIT,
        this.attacker.id(),
        undefined,
        { ...params, name: this.victim.displayName() },
        undefined,
        this.victim.id(),
        this.dst,
      );
    }
    if (this.victim.type() === PlayerType.Human) {
      this.mg.displayMessage(
        "events_display.salvo_suffered",
        MessageType.UNIT_DESTROYED,
        this.victim.id(),
        undefined,
        { ...params, name: this.attacker.displayName() },
        undefined,
        this.attacker.id(),
        this.dst,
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
    return CoastalStrikeSnapshot.write({
      active: this.active,
      initialized: this.mg !== undefined,
      attacker: w.player(this.attacker),
      dst: this.dst,
      most: Number.isFinite(this.most) ? this.most : null,
      subs: this.subs.map((s) => w.unit(s)),
      fireAt: this.fireAt,
      missiles: this.missiles.map((m) => ({
        unit: w.unit(m.unit),
        x: m.flight.x,
        y: m.flight.y,
        dst: m.dst,
        building: m.building === null ? null : w.unit(m.building),
      })),
      toll: { hits: [...this.toll.hits], troops: this.toll.troops },
      victim: this.victim === null ? null : w.player(this.victim),
    });
  }

  restoreSnapshot(s: CoastalStrikeState, r: SnapshotReader): void {
    this.active = s.active;
    if (s.initialized) this.mg = r.game;
    this.attacker = r.player(s.attacker);
    this.dst = s.dst;
    this.most = s.most ?? Infinity;
    this.subs = s.subs.map((u) => r.unit(u));
    this.fireAt = s.fireAt;
    this.missiles = s.missiles.map((m) => ({
      unit: r.unit(m.unit),
      flight: new Flight(m.x, m.y),
      dst: m.dst,
      building: m.building === null ? null : r.unit(m.building),
    }));
    this.toll = { hits: new Map(s.toll.hits), troops: s.toll.troops };
    this.victim = s.victim === null ? null : r.player(s.victim);
  }
}

const CoastalStrikeStateSchema = z.object({
  active: z.boolean(),
  initialized: z.boolean(),
  attacker: zPlayerRef(),
  // Unvalidated until init() checks it.
  dst: zInt(),
  most: zInt().nullable(),
  subs: z.array(zRef()),
  fireAt: zInt(),
  missiles: z.array(
    z.object({
      unit: zRef(),
      x: zFinite(),
      y: zFinite(),
      dst: zTile(),
      building: zRef().nullable(),
    }),
  ),
  toll: z.object({
    hits: z.array(z.tuple([zInt(), z.enum(Harm)])),
    troops: zFinite(),
  }),
  victim: zPlayerRef().nullable(),
});
type CoastalStrikeState = z.infer<typeof CoastalStrikeStateSchema>;

export const CoastalStrikeSnapshot = execSnapshotType({
  name: "CoastalStrike",
  version: 1,
  schema: CoastalStrikeStateSchema,
  cls: () => CoastalStrikeExecution,
});
