import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  MessageType,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { renderNumber } from "@sovnation/engine-lib/Format";
import {
  HARVEST_GOLD,
  harvestOf,
  HARVESTS,
} from "@sovnation/engine-lib/game/Harvest";
import { Monsoon, riversOf } from "@sovnation/engine-lib/game/Rivers";
import {
  CLIMATE_CELL,
  isIce,
  yearTickAt,
} from "@sovnation/engine-lib/game/Seasons";
import {
  inWorldEvent,
  WORLD_EVENTS,
} from "@sovnation/engine-lib/game/WorldEvents";
import { zInt } from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { bridges } from "../game/Bridges";
import { Execution, Game, Player } from "../game/Game";
import { iceDecks } from "../game/IceDecks";
import { ruinedHarvests, worldEvents } from "../game/WorldEventState";
import { execSnapshotType } from "../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../snapshot/SnapshotContext";

/** How often it looks (ticks, 1 s). */
const LOOK_TICKS = 10;

/** How often it looks at whom the ice joins (ticks, 5 s). */
const FRONT_TICKS = 50;
/** How long before the thaw the way over the ice is called short (30 s). */
const THAW_WARNING_TICKS = 300;
/** Time to throw a bridge, or to finish an attack, before the rains. */
const RAINS_WARNING_TICKS = 300;

/** Ships the ice catches, those that matter most first. */
const SHIPS: readonly UnitType[] = [
  UnitType.AircraftCarrier,
  UnitType.Warship,
  UnitType.Submarine,
  UnitType.TransportShip,
  UnitType.TradeShip,
];

/** What is said of a country the ice or a dry river joins to one's own: while
 *  it lasts, and THAW_WARNING_TICKS before it no longer will. */
const FRONT_KEYS = {
  ice: ["events_display.ice_front", "events_display.ice_front_ends"],
  river: ["events_display.river_front", "events_display.river_front_ends"],
} as const;

/**
 * What the seasons do by themselves, once per game with seasons: the ice and
 * the ground follow the calendar without it (Seasons.ts).
 *
 * People are told once when the ice catches ships of theirs, and once when
 * the last of them sails again.
 */
export class SeasonExecution implements Execution {
  private mg: Game | null = null;
  /** People who have ships in the ice and were told (small ids). */
  private caught = new Set<number>();
  /** By person: the countries across the ice they were told of, and whether
   *  the ice was to last then (small ids). */
  private fronts = new Map<number, Map<number, boolean>>();

  init(mg: Game, _ticks: number): void {
    this.mg = mg;
  }

  tick(ticks: number): void {
    const mg = this.mg;
    if (mg === null) throw new Error("Not initialized");
    this.tellOfHarvest(mg, ticks);
    this.tellOfRains(mg, ticks);
    if (ticks % LOOK_TICKS !== 0) return;
    iceDecks(mg).step();
    for (const player of mg.players()) {
      if (player.type() !== PlayerType.Human) continue;
      this.tellOfIce(mg, player);
      if (ticks % FRONT_TICKS === 0) this.tellOfFronts(mg, player, ticks);
    }
  }

  /** Tells who has farms where a harvest begins what it is worth. */
  private tellOfHarvest(mg: Game, ticks: number): void {
    const day = yearTickAt(ticks, mg.config().seasonShift());
    const harvest = HARVESTS.indexOf(day);
    if (harvest < 0) return;
    for (const player of mg.players()) {
      if (player.type() !== PlayerType.Human) continue;
      const farms = player
        .units(UnitType.Farm)
        .filter(
          (u) =>
            !u.isUnderConstruction() &&
            !ruinedHarvests(mg).has(u.id()) &&
            harvestOf(mg.map(), u.tile()) === harvest,
        );
      if (farms.length === 0) continue;
      const levels = farms.reduce((sum, u) => sum + u.level(), 0);
      mg.displayMessage(
        "events_display.harvest",
        MessageType.WORLD_EVENT,
        player.id(),
        undefined,
        { count: farms.length, gold: renderNumber(HARVEST_GOLD * levels) },
      );
    }
  }

