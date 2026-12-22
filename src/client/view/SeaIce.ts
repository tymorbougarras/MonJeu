import type { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  GameUpdateType,
  type GameUpdateViewData,
} from "@sovnation/engine-api/game/GameUpdates";
import type { Config } from "@sovnation/engine-lib/configuration/Config";
import { FootWays } from "@sovnation/engine-lib/game/FootWays";
import { isIce } from "@sovnation/engine-lib/game/Seasons";

/**
 * SovNation: the ice on the seas as this screen knows it. The calendar says
 * where they are frozen (Seasons.ts); the engine tells what bombs and ships
 * broke of it. The same as SeaChart.isSolidIce and isBrokenIce there.
 */
export class SeaIce {
  /** Tiles of the half-size map (climate cells) whose ice is broken. */
  private readonly cells = new Set<TileRef>();
  private changes = 0;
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

  update(gu: GameUpdateViewData): void {
    const season = this.config.seasonAt(gu.tick);
    if (season === null) return;
    this.ticks = gu.tick;
    for (const { cells } of gu.updates[GameUpdateType.IceBroken] ?? []) {
      for (const cell of cells) this.cells.add(cell);
      this.changes++;
      this.walkAgain(cells);
    }
    const reach = season.ice.join();
    if (reach === this.reach) return;
    this.reach = reach;
    // Where it has thawed, it is whole again next winter.
    for (const cell of this.cells) {
      if (this.tilesOf(cell).some((t) => this.freezes(t))) continue;
      this.cells.delete(cell);
      this.changes++;
    }
    this.walkAgain(null);
  }

  /** Fronts across the ice are seen, lit and attacked here like any other. */
  private walkAgain(cells: Iterable<TileRef> | null): void {
    this.ways ??= new FootWays(this.map, (tile) => this.isSolid(tile));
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

  private freezes(tile: TileRef): boolean {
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
