import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  MessageType,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { isIce } from "@sovnation/engine-lib/game/Seasons";
import { zInt } from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { Execution, Game, Player } from "../game/Game";
import { iceDecks } from "../game/IceDecks";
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

/** Ships the ice catches, those that matter most first. */
const SHIPS: readonly UnitType[] = [
  UnitType.AircraftCarrier,
  UnitType.Warship,
  UnitType.Submarine,
  UnitType.TransportShip,
  UnitType.TradeShip,
];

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
    if (ticks % LOOK_TICKS !== 0) return;
    iceDecks(mg).step();
    for (const player of mg.players()) {
      if (player.type() !== PlayerType.Human) continue;
      this.tellOfIce(mg, player);
      if (ticks % FRONT_TICKS === 0) this.tellOfFronts(mg, player, ticks);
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
    /** Whom the ice joins, and whether it still will by then. */
    const joined = new Map<number, boolean>();
    for (let way = 0; way < ways.size; way++) {
      if (!ways.open(way)) continue;
      const [near, far] = ways.banks(way);
      const a = map.ownerID(near);
      const b = map.ownerID(far);
      if ((a === me) === (b === me)) continue;
      const other = a === me ? b : a;
      if (other === 0 || joined.get(other) === true) continue;
      let lasts = true;
      ways.eachTile(way, (tile) => (lasts &&= isIce(map, tile, later)));
      joined.set(other, lasts);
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
      // Whoever they meet on land too, the ice changes little about.
      if (touchOnLand(mg, player, other)) continue;
      mg.displayMessage(
        lasts ? "events_display.ice_front" : "events_display.ice_front_ends",
        MessageType.WORLD_EVENT,
        player.id(),
        undefined,
        { name: them.displayName(), seconds: THAW_WARNING_TICKS / 10 },
        undefined,
        them.id(),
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
      "events_display.ships_icebound",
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
    return SeasonSnapshot.write({
      initialized: this.mg !== null,
      caught: [...this.caught],
      fronts: [...this.fronts].flatMap(([me, told]) =>
        [...told].flatMap(([other, lasts]) => [me, other, lasts ? 1 : 0]),
      ),
      decks: [...iceDecks(this.mg!).held()].flatMap((d) => [
        d.near,
        d.far,
        d.holder,
      ]),
    });
  }

  restoreSnapshot(s: SeasonState, r: SnapshotReader): void {
    this.mg = s.initialized ? r.game : null;
    this.caught = new Set(s.caught);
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

const SeasonStateSchema = z.object({
  initialized: z.boolean(),
  caught: z.array(zInt()),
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
