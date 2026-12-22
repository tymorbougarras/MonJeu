import type { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  GameUpdateType,
  type GameUpdateViewData,
} from "@sovnation/engine-api/game/GameUpdates";
import type { Config } from "@sovnation/engine-lib/configuration/Config";
import { FootWays } from "@sovnation/engine-lib/game/FootWays";
import { isIce } from "@sovnation/engine-lib/game/Seasons";
import {
  type ActiveWorldEvent,
  WATER_TURNS_TICKS,
  waterOf,
  WORLD_EVENTS,
} from "@sovnation/engine-lib/game/WorldEvents";

const NO_CELLS: ReadonlySet<TileRef> = new Set();

/**
 * SovNation: the ice on the seas as this screen knows it, and the rivers that
 * have run dry. The calendar says where the seas are frozen (Seasons.ts), a
 * cold wave or a drought what else closed (waterOf); the engine tells what
 * bombs and ships broke of the ice. The same as SeaChart.isSolidIce,
 * bearsArmy and isBrokenIce there.
 */
export class SeaIce {
  /** Tiles of the half-size map (climate cells) whose ice is broken. */
  private readonly cells = new Set<TileRef>();
  /** The same tiles, frozen by the cold waves that rage... */
  private cold = NO_CELLS;
  /** ...and emptied by the droughts. */
  private dry = NO_CELLS;
  /** The events those come from. */
  private closing = "";
  private changes = 0;
  private others = 0;
  private ticks = 0;
  /** Where armies walk over it, as in the engine (WaterManager.footWays). */
  private ways: FootWays | null = null;
  /** How far the ice reached when the thaw was last looked at. */
  private reach: string | null = null;
  private readonly halfWidth: number;

  constructor(
    private readonly map: GameMap,
    private readonly config: Config,
  ) {
    this.halfWidth = map.width() >> 1;
  }

  update(gu: GameUpdateViewData, events: readonly ActiveWorldEvent[]): void {
    const season = this.config.seasonAt(gu.tick);
    if (season === null) return;
    this.ticks = gu.tick;
    for (const { cells } of gu.updates[GameUpdateType.IceBroken] ?? []) {
      for (const cell of cells) this.cells.add(cell);
      this.changes++;
      this.walkAgain(cells);
    }
    const moved = this.closeOthers(gu.tick, events);
    const reach = season.ice.join();
    if (reach === this.reach && moved.length === 0) return;
    const everywhere = reach !== this.reach;
    this.reach = reach;
    // Where it has thawed, it is whole again next winter.
    for (const cell of this.cells) {
      if (this.tilesOf(cell).some((t) => this.freezes(t))) continue;
      this.cells.delete(cell);
      this.changes++;
    }
    this.walkAgain(everywhere ? null : moved);
  }

  /** What events freeze or dry at that tick. The cells that changed. */
  private closeOthers(
    tick: number,
    events: readonly ActiveWorldEvent[],
  ): TileRef[] {
    const now = events.filter(
      (e) =>
        WORLD_EVENTS[e.kind].water !== undefined &&
        tick >= e.startAt + WATER_TURNS_TICKS,
    );
    const closing = now.map((e) => e.id).join();
    if (closing === this.closing) return [];
    this.closing = closing;
    const of = (water: "ice" | "dry") =>
      new Set(
        now
          .filter((e) => WORLD_EVENTS[e.kind].water === water)
          .flatMap((e) => waterOf(this.map, e)),
      );
    const before = [...this.cold, ...this.dry];
    this.cold = of("ice");
    this.dry = of("dry");
    this.others++;
    return [...before, ...this.cold, ...this.dry];
  }

  /** Fronts across the ice are seen, lit and attacked here like any other. */
  private walkAgain(cells: Iterable<TileRef> | null): void {
    this.ways ??= new FootWays(this.map, (tile) => this.bearsArmy(tile));
    const changed = this.ways.update(cells);
    if (changed.length === 0) return;
    this.map.setFootWays(this.ways, this.ways.banksOf(changed));
  }

  /** The tiles of the half-size map whose ice is broken. */
  brokenCells(): ReadonlySet<TileRef> {
    return this.cells;
  }

  /** Changes with them. */
  version(): number {
    return this.changes;
  }

  /** The tiles of the half-size map frozen by a cold wave, whatever the
   *  winter; some of them may be broken (brokenCells). */
  coldCells(): ReadonlySet<TileRef> {
    return this.cold;
  }

  /** Those of the rivers that have run dry. */
  dryCells(): ReadonlySet<TileRef> {
    return this.dry;
  }

  /** Changes with the last two. */
  closedVersion(): number {
    return this.others;
  }

  isBroken(tile: TileRef): boolean {
    return (
      this.cells.size > 0 &&
      this.map.isWater(tile) &&
      this.cells.has(this.cellOf(tile))
    );
  }

  /** Whether there is unbroken ice on the water at `tile`. */
  isSolid(tile: TileRef): boolean {
    return this.map.isWater(tile) && this.freezes(tile) && !this.isBroken(tile);
  }

  /** Whether the river at `tile` has run dry. */
  isDry(tile: TileRef): boolean {
    return (
      this.dry.size > 0 &&
      this.map.isWater(tile) &&
      this.dry.has(this.cellOf(tile))
    );
  }

  /** Whether an army may walk over the water at `tile`. */
  private bearsArmy(tile: TileRef): boolean {
    return this.isDry(tile) || this.isSolid(tile);
  }

  private freezes(tile: TileRef): boolean {
    if (this.cold.size > 0 && this.cold.has(this.cellOf(tile))) return true;
    const season = this.config.seasonAt(this.ticks);
    return season !== null && isIce(this.map, tile, season);
  }

  private cellOf(tile: TileRef): TileRef {
    const x = this.map.x(tile);
    const y = this.map.y(tile);
    return (y >> 1) * this.halfWidth + (x >> 1);
  }

  private tilesOf(cell: TileRef): TileRef[] {
    const { map } = this;
    const x = (cell % this.halfWidth) * 2;
    const y = Math.floor(cell / this.halfWidth) * 2;
    return [0, 1, 2, 3]
      .map((i) => [x + (i & 1), y + (i >> 1)])
      .filter(([tx, ty]) => map.isValidCoord(tx, ty))
      .map(([tx, ty]) => map.ref(tx, ty));
  }
}
