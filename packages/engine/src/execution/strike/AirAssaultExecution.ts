import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  MessageType,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { airliftCapacity } from "@sovnation/engine-lib/game/Airlift";
import { canLandOn } from "@sovnation/engine-lib/game/Continents";
import {
  ASSAULT_NOTICE_TICKS,
  ASSAULT_PLANES,
  ASSAULT_SPACING,
  assaultBases,
} from "@sovnation/engine-lib/game/StrikeRules";
import { worldEventFlagAt } from "@sovnation/engine-lib/game/WorldEvents";
import {
  zFinite,
  zInt,
  zPlayerRef,
  zRef,
  zTile,
} from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { Execution, Game, Player, Unit } from "../../game/Game";
import { isGrounded } from "../../game/influence/Embargo";
import { worldEvents } from "../../game/WorldEventState";
import { execSnapshotType } from "../../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../../snapshot/SnapshotContext";
import { AirliftExecution } from "../air/AirliftExecution";
import { AIRLIFT_SPEED, isAirBase, nearestAirBase } from "../air/AirRules";
import { strikeTarget } from "./Strike";
import {
  NO_SUPPORT,
  StrikeSupport,
  SupportFire,
  SupportFireSchema,
} from "./SupportFire";

interface PlannedDrop {
  base: Unit;
  tile: TileRef;
  troops: number;
  takeOffAt: number;
}

/**
 * An airborne assault: the air bases nearest the spot (ASSAULT_PLANES at
 * most) each send a transport plane, the farthest first, so that all of them
 * drop their troops together, ASSAULT_SPACING tiles apart. The submarines'
 * salvo and the bombers come just before them when asked for. Each plane is
 * an airlift like any other (AirliftExecution): launchers and fighters shoot
 * it down with everyone aboard, which is what makes an assault without
 * support on a defended place a costly gamble. One at a time.
 */
export class AirAssaultExecution implements Execution {
  private active = true;
  private mg: Game;
  private drops: PlannedDrop[] = [];
  private supportFire = new SupportFire();
  private arrival = 0;
  /** Whose land it is for (small id). */
  private victim?: number;
  /** Planes that never left: no base stands to take them. */
  private stayed = 0;

  constructor(
    private attacker: Player,
    private dst: TileRef,
    private troops: number,
    private support: StrikeSupport = NO_SUPPORT,
    /** Most planes to use. */
    private most: number = ASSAULT_PLANES,
  ) {}

  /** Whose it is, while it is under way. */
  runningFor(): Player | null {
    return this.active && this.mg !== undefined ? this.attacker : null;
  }

  init(mg: Game, ticks: number): void {
    this.mg = mg;
    const attacker = this.attacker;
    const victim = strikeTarget(mg, attacker, this.dst);
    if (victim === null || mg.isImpassable(this.dst)) {
      this.active = false;
      return;
    }
    const busy = mg
      .executions()
      .some(
        (e) =>
          e !== this &&
          e instanceof AirAssaultExecution &&
          e.runningFor() === attacker,
      );
    if (busy) return this.refuse("events_display.assault_under_way");
    if (isGrounded(mg, attacker)) {
      return this.refuse("events_display.grounded_planes");
    }
    if (!canLandOn(mg, attacker, this.dst)) {
      return this.refuse("events_display.needs_carrier");
    }
    const events = worldEvents(mg);
    const grounded = (tile: TileRef) =>
      worldEventFlagAt(mg, events, tile, ticks, "groundsAir");
    if (grounded(this.dst)) {
      return this.refuse("events_display.airlift_grounded");
    }
    const all = attacker.units(UnitType.Airport, UnitType.AircraftCarrier);
    const open = all.filter((b) => !grounded(b.tile()));
    const bases = assaultBases(mg, open, this.dst).slice(0, this.most);
    if (bases.length === 0) {
      return this.refuse(
        assaultBases(mg, all, this.dst).length > 0
          ? "events_display.airlift_grounded"
          : "events_display.assault_no_base",
      );
    }
    const spots = this.dropPoints(victim, bases.length);
    const flight = (base: Unit, tile: TileRef) =>
      Math.ceil(
        Math.sqrt(mg.euclideanDistSquared(base.tile(), tile)) / AIRLIFT_SPEED,
      );
    // What a small base can't take goes to the bigger ones.
    let left = Math.min(this.troops, attacker.troops());
    const room = bases.map(airliftCapacity);
    const loads = bases.map(() => 0);
    for (const i of bases.map((_, i) => i).sort((a, b) => room[a] - room[b])) {
      const planes = loads.filter((l) => l === 0).length;
      loads[i] = Math.min(room[i], left / planes);
      left -= loads[i];
    }
    const slowest = Math.max(
      ASSAULT_NOTICE_TICKS,
      SupportFire.leadTime(mg, attacker, this.dst, this.support),
      ...bases.map((b, i) => flight(b, spots[i % spots.length])),
    );
    this.arrival = ticks + slowest;
    this.victim = victim.smallID();
    bases.forEach((base, i) => {
      const tile = spots[i % spots.length];
      if (loads[i] < 1) return;
      this.drops.push({
        base,
        tile,
        troops: loads[i],
        takeOffAt: this.arrival - flight(base, tile),
      });
    });
    if (this.drops.length === 0) {
      return this.refuse("events_display.boat_no_troops_free");
    }
    this.supportFire = SupportFire.plan(
      mg,
      attacker,
      this.dst,
      this.support,
      this.arrival,
    );
    mg.wars().hostile(attacker, victim, ticks);
    mg.displayMessage(
      "events_display.assault_incoming",
      MessageType.NAVAL_INVASION_INBOUND,
      victim.id(),
      undefined,
      {
        name: attacker.displayName(),
        count: this.drops.length,
        seconds: Math.round(slowest / 10),
      },
      this.drops[0].base.id(),
      attacker.id(),
      this.dst,
    );
    if (attacker.type() !== PlayerType.Human) return;
    mg.displayMessage(
      "events_display.assault_away",
      MessageType.CAPTURED_ENEMY_UNIT,
      attacker.id(),
      undefined,
      { name: victim.displayName(), seconds: Math.round(slowest / 10) },
      undefined,
      victim.id(),
      this.dst,
    );
  }

