import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  LandingPhase,
  MessageType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  AIRLIFT_RANGE,
  CARRIER_AIRLIFT_TROOPS,
  isCarrierInService,
} from "@sovnation/engine-lib/game/Airlift";
import {
  BOAT_WAIT,
  CARRIER_AIR_ZONE,
} from "@sovnation/engine-lib/game/Balance";
import { mostBoats } from "@sovnation/engine-lib/game/Islets";
import {
  LANDING_BOATS,
  LANDING_CARRIER_DISTANCE,
  LANDING_NOTICE_TICKS,
  LANDING_REINFORCE_SHARE,
  LANDING_REINFORCE_TICKS,
  LANDING_REINFORCEMENTS,
  LANDING_SILENCE_RADIUS,
  LANDING_SILENCE_TICKS,
  LANDING_SPACING,
} from "@sovnation/engine-lib/game/StrikeRules";
import {
  zFinite,
  zInt,
  zPlayerRef,
  zRef,
  zTile,
} from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { armyField } from "../../game/ArmyField";
import { Execution, Game, Player, Unit } from "../../game/Game";
import { isGrounded } from "../../game/influence/Embargo";
import {
  bestShoreDeploymentSource,
  boatsLeftFor,
  launchShore,
  targetTransportTile,
} from "../../game/TransportShipUtils";
import { WaterPathFinder } from "../../pathfinding/PathFinder";
import { execSnapshotType } from "../../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../../snapshot/SnapshotContext";
import { AirliftExecution } from "../air/AirliftExecution";
import { CARRIER_TICKS_PER_TILE } from "../air/AirRules";
import { MoveWarshipExecution } from "../MoveWarshipExecution";
import {
  BOARD_RADIUS,
  TransportShipExecution,
} from "../TransportShipExecution";
import { strikeTarget } from "./Strike";
import {
  NO_SUPPORT,
  StrikeSupport,
  SUPPORT_LEAD_TICKS,
  SupportFire,
  SupportFireSchema,
} from "./SupportFire";

/** What the carrier's planes silence. */
const COAST_GUNS = [UnitType.CoastalBattery, UnitType.DefensePost] as const;
/** The coast is looked at this often. */
const CHECK_INTERVAL = 5;

/**
 * Shore tiles of the country of `coast` around it, LANDING_SPACING apart: one
 * for each boat that `attacker` can still send, up to LANDING_BOATS.
 */
export function landingBeaches(
  mg: Game,
  attacker: Player,
  coast: TileRef,
): TileRef[] {
  const target = mg.owner(coast);
  const wanted = Math.min(LANDING_BOATS, boatsLeftFor(mg, attacker, coast));
  if (wanted <= 0) return [];
  const reach = LANDING_SPACING * 2;
  const x0 = mg.x(coast);
  const y0 = mg.y(coast);
  const sea = mg
    .neighbors(coast)
    .filter((t) => mg.isWater(t))
    .map((t) => mg.getWaterComponent(t));
  const shores: { tile: TileRef; d: number }[] = [];
  for (let dy = -reach; dy <= reach; dy++) {
    for (let dx = -reach; dx <= reach; dx++) {
      const x = x0 + dx;
      const y = y0 + dy;
      if (!mg.isValidCoord(x, y)) continue;
      const tile = mg.ref(x, y);
      if (!mg.isShore(tile) || mg.owner(tile) !== target) continue;
      if (!sea.some((c) => c !== null && mg.hasWaterComponent(tile, c))) {
        continue;
      }
      shores.push({ tile, d: dx * dx + dy * dy });
    }
  }
  shores.sort((a, b) => a.d - b.d || a.tile - b.tile);
  const beaches = [coast];
  const apart = LANDING_SPACING * LANDING_SPACING;
  for (const { tile } of shores) {
    if (beaches.length >= wanted) break;
    if (beaches.every((b) => mg.euclideanDistSquared(b, tile) >= apart)) {
      beaches.push(tile);
    }
  }
  return beaches;
}

/**
 * A landing, step by step:
 * 1. "sail": the carrier makes for the coast; the boats leave so as to land
 *    when it is there;
 * 2. "notice": the target is told, LANDING_NOTICE_TICKS at least before the
 *    first boat lands;
 * 3. "boats": LANDING_BOATS boats side by side, the coast's batteries and
 *    defence posts silenced by the carrier's planes, after the submarines'
 *    salvo and under the bombers when they were asked for;
 * 4. "hold": the beachhead stands, and the carrier's planes bring fresh
 *    troops every LANDING_REINFORCE_TICKS.
 * Sinking the carrier, or putting it out of service, stops it at any step.
 */
