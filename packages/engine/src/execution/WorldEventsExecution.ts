import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { Structures, UnitType } from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import {
  RESOURCE_TYPES,
  RESOURCES,
  resourceRegionTiles,
} from "@sovnation/engine-lib/game/Resources";
import {
  ActiveWorldEvent,
  COUP_MAX_SHARE,
  WORLD_EVENT_FIRST_SECONDS,
  WORLD_EVENT_KINDS,
  WORLD_EVENT_MAX_ACTIVE,
  WORLD_EVENT_MAX_GAP_SECONDS,
  WORLD_EVENT_MIN_GAP_SECONDS,
  WORLD_EVENT_WARNING_TICKS,
  WORLD_EVENTS,
  WorldEventInfo,
  WorldEventKind,
  WorldEventPhase,
  lonLatToTile,
  scaledRadius,
} from "@sovnation/engine-lib/game/WorldEvents";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import {
  zInt,
  zRandom,
  zTile,
} from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { Execution, Game, Player } from "../game/Game";
import { worldEvents } from "../game/WorldEventState";
import { execSnapshotType } from "../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../snapshot/SnapshotContext";

/** Ships the sea hurts. */
const WARSHIPS = [
  UnitType.Warship,
  UnitType.AircraftCarrier,
  UnitType.Submarine,
] as const;
/** A ship is never brought below this share of its health by the weather. */
const SHIP_HEALTH_FLOOR = 0.3;
/** A coup needs a victim at least this big. */
const COUP_MIN_TILES = 200;

/**
 * Draws the world events and applies their effects (see WorldEvents.ts).
 * One per game, on the Earth map, unless the host turned events off: the solo
 * test panel then starts one that draws nothing by itself (onDemand).
 */
export class WorldEventsExecution implements Execution {
  private active = true;
  private mg: Game | null = null;
  private random: PseudoRandom;
  /** Tick of the next draw; -1 until the spawn phase is over. */
  private nextAt = -1;
  private nextId = 0;

  constructor(seed: number) {
    this.random = new PseudoRandom(seed ^ 0x5eed);
  }

  /** One that only knows the events it is asked for, ready at once. */
  static onDemand(mg: Game, seed: number): WorldEventsExecution {
    const e = new WorldEventsExecution(seed);
    e.mg = mg;
    return e;
  }

  init(mg: Game, _ticks: number): void {
    this.mg = mg;
    // Turned off, there is still what was asked for to see through.
    if (!mg.config().worldEvents() && worldEvents(mg).length === 0) {
      this.active = false;
    }
  }

  tick(ticks: number): void {
    const mg = this.mg;
    if (mg === null) throw new Error("Not initialized");
    if (this.nextAt < 0) {
      this.nextAt = ticks + WORLD_EVENT_FIRST_SECONDS * 10;
    }
    const events = worldEvents(mg);
    for (const e of [...events]) {
      if (ticks === e.startAt) this.strike(e);
      if (ticks >= e.endAt) {
        this.announce(e, WorldEventPhase.End);
        events.splice(events.indexOf(e), 1);
        continue;
      }
      if (ticks > e.startAt && (ticks - e.startAt) % 10 === 0) {
        this.rage(e);
      }
    }
    if (ticks >= this.nextAt && mg.config().worldEvents()) {
      this.nextAt =
        ticks +
        10 *
          this.random.nextInt(
            WORLD_EVENT_MIN_GAP_SECONDS,
            WORLD_EVENT_MAX_GAP_SECONDS,
          );
      if (events.length < WORLD_EVENT_MAX_ACTIVE) {
        const e = this.draw(ticks);
        if (e !== null) {
          events.push(e);
          this.announce(e, WorldEventPhase.Warning);
        }
      }
    }
  }