  /** Tells who holds banks of the great rivers that a monsoon is about to
   *  drown them, that it does, and that they are out of the water again. */
  private tellOfRains(mg: Game, ticks: number): void {
    const rains = (at: number) => mg.config().seasonAt(at)!.flood;
    const now = rains(ticks);
    const before = rains(ticks - 1);
    const soon = rains(ticks + RAINS_WARNING_TICKS);
    const sooner = rains(ticks + RAINS_WARNING_TICKS - 1);
    if (now === before && soon === sooner) return;
    for (const zone of [Monsoon.Asia, Monsoon.Amazon] as const) {
      const wet = now[zone] > 0;
      if (wet !== before[zone] > 0) {
        this.tellBanks(
          mg,
          zone,
          wet ? "events_display.monsoon" : "events_display.monsoon_ends",
        );
      }
      if (soon[zone] > 0 && sooner[zone] === 0) {
        this.tellBanks(
          mg,
          zone,
          zone === Monsoon.Asia
            ? "events_display.monsoon_soon_asia"
            : "events_display.monsoon_soon_amazon",
          { seconds: RAINS_WARNING_TICKS / 10 },
        );
      }
    }
  }

  private tellBanks(
    mg: Game,
    zone: Monsoon,
    line: string,
    params?: Record<string, number>,
  ): void {
    for (const [id, bank] of ownersOfBanks(mg, zone)) {
      const player = mg.playerBySmallID(id);
      if (!player.isPlayer() || player.type() !== PlayerType.Human) continue;
      mg.displayMessage(
        line,
        MessageType.WORLD_EVENT,
        player.id(),
        undefined,
        params,
        undefined,
        undefined,
        bank,
      );
    }
  }

  /**
   * Tells `player` which countries the ice joins to theirs that they touched
   * nowhere, when it does and THAW_WARNING_TICKS before it no longer will.
   */
  private tellOfFronts(mg: Game, player: Player, ticks: number): void {
    const ways = mg.footWays();
    if (ways === null) return;
    const me = player.smallID();
    const map = mg.map();
    const later = mg.config().seasonAt(ticks + THAW_WARNING_TICKS)!;
    // Frost and drought out of season last as long as they rage.
    const lasting = worldEvents(mg).filter(
      (e) =>
        WORLD_EVENTS[e.kind].water !== undefined &&
        e.endAt > ticks + THAW_WARNING_TICKS,
    );
    /** Whom the ice joins, and whether it still will by then. */
    const joined = new Map<number, boolean>();
    /** Those of them whom a dry river joins. */
    const byRiver = new Set<number>();
    /** Our bank of the first way to each: what a click on the news shows. */
    const bankTo = new Map<number, TileRef>();
    for (let way = 0; way < ways.size; way++) {
      if (!ways.open(way)) continue;
      const [near, far] = ways.banks(way);
      const a = map.ownerID(near);
      const b = map.ownerID(far);
      if ((a === me) === (b === me)) continue;
      const other = a === me ? b : a;
      if (other === 0 || joined.get(other) === true) continue;
      if (!bankTo.has(other)) bankTo.set(other, a === me ? near : far);
      let lasts = true;
      let ice = false;
      ways.eachTile(way, (tile) => {
        ice ||= mg.isSolidIce(tile);
        lasts &&=
          isIce(map, tile, later) ||
          lasting.some((e) => inWorldEvent(map, e, tile, ticks));
      });
      joined.set(other, lasts);
      if (!ice) byRiver.add(other);
    }
    const told = this.fronts.get(me) ?? new Map<number, boolean>();
    for (const other of told.keys()) {
      if (!joined.has(other)) told.delete(other);
    }
    for (const [other, lasts] of joined) {
      const before = told.get(other);
      if (before === lasts || (before === undefined && !lasts)) continue;
      const them = mg.playerBySmallID(other);
      if (!them.isPlayer()) continue;
      told.set(other, lasts);
      // Whoever they meet on land or over a bridge, the ice changes little
      // about.
      if (touchOnLand(mg, player, other) || bridged(mg, me, other)) continue;
      mg.displayMessage(
        FRONT_KEYS[byRiver.has(other) ? "river" : "ice"][lasts ? 0 : 1],
        MessageType.WORLD_EVENT,
        player.id(),
        undefined,
        { name: them.displayName(), seconds: THAW_WARNING_TICKS / 10 },
        undefined,
        them.id(),
        bankTo.get(other),
      );
    }
    if (told.size > 0) this.fronts.set(me, told);
    else this.fronts.delete(me);
  }