export class LandingExecution implements Execution {
  private active = true;
  private mg: Game;
  private carrier: Unit | null = null;
  private phase: LandingPhase = "sail";
  private station: TileRef | null = null;
  /** Where each boat lands. */
  private beaches: TileRef[] = [];
  /** Our shore the boats leave from, once the soldiers walk to it. */
  private source: TileRef | null = null;
  /** The tick by which they are all there. */
  private musteredAt = 0;
  /** Ticks the boats take to get there. */
  private crossing = 0;
  private departAt = 0;
  private landAt = 0;
  private supportFire = new SupportFire();
  private silenced = false;
  private reinforceAt = 0;
  private reinforcements = 0;

  constructor(
    private attacker: Player,
    private dst: TileRef,
    private troops: number,
    private support: StrikeSupport = NO_SUPPORT,
    /** Warships sent along with the carrier. */
    private escorts = 0,
  ) {}

  /** The carrier it is using, before the beachhead stands. */
  busyCarrier(): Unit | null {
    return this.active && this.phase !== "hold" ? this.carrier : null;
  }

  /** Whether `player` has troops on their way to a beach. */
  private static underWay(mg: Game, player: Player): boolean {
    return mg
      .executions()
      .some(
        (e) =>
          e instanceof LandingExecution &&
          e.attacker === player &&
          e.busyCarrier() !== null,
      );
  }

  init(mg: Game, ticks: number): void {
    this.mg = mg;
    const attacker = this.attacker;
    if (strikeTarget(mg, attacker, this.dst) === null) {
      this.active = false;
      return;
    }
    if (isGrounded(mg, attacker)) {
      return this.refuse("events_display.grounded_fleet");
    }
    if (LandingExecution.underWay(mg, attacker)) {
      return this.refuse("events_display.landing_under_way");
    }
    const coast = targetTransportTile(mg, attacker, this.dst);
    if (coast === null) return this.refuse("events_display.landing_no_coast");
    if (boatsLeftFor(mg, attacker, coast) < 1) {
      return this.refuse("events_display.no_boats_available", {
        max: mostBoats(mg, coast, mg.config().boatMaxNumber()),
      });
    }
    const found = this.findCarrier(coast);
    if (found === null) {
      return this.refuse("events_display.landing_no_carrier");
    }
    const nearest = bestShoreDeploymentSource(mg, attacker, coast);
    // From the land the soldiers stand on, not from the last beach taken.
    const source =
      nearest === null
        ? null
        : launchShore(mg, attacker, coast, nearest, this.troops, true);
    const route =
      source === null ? null : new WaterPathFinder(mg).findPath(source, coast);
    if (source === null || route === null) {
      return this.refuse("events_display.landing_no_coast");
    }
    this.dst = coast;
    // The soldiers walk to our coast while the carrier makes for theirs.
    const field = armyField(mg);
    if (field !== null) {
      this.source = source;
      this.musteredAt = ticks + BOAT_WAIT;
      if (field.orderMuster(attacker, source, this.troops) < 1) {
        return this.refuse("events_display.boat_no_troops_free");
      }
    }
    this.crossing = route.length;
    this.beaches = landingBeaches(mg, attacker, coast);
    this.carrier = found.carrier;
    this.station = found.station;
    this.carrier.updateWarshipState({ patrolTile: found.station });
    this.sendEscorts(found.station);
    this.publish();
  }

  /** The nearest warships free to go take station around the carrier's. */
  private sendEscorts(station: TileRef): void {
    if (this.escorts === 0) return;
    const mg = this.mg;
    const sea = mg.getWaterComponent(station);
    const free = this.attacker
      .units(UnitType.Warship)
      .filter(
        (w) =>
          w.isActive() &&
          w.warshipState().state === "patrolling" &&
          mg.getWaterComponent(w.tile()) === sea,
      )
      .sort(
        (a, b) =>
          mg.euclideanDistSquared(a.tile(), station) -
            mg.euclideanDistSquared(b.tile(), station) || a.id() - b.id(),
      )
      .slice(0, this.escorts);
    if (free.length === 0) return;
    mg.addExecution(
      new MoveWarshipExecution(
        this.attacker,
        free.map((w) => w.id()),
        station,
      ),
    );
  }