  /**
   * The test panel's event: `kind` now, around `tile` when one is given. No
   * warning is skipped: what is seen is what a game shows. Says why not:
   * the same is already on, or no place fits.
   */
  force(
    kind: WorldEventKind,
    ticks: number,
    tile?: TileRef,
  ): "running" | "no_event" | null {
    const mg = this.mg;
    if (mg === null) return "no_event";
    const events = worldEvents(mg);
    if (events.some((e) => e.kind === kind)) return "running";
    const e = this.place(kind, ticks, tile);
    if (e === null) return "no_event";
    events.push(e);
    this.announce(e, WorldEventPhase.Warning);
    return null;
  }

  /** Draws the next event, or null when no place fits. */
  draw(ticks: number): ActiveWorldEvent | null {
    const mg = this.mg!;
    const running = new Set(worldEvents(mg).map((e) => e.kind));
    const minutes = ticks / 600;
    const kinds = WORLD_EVENT_KINDS.filter(
      (k) =>
        !running.has(k) && (WORLD_EVENTS[k].notBeforeMinute ?? 0) <= minutes,
    );
    let total = 0;
    for (const k of kinds) total += WORLD_EVENTS[k].weight * 2;
    let roll = this.random.nextInt(0, total);
    let kind = kinds[kinds.length - 1];
    for (const k of kinds) {
      roll -= WORLD_EVENTS[k].weight * 2;
      if (roll < 0) {
        kind = k;
        break;
      }
    }
    return this.place(kind, ticks);
  }

  /**
   * Picks the region and centre of an event of `kind`, or null. Around `at`,
   * it is named after the known region nearest to it.
   */
  place(
    kind: WorldEventKind,
    ticks: number,
    at?: TileRef,
  ): ActiveWorldEvent | null {
    const mg = this.mg!;
    const info = WORLD_EVENTS[kind];
    const startAt = ticks + WORLD_EVENT_WARNING_TICKS;
    const make = (region: number, tile: TileRef, radius: number) => ({
      id: this.nextId++,
      kind,
      region,
      tile,
      radius,
      warnAt: ticks,
      startAt,
      endAt: startAt + info.seconds * 10,
    });
    if (info.radius === 0) return make(0, 0, 0);
    if (kind === WorldEventKind.ResourceBoom) {
      const type = this.random.randElement([...RESOURCE_TYPES]);
      const regions = RESOURCES[type].regions;
      const region = this.random.nextInt(0, regions.length);
      const [x0, y0, x1, y1] = resourceRegionTiles(mg, regions[region]);
      const tile = mg.ref(Math.floor((x0 + x1) / 2), Math.floor((y0 + y1) / 2));
      const radius = Math.ceil(Math.max(x1 - x0, y1 - y0) / 2);
      return make(
        RESOURCE_TYPES.indexOf(type) * 16 + region,
        at ?? tile,
        radius,
      );
    }
    if (at !== undefined) {
      const far = info.regions.map((r) =>
        mg.euclideanDistSquared(lonLatToTile(mg, r.lon, r.lat), at),
      );
      const nearest = far.indexOf(Math.min(...far));
      return make(nearest, at, scaledRadius(mg, info.radius));
    }
    const region = this.random.nextInt(0, info.regions.length);
    const tile = this.centre(info, region);
    if (tile === null) return null;
    return make(region, tile, scaledRadius(mg, info.radius));
  }

  /** A tile of the right surface near the region's point, or null. */
  private centre(info: WorldEventInfo, region: number): TileRef | null {
    const mg = this.mg!;
    const reg = info.regions[region];
    for (let i = 0; i < 40; i++) {
      // Integer hundredths of a degree: the draw stays exact.
      const dLon = this.random.nextInt(-reg.spread * 100, reg.spread * 100 + 1);
      const dLat = this.random.nextInt(-reg.spread * 100, reg.spread * 100 + 1);
      const tile = lonLatToTile(mg, reg.lon + dLon / 100, reg.lat + dLat / 100);
      if (info.surface === "land" && !mg.isLand(tile)) continue;
      if (info.surface === "sea" && !mg.isWater(tile)) continue;
      return tile;
    }
    return null;
  }

