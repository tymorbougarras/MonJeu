import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  MessageType,
  PlayerType,
  Structures,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { earthX, earthY } from "@sovnation/engine-lib/game/ClimateCells";
import { harvestDay, isGrowing } from "@sovnation/engine-lib/game/Harvest";
import {
  RESOURCE_TYPES,
  RESOURCES,
  resourceRegionTiles,
} from "@sovnation/engine-lib/game/Resources";
import { STRIKE_KNOCKOUT_TICKS } from "@sovnation/engine-lib/game/StrikeRules";
import {
  ActiveWorldEvent,
  COUP_MAX_SHARE,
  SEASON_EVENT_FIRST_SECONDS,
  SEASON_EVENT_MAX_ACTIVE,
  SEASON_EVENT_MAX_GAP_SECONDS,
  SEASON_EVENT_MIN_GAP_SECONDS,
  WEATHER_HULL_FLOOR,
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
  eventCentre,
  inSeason,
  inWorldEvent,
  lonLatToTile,
  scaledRadius,
  waterOf,
} from "@sovnation/engine-lib/game/WorldEvents";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import {
  zInt,
  zRandom,
  zTile,
} from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { Execution, Game, Player, Unit } from "../game/Game";
import {
  ruinedHarvests,
  worldEvents,
  worldEventUpdate,
} from "../game/WorldEventState";
import { execSnapshotType } from "../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../snapshot/SnapshotContext";
import { isSheltered } from "./utils/Storms";

/** Ships the sea hurts. */
const WARSHIPS = [
  UnitType.Warship,
  UnitType.AircraftCarrier,
  UnitType.Submarine,
] as const;
/** What is said to whom an event costs a harvest. */
const RUINED_KEYS: Readonly<Partial<Record<WorldEventKind, string>>> = {
  [WorldEventKind.Drought]: "events_display.harvest_ruined_drought",
  [WorldEventKind.Flood]: "events_display.harvest_ruined_flood",
  [WorldEventKind.ForestFire]: "events_display.harvest_ruined_forest_fire",
  [WorldEventKind.Locusts]: "events_display.harvest_ruined_locusts",
};
/** What is said to whom an event stops resource sites. */
const STOPPED_KEYS: Readonly<Partial<Record<WorldEventKind, string>>> = {
  [WorldEventKind.Drought]: "events_display.sites_stopped_drought",
  [WorldEventKind.Flood]: "events_display.sites_stopped_flood",
  [WorldEventKind.ForestFire]: "events_display.sites_stopped_forest_fire",
  [WorldEventKind.Locusts]: "events_display.sites_stopped_locusts",
};
/** What is said to whom an event damages buildings. */
const DAMAGE_KEYS: Readonly<Partial<Record<WorldEventKind, string>>> = {
  [WorldEventKind.Earthquake]: "events_display.buildings_shaken",
  [WorldEventKind.Tsunami]: "events_display.buildings_flooded",
};
/** A coup needs a victim at least this big. */
const COUP_MIN_TILES = 200;