  private refuse(message: string, params?: Record<string, number>): void {
    this.mg.displayMessage(
      message,
      MessageType.ATTACK_FAILED,
      this.attacker.id(),
      undefined,
      params,
    );
    this.active = false;
  }

  /** The nearest free carrier in service on that sea, and where it goes. */
  private findCarrier(
    coast: TileRef,
  ): { carrier: Unit; station: TileRef } | null {
    const mg = this.mg;
    const busy = new Set<Unit>();
    for (const exec of mg.executions()) {
      if (!(exec instanceof LandingExecution) || exec === this) continue;
      const carrier = exec.busyCarrier();
      if (carrier !== null) busy.add(carrier);
    }
    const carriers = this.attacker
      .units(UnitType.AircraftCarrier)
      .filter((c) => {
        const sea = mg.getWaterComponent(c.tile());
        return (
          isCarrierInService(c) &&
          !busy.has(c) &&
          sea !== null &&
          mg.hasWaterComponent(coast, sea)
        );
      })
      .sort(
        (a, b) =>
          mg.euclideanDistSquared(a.tile(), coast) -
            mg.euclideanDistSquared(b.tile(), coast) || a.id() - b.id(),
      );
    for (const carrier of carriers) {
      const near = LANDING_CARRIER_DISTANCE * LANDING_CARRIER_DISTANCE;
      if (mg.euclideanDistSquared(carrier.tile(), coast) <= near) {
        return { carrier, station: carrier.tile() };
      }
      const route = new WaterPathFinder(mg).findPath(carrier.tile(), coast);
      const station = route?.find(
        (t) => mg.isWater(t) && mg.euclideanDistSquared(t, coast) <= near,
      );
      if (station !== undefined) return { carrier, station };
    }
    return null;
  }

  tick(ticks: number): void {
    if (ticks % CHECK_INTERVAL !== 0) return;
    switch (this.phase) {
      case "sail":
        if (this.stillOn()) this.sail(ticks);
        break;
      case "notice":
        if (!this.stillOn()) break;
        this.supportFire.tick(this.mg, this.attacker, this.dst, ticks);
        if (ticks >= this.departAt) this.launchBoats(ticks);
        break;
      case "boats":
        this.supportBoats(ticks);
        break;
      case "hold":
        this.hold(ticks);
        break;
    }
  }

  /** Before the boats leave: the carrier, its orders and the target hold. */
  private stillOn(): boolean {
    const carrier = this.carrier!;
    if (
      carrier.isActive() &&
      isCarrierInService(carrier) &&
      carrier.owner() === this.attacker &&
      carrier.warshipState().patrolTile === this.station &&
      !isGrounded(this.mg, this.attacker) &&
      strikeTarget(this.mg, this.attacker, this.dst) !== null
    ) {
      return true;
    }
    this.end("events_display.landing_called_off");
    return false;
  }

  private sail(ticks: number): void {
    const mg = this.mg;
    const left =
      Math.sqrt(mg.euclideanDistSquared(this.carrier!.tile(), this.station!)) *
      CARRIER_TICKS_PER_TILE;
    if (left > Math.max(this.crossing, LANDING_NOTICE_TICKS)) return;
    this.phase = "notice";
    const wait = Math.max(
      left,
      LANDING_NOTICE_TICKS,
      Math.max(0, this.musteredAt - ticks) + this.crossing,
    );
    this.landAt = ticks + Math.ceil(wait);
    this.departAt = this.landAt - this.crossing;
    this.supportFire = SupportFire.plan(
      mg,
      this.attacker,
      this.dst,
      this.support,
      this.landAt,
    );
    this.publish();
    const target = mg.owner(this.dst) as Player;
    mg.wars().hostile(this.attacker, target, ticks);
    mg.displayMessage(
      "events_display.landing_incoming",
      MessageType.NAVAL_INVASION_INBOUND,
      target.id(),
      undefined,
      {
        name: this.attacker.displayName(),
        seconds: Math.round(wait / 10),
      },
      this.carrier!.id(),
      this.attacker.id(),
      this.dst,
    );
  }