  private announce(e: ActiveWorldEvent, phase: WorldEventPhase): void {
    this.mg!.addUpdate({
      type: GameUpdateType.WorldEvent,
      id: e.id,
      kind: e.kind,
      region: e.region,
      tile: e.tile,
      radius: e.radius,
      phase,
      startAt: e.startAt,
      endAt: e.endAt,
    });
  }

  /** What happens the moment the event strikes. */
  private strike(e: ActiveWorldEvent): void {
    const mg = this.mg!;
    const info = WORLD_EVENTS[e.kind];
    this.announce(e, WorldEventPhase.Strike);
    if (info.goldShock !== undefined) {
      const permille = BigInt(Math.round(info.goldShock * 1000));
      for (const p of mg.players()) {
        if (!p.isAlive()) continue;
        p.removeGold((p.gold() * permille) / 1000n);
      }
    }
    if (info.structureHits !== undefined) {
      const hit = mg
        .nearbyUnits(e.tile, e.radius, Structures.types)
        .map(({ unit }) => unit)
        .filter(
          (u) =>
            u.isActive() &&
            u.level() > 1 &&
            (!info.shoreOnly || mg.isShore(u.tile())),
        )
        .sort((a, b) => a.id() - b.id());
      for (let i = 0; i < info.structureHits && hit.length > 0; i++) {
        const idx = this.random.nextInt(0, hit.length);
        hit[idx].decreaseLevel();
        hit.splice(idx, 1);
      }
    }
    if (info.revolt) this.revolt(e);
  }

  /** A coup: the land around the centre breaks away from its owner. */
  private revolt(e: ActiveWorldEvent): void {
    const mg = this.mg!;
    const owner = mg.owner(e.tile);
    if (!owner.isPlayer()) return;
    const victim = owner as Player;
    if (victim.numTilesOwned() < COUP_MIN_TILES) return;
    let budget = Math.floor(victim.numTilesOwned() * COUP_MAX_SHARE);
    const lost: TileRef[] = [];
    this.forEachTileInZone(e, (tile) => {
      if (budget > 0 && mg.owner(tile) === victim) {
        lost.push(tile);
        budget--;
      }
    });
    for (const tile of lost) victim.relinquish(tile);
  }

  /** Every second while the event rages. */
  private rage(e: ActiveWorldEvent): void {
    const mg = this.mg!;
    const info = WORLD_EVENTS[e.kind];
    const landEffects =
      info.regenLoss !== undefined ||
      info.incomeLoss !== undefined ||
      info.troopLoss !== undefined;
    if (landEffects && e.radius > 0) {
      const counts = this.countOwners(e);
      for (const [smallID, inZone] of counts) {
        const p = mg.playerBySmallID(smallID);
        if (!p.isPlayer() || !p.isAlive()) continue;
        const player = p as Player;
        const share = Math.min(1, inZone / Math.max(1, player.numTilesOwned()));
        this.hurtLand(player, info, share);
      }
    }
    if (info.shipDamage !== undefined) {
      for (const { unit } of mg.nearbyUnits(e.tile, e.radius, WARSHIPS)) {
        const floor =
          (mg.unitInfo(unit.type()).maxHealth ?? 1000) * SHIP_HEALTH_FLOOR;
        const room = Math.floor(unit.health() - floor);
        if (room > 0) unit.modifyHealth(-Math.min(room, info.shipDamage));
      }
    }
    if (info.transportLoss !== undefined) {
      for (const { unit } of mg.nearbyUnits(
        e.tile,
        e.radius,
        UnitType.TransportShip,
      )) {
        const lost = Math.floor(unit.troops() * info.transportLoss);
        if (lost > 0) unit.setTroops(unit.troops() - lost);
      }
    }
    if (info.tradeShipLossOdds !== undefined) {
      const ships = mg
        .nearbyUnits(e.tile, e.radius, UnitType.TradeShip)
        .map(({ unit }) => unit)
        .sort((a, b) => a.id() - b.id());
      for (const ship of ships) {
        if (this.random.chance(info.tradeShipLossOdds)) ship.delete(false);
      }
    }
    if (info.resourceBoost !== undefined) {
      for (const { unit } of mg.nearbyUnits(e.tile, e.radius, [
        ...RESOURCE_TYPES,
      ])) {
        if (unit.isUnderConstruction() || !unit.isActive()) continue;
        const perTick =
          RESOURCES[unit.type() as (typeof RESOURCE_TYPES)[number]].goldPerTick;
        unit
          .owner()
          .addGold(BigInt(Math.round(perTick * 10 * (info.resourceBoost - 1))));
      }
    }
  }