/**
 * Draws the world events and applies their effects (see WorldEvents.ts).
 * One per game, on the Earth map, unless the host turned off both the events
 * and the seasons: the solo test panel then starts one that draws nothing by
 * itself (onDemand).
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
    if (!this.happens() && worldEvents(mg).length === 0) {
      this.active = false;
    }
  }

  /** Whether any happen by themselves: those of the seasons with these, the
   *  others only where the host wants them. */
  private happens(): boolean {
    const config = this.mg!.config();
    return config.worldEvents() || config.seasons();
  }

  private pace() {
    return this.mg!.config().seasons()
      ? {
          first: SEASON_EVENT_FIRST_SECONDS,
          min: SEASON_EVENT_MIN_GAP_SECONDS,
          max: SEASON_EVENT_MAX_GAP_SECONDS,
          active: SEASON_EVENT_MAX_ACTIVE,
        }
      : {
          first: WORLD_EVENT_FIRST_SECONDS,
          min: WORLD_EVENT_MIN_GAP_SECONDS,
          max: WORLD_EVENT_MAX_GAP_SECONDS,
          active: WORLD_EVENT_MAX_ACTIVE,
        };
  }

  tick(ticks: number): void {
    const mg = this.mg;
    if (mg === null) throw new Error("Not initialized");
    if (this.nextAt < 0) {
      this.nextAt = ticks + this.pace().first * 10;
    }
    const events = worldEvents(mg);
    for (const e of [...events]) {
      if (ticks === e.startAt) this.strike(e);
      if (ticks >= e.endAt) {
        this.announce(e, WorldEventPhase.End);
        events.splice(events.indexOf(e), 1);
        if (WORLD_EVENTS[e.kind].water !== undefined) this.closeWaters();
        continue;
      }
      if (ticks > e.startAt && (ticks - e.startAt) % 10 === 0) {
        this.rage(e);
      }
    }
    if (ticks >= this.nextAt && this.happens()) {
      const { min, max, active } = this.pace();
      this.nextAt = ticks + 10 * this.random.nextInt(min, max);
      if (events.length < active) {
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

  /** The test panel ends one: it is over at the next tick, in the usual way.
   *  False when it isn't on. */
  stop(id: number, ticks: number): boolean {
    const e = this.mg && worldEvents(this.mg).find((e) => e.id === id);
    if (!e) return false;
    e.endAt = Math.min(e.endAt, ticks);
    return true;
  }

  /** Draws the next event, or null when no place fits. */
  draw(ticks: number): ActiveWorldEvent | null {
    const mg = this.mg!;
    const running = new Set(worldEvents(mg).map((e) => e.kind));
    const minutes = ticks / 600;
    const all = mg.config().worldEvents();
    const kinds = WORLD_EVENT_KINDS.filter(
      (k) =>
        !running.has(k) &&
        (all || WORLD_EVENTS[k].seasonal === true) &&
        (WORLD_EVENTS[k].notBeforeMinute ?? 0) <= minutes &&
        (WORLD_EVENTS[k].seasonal !== true ||
          this.regionsNow(k, ticks).length > 0),
    );
    if (kinds.length === 0) return null;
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
   * The regions of an event of the seasons where this is the time for it.
   * Without seasons it can happen any day, but neither ice nor drought: no
   * water ever closes there.
   */
  private regionsNow(kind: WorldEventKind, ticks: number): number[] {
    const config = this.mg!.config();
    const info = WORLD_EVENTS[kind];
    const regions = info.regions.map((_, i) => i);
    if (!config.seasons()) return info.water === undefined ? regions : [];
    return regions.filter((i) =>
      inSeason(info.regions[i], ticks, config.seasonShift()),
    );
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
    const make = (
      region: number,
      tile: TileRef,
      radius: number,
    ): ActiveWorldEvent => {
      const travels = info.regions[region]?.travels;
      return {
        id: this.nextId++,
        kind,
        region,
        tile,
        ...(travels === undefined
          ? {}
          : { to: this.travelled(tile, travels[0], travels[1]) }),
        radius,
        warnAt: ticks,
        startAt,
        endAt: startAt + info.seconds * 10,
      };
    };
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
    // Asked for by hand, one happens out of its season too.
    const now = info.seasonal === true ? this.regionsNow(kind, ticks) : [];
    const region =
      now.length > 0
        ? now[this.random.nextInt(0, now.length)]
        : this.random.nextInt(0, info.regions.length);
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

  /** Where a storm that goes that many degrees east and north ends. */
  private travelled(tile: TileRef, east: number, north: number): TileRef {
    const mg = this.mg!;
    const w = mg.width();
    const h = mg.height();
    const x = mg.x(tile) + Math.round((earthX(east) - earthX(0)) * w);
    const y = mg.y(tile) + Math.round((earthY(north) - earthY(0)) * h);
    return mg.ref(((x % w) + w) % w, Math.max(0, Math.min(h - 1, y)));
  }

  private announce(e: ActiveWorldEvent, phase: WorldEventPhase): void {
    this.mg!.addUpdate(worldEventUpdate(e, phase));
  }

  /** The waters that rage now freeze over or run dry, the others open. */
  private closeWaters(): void {
    const mg = this.mg!;
    const now = mg.ticks();
    const cold = new Set<TileRef>();
    const dry = new Set<TileRef>();
    for (const e of worldEvents(mg)) {
      if (now < e.startAt || now >= e.endAt) continue;
      const cells = WORLD_EVENTS[e.kind].water === "dry" ? dry : cold;
      for (const cell of waterOf(mg.map(), e)) cells.add(cell);
    }
    mg.closeWater({ cold, dry });
  }

  /** What grows on the farms in the zone is lost. */
  private ruinHarvests(e: ActiveWorldEvent): void {
    const mg = this.mg!;
    const now = mg.ticks();
    const shift = mg.config().seasonShift();
    const lost = new Map<Player, number>();
    for (const { unit } of mg.nearbyUnits(e.tile, e.radius, UnitType.Farm)) {
      if (ruinedHarvests(mg).has(unit.id()) || unit.isUnderConstruction()) {
        continue;
      }
      const day = harvestDay(mg.map(), unit.tile(), unit.id());
      if (
        !isGrowing(day, now, shift) ||
        !inWorldEvent(mg.map(), e, unit.tile(), now)
      ) {
        continue;
      }
      ruinedHarvests(mg).add(unit.id());
      lost.set(unit.owner(), (lost.get(unit.owner()) ?? 0) + 1);
    }
    const key = RUINED_KEYS[e.kind];
    if (key === undefined) return;
    for (const [player, count] of lost) {
      if (player.type() !== PlayerType.Human) continue;
      mg.displayMessage(key, MessageType.WORLD_EVENT, player.id(), undefined, {
        count,
      });
    }
  }

  /** The crops and the woods in the zone bring nothing while it lasts. */
  private stopSites(e: ActiveWorldEvent, types: readonly UnitType[]): void {
    const mg = this.mg!;
    const now = mg.ticks();
    const sites = mg
      .nearbyUnits(e.tile, e.radius, types)
      .map(({ unit }) => unit)
      .filter(
        (u) =>
          u.isActive() &&
          !u.isUnderConstruction() &&
          inWorldEvent(mg.map(), e, u.tile(), now),
      )
      .sort((a, b) => a.id() - b.id());
    const told = new Map<Player, Unit[]>();
    for (const site of sites) {
      site.knockOut(e.endAt - now);
      told.set(site.owner(), [...(told.get(site.owner()) ?? []), site]);
    }
    const key = STOPPED_KEYS[e.kind];
    if (key === undefined) return;
    for (const [player, stopped] of told) {
      if (player.type() !== PlayerType.Human) continue;
      mg.displayMessage(
        key,
        MessageType.WORLD_EVENT,
        player.id(),
        undefined,
        { count: stopped.length, seconds: Math.round((e.endAt - now) / 10) },
        undefined,
        undefined,
        stopped[0].tile(),
      );
    }
  }

  /** What happens the moment the event strikes. */
  private strike(e: ActiveWorldEvent): void {
    const mg = this.mg!;
    const info = WORLD_EVENTS[e.kind];
    this.announce(e, WorldEventPhase.Strike);
    if (info.water !== undefined) this.closeWaters();
    if (info.ruinsHarvest && mg.config().seasons()) this.ruinHarvests(e);
    if (info.stopsSites !== undefined) this.stopSites(e, info.stopsSites);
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
          (u) => u.isActive() && (!info.shoreOnly || mg.isShore(u.tile())),
        )
        .sort((a, b) => a.id() - b.id());
      const struck: Unit[] = [];
      while (struck.length < info.structureHits && hit.length > 0) {
        struck.push(...hit.splice(this.random.nextInt(0, hit.length), 1));
      }
      this.damage(e.kind, struck);
    }
    if (info.revolt) this.revolt(e);
  }

  /** Each loses a level and stops a while: nothing falls in one shock. */
  private damage(kind: WorldEventKind, struck: Unit[]): void {
    const told = new Map<Player, { count: number; broken: number }>();
    for (const unit of struck) {
      const owner = unit.owner();
      const toll = told.get(owner) ?? { count: 0, broken: 0 };
      told.set(owner, toll);
      toll.count++;
      if (unit.level() > 1) {
        unit.decreaseLevel();
        toll.broken++;
      }
      unit.knockOut(STRIKE_KNOCKOUT_TICKS);
    }
    const key = DAMAGE_KEYS[kind];
    if (key === undefined) return;
    for (const [player, toll] of told) {
      if (player.type() !== PlayerType.Human) continue;
      const tile = struck.find((u) => u.owner() === player)!.tile();
      this.mg!.displayMessage(
        key,
        MessageType.WORLD_EVENT,
        player.id(),
        undefined,
        { ...toll, seconds: STRIKE_KNOCKOUT_TICKS / 10 },
        undefined,
        undefined,
        tile,
      );
    }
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
    // Its buildings go with the land, at the victim's next turn.
    const gone = new Set(lost);
    const buildings = victim
      .units(Structures.types)
      .filter((u) => gone.has(u.tile())).length;
    for (const tile of lost) victim.relinquish(tile);
    if (lost.length === 0 || victim.type() !== PlayerType.Human) return;
    mg.displayMessage(
      "events_display.coup_lost",
      MessageType.WORLD_EVENT,
      victim.id(),
      undefined,
      { tiles: lost.length, buildings },
      undefined,
      undefined,
      e.tile,
    );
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
    const centre = eventCentre(mg.map(), e, mg.ticks());
    if (info.shipDamage !== undefined) {
      for (const { unit } of mg.nearbyUnits(centre, e.radius, WARSHIPS)) {
        const floor =
          (mg.unitInfo(unit.type()).maxHealth ?? 1000) * WEATHER_HULL_FLOOR;
        const room = Math.floor(unit.health() - floor);
        if (room > 0) unit.modifyHealth(-Math.min(room, info.shipDamage));
      }
    }
    if (info.transportLoss !== undefined) {
      for (const { unit } of mg.nearbyUnits(
        centre,
        e.radius,
        UnitType.TransportShip,
      )) {
        if (isSheltered(mg, unit)) continue;
        const lost = Math.floor(unit.troops() * info.transportLoss);
        if (lost > 0) unit.setTroops(unit.troops() - lost);
      }
    }
    if (info.tradeShipLossOdds !== undefined) {
      const ships = mg
        .nearbyUnits(centre, e.radius, UnitType.TradeShip)
        .map(({ unit }) => unit)
        .filter((unit) => !isSheltered(mg, unit))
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
      // Only storms, and none in a game saved before they travelled.
      to: zTile().optional(),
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
