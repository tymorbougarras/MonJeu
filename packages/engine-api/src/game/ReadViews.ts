import { GameMap, TileRef } from "./GameMap";
import {
  Gold,
  PlayerID,
  PlayerType,
  TerraNullius,
  UnitType,
  WarshipState,
} from "./GameTypes";

/*
 * Read-only views of game state that rules code (Config, UnitGrid,
 * execution/NukeAlliance) runs on. The engine's Player/Unit/Game and the client's
 * PlayerView/UnitView/GameView both satisfy them, so the same rules run on
 * either side without the rules importing the engine or the client.
 *
 * Each interface lists exactly the members rules code calls. Add a member
 * only when a rule needs it, and implement it on both sides.
 */

export interface PlayerLike {
  id(): PlayerID;
  smallID(): number;
  isPlayer(): boolean;
  type(): PlayerType;
  isLobbyCreator(): boolean;
  numTilesOwned(): number;
  troops(): number;
  /** Its soldiers out on attacks: they left troops(), and still have to be
   *  fed. */
  troopsSent(): number;
  gold(): Gold;
  units(type: UnitType): readonly UnitLike[];
  /** The continents and seas it has land on, one bit each (engine-lib Continents). */
  continents(): number;
  /**
   * SovNation: soldiers its towns called up for a general mobilization, on
   * top of its army; null when there is none (engine game/influence).
   */
  levied(): number | null;
}

export interface UnitLike {
  type(): UnitType;
  owner(): PlayerLike;
  tile(): TileRef;
  lastTile(): TileRef;
  isActive(): boolean;
  isUnderConstruction(): boolean;
  /**
   * Built, but out of service for a while: just captured, struck, or switched
   * off by an EMP missile.
   */
  isConverting(): boolean;
  /** SovNation: switched off by an EMP missile. */
  isDisabled(): boolean;
  troops(): number;
  level(): number;
  health(): number;
  maxHealth(): number;
  /** Throws on a unit that is not a ship of war. */
  warshipState(): Readonly<WarshipState>;
}

export interface GameLike extends GameMap {
  owner(ref: TileRef): PlayerLike | TerraNullius;
  isSpawnImmunityActive(): boolean;
  isNationSpawnImmunityActive(): boolean;
  anyUnitNearby(
    tile: TileRef,
    searchRange: number,
    types: readonly UnitType[],
    predicate: (unit: UnitLike) => boolean,
    playerId?: PlayerID,
    includeUnderConstruction?: boolean,
  ): boolean;
  nearbyUnits(
    tile: TileRef,
    searchRange: number,
    types: UnitType | readonly UnitType[],
    predicate?: UnitPredicate,
    includeUnderConstruction?: boolean,
  ): Array<{ unit: UnitLike; distSquared: number }>;
}

/**
 * The read surface of TileSet, mirroring the parts of ReadonlySet that
 * simulation code uses. A native Set<TileRef> also satisfies this interface.
 */
export interface ReadonlyTileSet {
  readonly size: number;
  has(tile: TileRef): boolean;
  forEach(
    callback: (tile: TileRef, tile2: TileRef, set: ReadonlyTileSet) => void,
  ): void;
  values(): IterableIterator<TileRef>;
  [Symbol.iterator](): IterableIterator<TileRef>;
  /** A copy, in the same order: the fastest way through all of them. */
  toArray(): Uint32Array;
}

export type UnitPredicate = (value: {
  unit: UnitLike;
  distSquared: number;
}) => boolean;