  private launchBoats(ticks: number): void {
    const free = boatsLeftFor(this.mg, this.attacker, this.beaches[0]);
    const boats = this.beaches.slice(0, Math.max(0, free));
    const field = armyField(this.mg);
    const there =
      field === null || this.source === null
        ? this.attacker.troops()
        : field.restNear(this.attacker, this.source, BOARD_RADIUS);
    const each = Math.floor(
      Math.min(this.troops, there) / Math.max(1, boats.length),
    );
    if (each < 1) {
      this.end("events_display.boat_no_troops_free");
      return;
    }
    for (const beach of boats) {
      this.mg.addExecution(
        new TransportShipExecution(
          this.attacker,
          beach,
          each,
          false,
          this.source,
          true,
        ),
      );
    }
    this.phase = "boats";
    this.landAt = ticks + this.crossing;
    this.publish();
  }

  private supportBoats(ticks: number): void {
    this.supportFire.tick(this.mg, this.attacker, this.dst, ticks);
    if (!this.silenced && ticks >= this.landAt - SUPPORT_LEAD_TICKS) {
      this.silence();
    }
    // They put to sea in the ticks after launchBoats.
    const launched = this.landAt - this.crossing + 2 * CHECK_INTERVAL;
    if (ticks < launched || this.boatsAtSea()) return;
    // All sunk on the way: it is over now, not at the time they were due.
    if (this.heldBeach() === null) {
      this.end("events_display.landing_repelled");
      return;
    }
    if (ticks <= this.landAt) return;
    this.phase = "hold";
    this.reinforceAt = ticks + LANDING_REINFORCE_TICKS;
    this.reinforcements = LANDING_REINFORCEMENTS;
    this.publish();
  }

  /** The carrier's planes silence the coast's guns, if they reach it. */
  private silence(): void {
    const mg = this.mg;
    if (!this.carrierCovers(CARRIER_AIR_ZONE)) return;
    this.silenced = true;
    const target = strikeTarget(mg, this.attacker, this.dst);
    if (target === null) return;
    let guns = 0;
    for (const gun of target.units(COAST_GUNS)) {
      if (
        !gun.isActive() ||
        mg.euclideanDistSquared(gun.tile(), this.dst) >
          LANDING_SILENCE_RADIUS * LANDING_SILENCE_RADIUS
      ) {
        continue;
      }
      gun.knockOut(LANDING_SILENCE_TICKS);
      guns++;
    }
    if (guns === 0) return;
    for (const p of [this.attacker, target]) {
      mg.displayMessage(
        p === target
          ? "events_display.landing_guns_lost"
          : "events_display.landing_guns_silenced",
        // A danger to the one it lands on, a success to the attacker.
        p === target
          ? MessageType.NAVAL_INVASION_INBOUND
          : MessageType.CAPTURED_ENEMY_UNIT,
        p.id(),
        undefined,
        { count: guns, seconds: LANDING_SILENCE_TICKS / 10 },
        undefined,
        undefined,
        this.dst,
      );
    }
  }

  private carrierCovers(range: number): boolean {
    const carrier = this.carrier!;
    return (
      carrier.owner() === this.attacker &&
      isCarrierInService(carrier) &&
      this.mg.euclideanDistSquared(carrier.tile(), this.dst) <= range * range
    );
  }

  private boatsAtSea(): boolean {
    return this.attacker
      .units(UnitType.TransportShip)
      .some(
        (b) =>
          !b.transportShipState().isRetreating &&
          this.beaches.includes(b.targetTile() ?? -1),
      );
  }

  /** A beach still ours, or null. */
  private heldBeach(): TileRef | null {
    return this.beaches.find((t) => this.mg.owner(t) === this.attacker) ?? null;
  }

  private hold(ticks: number): void {
    const beach = this.heldBeach();
    if (beach === null) {
      this.end("events_display.landing_beach_lost");
      return;
    }
    if (!this.carrierCovers(AIRLIFT_RANGE)) {
      this.end("events_display.landing_no_more_planes");
      return;
    }
    // No oil under an embargo: they wait for it with the carrier.
    if (ticks < this.reinforceAt || isGrounded(this.mg, this.attacker)) return;
    this.mg.addExecution(
      new AirliftExecution(
        this.attacker,
        beach,
        Math.min(
          CARRIER_AIRLIFT_TROOPS,
          this.attacker.troops() * LANDING_REINFORCE_SHARE,
        ),
      ),
    );
    this.reinforcements--;
    this.reinforceAt = ticks + LANDING_REINFORCE_TICKS;
    if (this.reinforcements <= 0) this.end(null);
    else this.publish();
  }