  private tellOfIce(mg: Game, player: Player): void {
    const held = player
      .units(SHIPS)
      .filter((u) => u.isActive() && mg.isIcebound(u.tile()));
    const told = this.caught.has(player.smallID());
    if (held.length > 0 === told) return;
    if (told) {
      this.caught.delete(player.smallID());
      // Sunk or sold, nobody sails again.
      if (player.units(SHIPS).length === 0) return;
      mg.displayMessage(
        "events_display.ships_freed",
        MessageType.WORLD_EVENT,
        player.id(),
      );
      return;
    }
    this.caught.add(player.smallID());
    const first = SHIPS.map((type) => held.find((u) => u.type() === type)).find(
      (u) => u !== undefined,
    )!;
    mg.displayMessage(
      held.some((u) => mg.isSolidIce(u.tile()))
        ? "events_display.ships_icebound"
        : "events_display.ships_aground",
      MessageType.WORLD_EVENT,
      player.id(),
      undefined,
      { count: held.length },
      first.id(),
    );
  }

  isActive(): boolean {
    return true;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(_w: SnapshotWriter): ExecRecord {
    // Not begun yet while countries choose where to start.
    const decks = this.mg === null ? [] : [...iceDecks(this.mg).held()];
    return SeasonSnapshot.write({
      initialized: this.mg !== null,
      caught: [...this.caught],
      ruined: this.mg === null ? [] : [...ruinedHarvests(this.mg)],
      fronts: [...this.fronts].flatMap(([me, told]) =>
        [...told].flatMap(([other, lasts]) => [me, other, lasts ? 1 : 0]),
      ),
      decks: decks.flatMap((d) => [d.near, d.far, d.holder]),
    });
  }

  restoreSnapshot(s: SeasonState, r: SnapshotReader): void {
    this.mg = s.initialized ? r.game : null;
    this.caught = new Set(s.caught);
    const ruined = ruinedHarvests(r.game);
    ruined.clear();
    for (const farm of s.ruined) ruined.add(farm);
    this.fronts = new Map();
    for (let i = 0; i < s.fronts.length; i += 3) {
      const [me, other, lasts] = s.fronts.slice(i, i + 3);
      const told = this.fronts.get(me) ?? new Map<number, boolean>();
      told.set(other, lasts === 1);
      this.fronts.set(me, told);
    }
    // The army's land is counted anew after a restore, decks included.
    const decks: { near: TileRef; far: TileRef; holder: number }[] = [];
    for (let i = 0; i < s.decks.length; i += 3) {
      const [near, far, holder] = s.decks.slice(i, i + 3);
      decks.push({ near, far, holder });
    }
    iceDecks(r.game).restore(decks);
  }
}

/** Who holds the banks that a monsoon drowns (small ids). */
function ownersOfBanks(mg: Game, zone: Monsoon): Map<number, TileRef> {
  const map = mg.map();
  const rivers = riversOf(map);
  const owners = new Map<number, TileRef>();
  for (let cell = 0; cell < rivers.width * rivers.height; cell++) {
    if (rivers.rank(cell) === 0 || rivers.monsoon(cell) !== zone) continue;
    const x = (cell % rivers.width) * CLIMATE_CELL;
    const y = Math.floor(cell / rivers.width) * CLIMATE_CELL;
    if (!map.isValidCoord(x, y)) continue;
    const bank = map.ref(x, y);
    const owner = map.ownerID(bank);
    if (owner !== 0 && !owners.has(owner)) owners.set(owner, bank);
  }
  return owners;
}

/** Whether `player` has land next to theirs, bridges and ice left aside. */
function touchOnLand(mg: Game, player: Player, other: number): boolean {
  const map = mg.map();
  const next: TileRef[] = [0, 0, 0, 0];
  let touch = false;
  player.borderTiles().forEach((tile) => {
    if (touch) return;
    const n = map.neighbors4(tile, next);
    for (let i = 0; i < n; i++) touch ||= map.ownerID(next[i]) === other;
  });
  return touch;
}

/** Whether an open military bridge joins the land of the two. */
function bridged(mg: Game, a: number, b: number): boolean {
  return bridges(mg)
    .open()
    .some(({ near, far }) => {
      const [x, y] = [mg.ownerID(near), mg.ownerID(far)];
      return (x === a && y === b) || (x === b && y === a);
    });
}

const SeasonStateSchema = z.object({
  initialized: z.boolean(),
  caught: z.array(zInt()),
  /** Farms that lost the harvest they were growing (unit ids). */
  ruined: z.array(zInt()).default([]),
  /** Three numbers each: whom, about whom, and whether it was to last. */
  fronts: z.array(zInt()).default([]),
  /** Three numbers each: the two banks, and who holds them. */
  decks: z.array(zInt()).default([]),
});
type SeasonState = z.infer<typeof SeasonStateSchema>;

export const SeasonSnapshot = execSnapshotType({
  name: "Season",
  version: 1,
  schema: SeasonStateSchema,
  cls: () => SeasonExecution,
});