  /** The land effects on one player, `share` of whose land is in the zone. */
  private hurtLand(player: Player, info: WorldEventInfo, share: number): void {
    const config = this.mg!.config();
    if (info.regenLoss !== undefined) {
      const lost = Math.floor(
        config.troopIncreaseRate(player) * 10 * info.regenLoss * share,
      );
      if (lost > 0) player.removeTroops(lost);
    }
    if (info.troopLoss !== undefined) {
      const lost = Math.floor(
        (player.troops() * info.troopLoss * share) / info.seconds,
      );
      if (lost > 0) player.removeTroops(lost);
    }
    if (info.incomeLoss !== undefined) {
      const permille = BigInt(Math.round(info.incomeLoss * share * 1000));
      const delta = (config.goldAdditionRate(player) * 10n * permille) / 1000n;
      if (delta > 0n) player.removeGold(delta);
      else if (delta < 0n) player.addGold(-delta);
    }
  }

  /** Small id of each owner → how many of their land tiles are in the zone. */
  private countOwners(e: ActiveWorldEvent): Map<number, number> {
    const mg = this.mg!;
    const counts = new Map<number, number>();
    this.forEachTileInZone(e, (tile) => {
      if (!mg.isLand(tile)) return;
      const id = mg.ownerID(tile);
      if (id === 0) return;
      counts.set(id, (counts.get(id) ?? 0) + 1);
    });
    return counts;
  }

  /** Visits the zone's tiles row by row (wrapping east–west). */
  private forEachTileInZone(
    e: ActiveWorldEvent,
    fn: (tile: TileRef) => void,
  ): void {
    const mg = this.mg!;
    const cx = mg.x(e.tile);
    const cy = mg.y(e.tile);
    const r = e.radius;
    const w = mg.width();
    for (let dy = -r; dy <= r; dy++) {
      const y = cy + dy;
      if (y < 0 || y >= mg.height()) continue;
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy > r * r) continue;
        const x = (((cx + dx) % w) + w) % w;
        fn(mg.ref(x, y));
      }
    }
  }

  isActive(): boolean {
    return this.active;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    return WorldEventsSnapshot.write({
      active: this.active,
      initialized: this.mg !== null,
      random: w.random(this.random),
      nextAt: this.nextAt,
      nextId: this.nextId,
      events:
        this.mg === null ? [] : worldEvents(this.mg).map((e) => ({ ...e })),
    });
  }

  restoreSnapshot(s: WorldEventsState, r: SnapshotReader): void {
    this.active = s.active;
    this.mg = s.initialized ? r.game : null;
    this.random = r.random(s.random);
    this.nextAt = s.nextAt;
    this.nextId = s.nextId;
    const events = worldEvents(r.game);
    events.length = 0;
    for (const e of s.events) {
      events.push({ ...e, kind: e.kind as WorldEventKind });
    }
  }
}

const WorldEventsStateSchema = z.object({
  active: z.boolean(),
  initialized: z.boolean(),
  random: zRandom(),
  nextAt: zInt(),
  nextId: zInt(),
  events: z.array(
    z.object({
      id: zInt(),
      kind: zInt(),
      region: zInt(),
      tile: zTile(),
      radius: zInt(),
      warnAt: zInt(),
      startAt: zInt(),
      endAt: zInt(),
    }),
  ),
});
type WorldEventsState = z.infer<typeof WorldEventsStateSchema>;

export const WorldEventsSnapshot = execSnapshotType({
  name: "WorldEvents",
  version: 1,
  schema: WorldEventsStateSchema,
  cls: () => WorldEventsExecution,
});