  private end(message: string | null): void {
    this.active = false;
    if (this.source !== null) {
      armyField(this.mg)?.dismiss(this.attacker, this.source);
    }
    if (this.isShown()) this.attacker.setLanding(null);
    if (message === null || this.peaceSigned()) return;
    this.mg.displayMessage(
      message,
      MessageType.ATTACK_CANCELLED,
      this.attacker.id(),
      undefined,
      undefined,
      undefined,
      undefined,
      this.dst,
    );
  }

  /** Called off by a peace: its own notice has said so already. */
  private peaceSigned(): boolean {
    const owner = this.mg.owner(this.dst);
    return (
      owner.isPlayer() && this.mg.wars().atPeace(this.attacker, owner as Player)
    );
  }

  /** Whether the landing its country's screen follows is this one. */
  private isShown(): boolean {
    return this.attacker.landing?.tile === this.dst;
  }

  /** What the owner's screen shows of it. */
  private publish(): void {
    // A new landing takes over from a beachhead that already stands.
    if (
      this.phase === "hold" &&
      this.attacker.landing !== null &&
      !this.isShown()
    ) {
      return;
    }
    this.attacker.setLanding({
      tile: this.dst,
      phase: this.phase,
      until:
        this.phase === "hold"
          ? this.reinforceAt
          : this.phase === "sail"
            ? 0
            : this.landAt,
    });
  }

  isActive(): boolean {
    return this.active;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    return LandingSnapshot.write({
      active: this.active,
      initialized: this.mg !== undefined,
      attacker: w.player(this.attacker),
      dst: this.dst,
      troops: this.troops,
      support: { ...this.support },
      escorts: this.escorts,
      carrier: this.carrier === null ? null : w.unit(this.carrier),
      phase: this.phase,
      station: this.station,
      beaches: [...this.beaches],
      crossing: this.crossing,
      departAt: this.departAt,
      landAt: this.landAt,
      supportFire: this.supportFire.state(),
      silenced: this.silenced,
      reinforceAt: this.reinforceAt,
      reinforcements: this.reinforcements,
      ...(this.source !== null
        ? { source: this.source, musteredAt: this.musteredAt }
        : {}),
    });
  }

  restoreSnapshot(s: LandingState, r: SnapshotReader): void {
    this.active = s.active;
    if (s.initialized) this.mg = r.game;
    this.attacker = r.player(s.attacker);
    this.dst = s.dst;
    this.troops = s.troops;
    this.support = { ...s.support };
    this.escorts = s.escorts;
    this.carrier = s.carrier === null ? null : r.unit(s.carrier);
    this.phase = s.phase;
    this.station = s.station;
    this.beaches = [...s.beaches];
    this.crossing = s.crossing;
    this.departAt = s.departAt;
    this.landAt = s.landAt;
    this.supportFire = SupportFire.restore(s.supportFire);
    this.silenced = s.silenced;
    this.reinforceAt = s.reinforceAt;
    this.reinforcements = s.reinforcements;
    this.source = s.source ?? null;
    this.musteredAt = s.musteredAt ?? 0;
    if (this.active && this.carrier !== null) this.publish();
  }
}

const LandingStateSchema = z.object({
  active: z.boolean(),
  initialized: z.boolean(),
  attacker: zPlayerRef(),
  // Unvalidated until init() checks it.
  dst: zInt(),
  troops: zFinite(),
  support: z.object({ salvo: z.boolean(), bombers: z.boolean() }),
  escorts: zInt(),
  carrier: zRef().nullable(),
  phase: z.enum(["sail", "notice", "boats", "hold"]),
  station: zTile().nullable(),
  beaches: z.array(zTile()),
  crossing: zInt(),
  departAt: zInt(),
  landAt: zInt(),
  supportFire: SupportFireSchema,
  silenced: z.boolean(),
  reinforceAt: zInt(),
  reinforcements: zInt(),
  source: zTile().optional(),
  musteredAt: zInt().optional(),
});
type LandingState = z.infer<typeof LandingStateSchema>;

export const LandingSnapshot = execSnapshotType({
  name: "Landing",
  version: 1,
  schema: LandingStateSchema,
  cls: () => LandingExecution,
});