  private refuse(message: string): void {
    this.mg.displayMessage(
      message,
      MessageType.ATTACK_FAILED,
      this.attacker.id(),
    );
    this.active = false;
  }

  /** The spot itself, then land of the target around it, spread out. */
  private dropPoints(victim: Player, wanted: number): TileRef[] {
    const mg = this.mg;
    const spots = [this.dst];
    const x0 = mg.x(this.dst);
    const y0 = mg.y(this.dst);
    const s = ASSAULT_SPACING;
    // Two rings of eight around it, the near one first.
    for (const r of [s, 2 * s]) {
      for (const [dx, dy] of RING) {
        if (spots.length >= wanted) return spots;
        const x = x0 + dx * r;
        const y = y0 + dy * r;
        if (!mg.isValidCoord(x, y)) continue;
        const tile = mg.ref(x, y);
        if (
          mg.owner(tile) === victim &&
          !mg.isImpassable(tile) &&
          canLandOn(mg, this.attacker, tile)
        ) {
          spots.push(tile);
        }
      }
    }
    return spots;
  }

  tick(ticks: number): void {
    this.supportFire.tick(this.mg, this.attacker, this.dst, ticks);
    this.drops = this.drops.filter((drop) => {
      if (ticks < drop.takeOffAt) return true;
      if (this.canLeave(drop)) {
        this.mg.addExecution(
          new AirliftExecution(
            this.attacker,
            drop.tile,
            drop.troops,
            drop.base,
            this.victim,
          ),
        );
      } else if (strikeTarget(this.mg, this.attacker, drop.tile) !== null) {
        this.stayed++;
      }
      return false;
    });
    if (ticks < this.arrival) return;
    this.active = false;
    if (this.stayed === 0) return;
    this.mg.displayMessage(
      "events_display.assault_grounded",
      MessageType.ATTACK_CANCELLED,
      this.attacker.id(),
      undefined,
      { count: this.stayed },
    );
  }

  /** Its base still stands and is ours, or another takes over. */
  private canLeave({ base, tile }: PlannedDrop): boolean {
    return (
      (isAirBase(base) && base.owner() === this.attacker) ||
      nearestAirBase(this.mg, this.attacker, tile) !== null
    );
  }

  isActive(): boolean {
    return this.active;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    return AirAssaultSnapshot.write({
      active: this.active,
      initialized: this.mg !== undefined,
      attacker: w.player(this.attacker),
      dst: this.dst,
      troops: this.troops,
      support: { ...this.support },
      most: this.most,
      drops: this.drops.map((d) => ({ ...d, base: w.unit(d.base) })),
      supportFire: this.supportFire.state(),
      arrival: this.arrival,
      victim: this.victim,
      stayed: this.stayed,
    });
  }

  restoreSnapshot(s: AirAssaultState, r: SnapshotReader): void {
    this.active = s.active;
    if (s.initialized) this.mg = r.game;
    this.attacker = r.player(s.attacker);
    this.dst = s.dst;
    this.troops = s.troops;
    this.support = { ...s.support };
    this.most = s.most;
    this.drops = s.drops.map((d) => ({ ...d, base: r.unit(d.base) }));
    this.supportFire = SupportFire.restore(s.supportFire);
    this.arrival = s.arrival;
    this.victim = s.victim;
    this.stayed = s.stayed;
  }
}

const RING = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [-1, -1],
  [1, -1],
  [-1, 1],
] as const;

const AirAssaultStateSchema = z.object({
  active: z.boolean(),
  initialized: z.boolean(),
  attacker: zPlayerRef(),
  // Unvalidated until init() checks it.
  dst: zInt(),
  troops: zFinite(),
  support: z.object({ salvo: z.boolean(), bombers: z.boolean() }),
  most: zInt().default(ASSAULT_PLANES),
  // Absent in older snapshots.
  victim: zInt().optional(),
  stayed: zInt().default(0),
  drops: z.array(
    z.object({
      base: zRef(),
      tile: zTile(),
      troops: zFinite(),
      takeOffAt: zInt(),
    }),
  ),
  supportFire: SupportFireSchema,
  arrival: zInt(),
});
type AirAssaultState = z.infer<typeof AirAssaultStateSchema>;

export const AirAssaultSnapshot = execSnapshotType({
  name: "AirAssault",
  version: 1,
  schema: AirAssaultStateSchema,
  cls: () => AirAssaultExecution,
});
