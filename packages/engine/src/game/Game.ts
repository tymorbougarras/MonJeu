import type { FleetMissionStatus } from "@sovnation/engine-api/game/Fleets";
import { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  AllianceInfo,
  AllPlayers,
  BuildableUnit,
  Cell,
  Difficulty,
  EmojiMessage,
  GameUpdates,
  Gold,
  LandingStatus,
  MessageType,
  Nation,
  NukeState,
  PlayerBuildableUnitType,
  PlayerID,
  PlayerInfo,
  PlayerProfile,
  PlayerType,
  Relation,
  SamLauncherState,
  SpawnArea,
  Team,
  TerraNullius,
  Tick,
  TrainType,
  TransportShipState,
  UnitInfo,
  UnitType,
  WarshipState,
} from "@sovnation/engine-api/game/GameTypes";
import {
  GameUpdate,
  PlayerUpdate,
  UnitUpdate,
  ShipHull,
} from "@sovnation/engine-api/game/GameUpdates";
import {
  GameLike,
  PlayerLike,
  ReadonlyTileSet,
  UnitLike,
  UnitPredicate,
} from "@sovnation/engine-api/game/ReadViews";
import {
  AllPlayersStats,
  ClientID,
  GameID,
} from "@sovnation/engine-api/Schemas";
import type { FootWays } from "@sovnation/engine-lib/game/FootWays";
import { MotionPlanRecord } from "@sovnation/engine-lib/game/MotionPlans";
import type { Tiles } from "@sovnation/engine-lib/game/ShutFront";
import type { ClosedBy } from "@sovnation/engine-lib/game/WorldEvents";
import type { EngineConfig } from "../configuration/EngineConfig";
import type { Bridgehead } from "../execution/Bridgehead";
import { AbstractGraph } from "../pathfinding/algorithms/AbstractGraph";
import { PathFinder } from "../pathfinding/types";
import type { ExecRecord, SnapshotWriter } from "../snapshot/SnapshotContext";
import type { Column } from "./ArmyColumns";
import type { ConquestLedger } from "./ConquestLedger";
import type { FleetMission } from "./Fleet";
import type { InfluenceBook } from "./influence/InfluenceBook";
import { RailNetwork } from "./RailNetwork";
import type { ClosedWater } from "./SeaChart";
import type { SeaTraffic } from "./SeaTraffic";
import { Stats } from "./Stats";
import type { WarLedger } from "./WarLedger";

/** Who a human taking over a player is, as their start info gives it. */
export type PlayerIdentity = Pick<
  PlayerInfo,
  "name" | "clanTag" | "isLobbyCreator" | "friends"
>;

export interface OwnerComp {
  owner: Player;
}

export interface UnitParamsMap {
  [UnitType.TransportShip]: {
    troops?: number;
    targetTile?: TileRef;
  };

  [UnitType.Army]: {
    troops: number;
    targetTile?: TileRef;
  };

  [UnitType.Warship]: {
    patrolTile: TileRef;
  };

  [UnitType.Shell]: Record<string, never>;

  [UnitType.SAMMissile]: {
    targetUnit: Unit;
  };

  [UnitType.Port]: Record<string, never>;

  [UnitType.AtomBomb]: {
    targetTile?: number;
    trajectory: TileRef[];
  };

  [UnitType.HydrogenBomb]: {
    targetTile?: number;
    trajectory: TileRef[];
  };

  [UnitType.MIRV]: {
    targetTile?: number;
    targetPlayer?: Player | TerraNullius;
  };

  [UnitType.MIRVWarhead]: {
    targetTile?: number;
    trajectory: TileRef[];
  };

  [UnitType.TradeShip]: {
    targetUnit: Unit;
    lastSetSafeFromPirates?: number;
  };

  [UnitType.Train]: {
    trainType: TrainType;
    targetUnit?: Unit;
    loaded?: boolean;
  };

  [UnitType.Factory]: Record<string, never>;

  [UnitType.MissileSilo]: Record<string, never>;

  [UnitType.DefensePost]: Record<string, never>;

  [UnitType.SAMLauncher]: Record<string, never>;

  [UnitType.City]: Record<string, never>;

  [UnitType.Airport]: Record<string, never>;

  [UnitType.Farm]: Record<string, never>;

  /** targetUnit: the destination airport. */
  [UnitType.CargoPlane]: {
    targetUnit: Unit;
  };

  /** targetUnit: the fighter's base (airport or carrier). */
  [UnitType.FighterJet]: {
    targetUnit: Unit;
  };

  [UnitType.TransportPlane]: {
    troops: number;
    targetTile: TileRef;
  };

  [UnitType.AircraftCarrier]: {
    patrolTile: TileRef;
  };
  [UnitType.Submarine]: {
    patrolTile: TileRef;
  };
  /** targetUnit: its base (airport or carrier). */
  [UnitType.Bomber]: {
    targetUnit: Unit;
  };
  [UnitType.CruiseMissile]: {
    targetTile: TileRef;
  };
  /** targetUnit: the building it is aimed at. */
  [UnitType.EmpMissile]: {
    targetTile: TileRef;
    targetUnit: Unit;
    trajectory: TileRef[];
  };
  [UnitType.CoastalBattery]: Record<string, never>;
  [UnitType.OilWell]: Record<string, never>;
  [UnitType.GoldMine]: Record<string, never>;
  [UnitType.UraniumMine]: Record<string, never>;
  [UnitType.Plantation]: Record<string, never>;
  [UnitType.Fishery]: Record<string, never>;
  [UnitType.RareEarthMine]: Record<string, never>;
  [UnitType.GasField]: Record<string, never>;
  [UnitType.GrainFields]: Record<string, never>;
  [UnitType.LumberCamp]: Record<string, never>;
  /** targetTile: the bank across; the bridge itself stands on its own. */
  [UnitType.MilitaryBridge]: {
    targetTile: TileRef;
  };
}

// Type helper to get params type for a specific unit type
export type UnitParams<T extends UnitType> = UnitParamsMap[T];

export type AllUnitParams = UnitParamsMap[keyof UnitParamsMap];

export interface Execution {
  isActive(): boolean;
  activeDuringSpawnPhase(): boolean;
  init(mg: Game, ticks: number): void;
  tick(ticks: number): void;
  /**
   * The motion plan of what it moves, told again to a view that never got it
   * (a restored game), before the move of tick `ticks`. Without one, those
   * units report each step.
   */
  motionPlanAt?(ticks: number): MotionPlanRecord | null;
  /**
   * Serializes this execution for a game snapshot (see
   * packages/engine/src/snapshot/README.md). Every class registers an
   * ExecutionSnapshotType in snapshot/ExecutionRegistry.ts.
   */
  snapshot(w: SnapshotWriter): ExecRecord;
}

export interface Attack {
  id(): string;
  retreating(): boolean;
  retreated(): boolean;
  orderRetreat(): void;
  executeRetreat(): void;
  target(): Player | TerraNullius;
  attacker(): Player;
  /** Its soldiers, those on the way there and those who fight. */
  troops(): number;
  /** Those who fight. */
  atFront(): number;
  /** Where they stand (null: a game without an army field). */
  column(): Column | null;
  setTroops(troops: number): void;
  /** That share (0..1) of its soldiers dies, wherever they are. */
  lose(share: number): void;
  isActive(): boolean;
  /** It is over; whoever it still had is lost. */
  delete(): void;
  // The tile the attack originated from, mostly used for boat attacks.
  sourceTile(): TileRef | null;
  // SovNation: the border tile a single-front attack was aimed at, or null
  // for an attack along the whole shared border.
  frontTile(): TileRef | null;
  addBorderTile(tile: TileRef): void;
  removeBorderTile(tile: TileRef): void;
  clearBorder(): void;
  borderSize(): number;
  // Target tiles this attack is about to fight over.
  borderTiles(): ReadonlySet<TileRef>;
  clusteredPositions(): TileRef[];
}

export interface AllianceRequest {
  accept(): void;
  /** `unanswered`: nobody turned it down, its time ran out. */
  reject(unanswered?: boolean): void;
  requestor(): Player;
  recipient(): Player;
  createdAt(): Tick;
  status(): "pending" | "accepted" | "rejected";
}

export interface Alliance {
  requestor(): Player;
  recipient(): Player;
  createdAt(): Tick;
  expiresAt(): Tick;
  other(player: Player): Player;
}

export interface MutableAlliance extends Alliance {
  expire(): void;
  other(player: Player): Player;
  bothAgreedToExtend(): boolean;
  addExtensionRequest(player: Player): void;
  id(): number;
  extend(): void;
  onlyOneAgreedToExtend(): boolean;

  agreedToExtend(player: Player): boolean;
}

export function isUnit(unit: unknown): unit is Unit {
  return (
    unit &&
    typeof unit === "object" &&
    "isUnit" in unit &&
    typeof unit.isUnit === "function" &&
    unit.isUnit()
  );
}

export interface EngineUnitInfo extends UnitInfo {
  // extraUnits shifts the cost curve as if the player already had that many
  // additional units/levels — used to price the later steps of a bulk upgrade.
  cost: (game: Game, player: Player, extraUnits?: number) => Gold;
}

/** SovNation: a submarine that lies off a building of the enemy's coast. */
export interface Siege {
  building: Unit;
  /** The tick it came within reach. */
  since: Tick;
}

export interface Unit extends UnitLike {
  isUnit(): this is Unit;

  // Common properties.
  id(): number;
  type(): UnitType;
  owner(): Player;
  info(): EngineUnitInfo;
  isMarkedForDeletion(): boolean;
  markForDeletion(): void;
  isOverdueDeletion(): boolean;
  delete(displayMessage?: boolean, destroyer?: Player, by?: Unit): void;
  tile(): TileRef;
  lastTile(): TileRef;
  move(tile: TileRef): void;
  isActive(): boolean;
  setOwner(owner: Player): void;
  touch(): void;
  /** SovNation: where the hull of a ship of a fleet is, and heads. */
  setHull(hull: ShipHull): void;
  hash(): number;
  toUpdate(): UnitUpdate;
  hasTrainStation(): boolean;
  setTrainStation(trainStation: boolean): void;
  wasDestroyedByEnemy(): boolean;
  destroyer(): Player | undefined;

  // Train
  trainType(): TrainType | undefined;
  isLoaded(): boolean | undefined;
  setLoaded(loaded: boolean): void;

  // Targeting
  setTargetTile(cell: TileRef | undefined): void;
  targetTile(): TileRef | undefined;
  targetPlayer(): Player | TerraNullius | undefined;
  setTrajectoryIndex(i: number): void;
  trajectoryIndex(): number;
  trajectory(): TileRef[];
  setTargetUnit(unit: Unit | undefined): void;
  targetUnit(): Unit | undefined;
  setTargetedBySAM(targeted: boolean): void;
  targetedBySAM(): boolean;
  setReachedTarget(): void;
  reachedTarget(): boolean;
  isTargetable(): boolean;
  setTargetable(targetable: boolean): void;

  // Health
  hasHealth(): boolean;
  warshipState(): WarshipState;
  updateWarshipState(update: Partial<WarshipState>): void;
  transportShipState(): TransportShipState;
  updateTransportShipState(update: Partial<TransportShipState>): void;
  nukeState(): NukeState;
  updateNukeState(update: Partial<NukeState>): void;

  health(): number;
  /** Effective max health, including any warship veterancy bonus. */
  maxHealth(): number;
  modifyHealth(delta: number, attacker?: Player, by?: Unit): void;

  // Warship veterancy
  /** Current veterancy level from warshipState (0 for non-warships). */
  veterancy(): number;
  /** Record this warship destroying an enemy unit (drives veterancy gain). */
  recordKill(targetType: UnitType): void;
  /** Record this warship capturing a trade ship (drives veterancy gain). */
  recordTradeCapture(): void;

  /** A captured structure still converting to its new owner. */
  isConverting(): boolean;
  /**
   * The test panel's repair and damage: `health` of its full health, out of
   * service for `ticks` from now (0: in service at once).
   */
  setCondition(health: number, ticks: number): void;
  /** SovNation: out of service for at least `ticks` more, as when captured. */
  knockOut(ticks: number): void;
  /** Tick at which the conversion ends (0 if never captured). */
  conversionEnd(): number;
  /** Tick at which its last stop by a strike ends or ended (0 if it never was
   *  struck, or was captured since). */
  struckEnd(): number;

  // SovNation: EMP missiles (engine-lib/game/EmpRules.ts)
  /**
   * Switches it off for at least `ticks` more; 0 switches it back on. `by`:
   * whose submarines hold it (execution/utils/Siege.ts).
   */
  disable(ticks: number, by?: Player | null): void;
  /** Whose submarines hold it out of service now, or null. */
  heldBy(): Player | null;
  /** Tick at which an EMP missile's effect ends (0 if never hit). */
  disabledEnd(): number;
  /** Tick it last launched one, -Infinity if it never did. */
  empFiredAt(): number;
  /**
   * SovNation: when its owner last sent this ship somewhere (a tick), or
   * -Infinity. Sent again where it already is, or was going, it is an order
   * all the same.
   */
  orderedAt(): number;
  noteOrder(): void;
  /** The mission of its owner's this ship is on (Player.fleetMissions), or
   *  null: it is free and guards the coast. */
  missionId(): number | null;
  setMissionId(id: number | null): void;
  /** Submarines: the gun or the port it lies off, and since when. */
  siege(): Siege | null;
  setSiege(siege: Siege | null): void;
  /** What a merchant still carries, in thousandths, and the passages where it
   *  has paid on this voyage (a bit each, engine-lib/game/Passages.ts). */
  cargoLeft(): number;
  tollsPaid(): number;
  payToll(passage: number, share: number): void;
  /** How long the voyage of a merchant is, from port to port (tiles). */
  voyage(): number;
  setVoyage(tiles: number): void;
  noteEmpFired(): void;
  /** Tick from which it can stop one (launchers and defence posts). */
  empGuardReadyAt(): number;
  setEmpGuardReadyAt(tick: number): void;

  // SovNation: coastal batteries (execution/CoastalBatteryExecution.ts)
  /** Tick a battery last fired at this ship, -Infinity if none ever did. */
  coastalShellAt(): number;
  noteCoastalShell(): void;
  /** Tick this ship last shelled the land, -Infinity if it never did. */
  firedAshoreAt(): number;
  noteFiredAshore(): void;
  /** One more ship's shell on this building; how many it took lately. */
  noteShoreShell(): number;
  forgetShoreShells(): void;
  /** Tick this ship last sailed in waters `owner`'s batteries watch. */
  lastInWatersOf(owner: Player): number;
  noteInWatersOf(owner: Player): void;

  // Troops
  setTroops(troops: number): void;
  troops(): number;

  // --- UNIT SPECIFIC ---

  // SAMs & Missile Silos
  launch(): void;
  reloadMissile(): void;
  isInCooldown(): boolean;
  missileTimerQueue(): number[];
  samLauncherState(): SamLauncherState | undefined;

  // Trade Ships
  setSafeFromPirates(): void; // Only for trade ships
  isSafeFromPirates(): boolean; // Only for trade ships

  // Construction phase on structures
  isUnderConstruction(): boolean;
  setUnderConstruction(underConstruction: boolean): void;

  // Upgradable Structures
  level(): number;
  increaseLevel(): void;
  decreaseLevel(destroyer?: Player): void;
  /**
   * Scenario editor: the structure as if built at this level, not upgraded
   * to it: loaded, and a SAM at its full range at once.
   */
  placeAtLevel(level: number): void;
}

export interface Embargo {
  createdAt: Tick;
  isTemporary: boolean;
  target: Player;
}

export interface DisconnectSnapshot {
  currentTick: number;
  teamTiles: number;
  totalLand: number;
  wasAlive: boolean;
}

export interface Player extends PlayerLike {
  // Basic Info
  smallID(): number;
  info(): PlayerInfo;
  setPlayerInfo(info: PlayerInfo): void;
  name(): string;
  displayName(): string;
  clanTag(): string | null;
  clientID(): ClientID | null;
  id(): PlayerID;
  type(): PlayerType;
  isPlayer(): this is Player;
  toString(): string;
  isLobbyCreator(): boolean;
  /** A scenario nation a human may be assigned (docs/ScenarioEditor.md). */
  playable(): boolean;
  setPlayable(playable: boolean): void;

  // State & Properties
  isAlive(): boolean;
  isTraitor(): boolean;
  markTraitor(): void;
  // Doomsday Clock (anti-stall): marked when below the rising territory bar.
  inDoomsdayClock(): boolean;
  /** Territory is actively rotting away (the final doomsday phase). */
  isDecaying(): boolean;
  markRotted(): void;
  doomsdayClockTicks(): number;
  enterDoomsdayClock(): void;
  clearDoomsdayClock(): void;
  largestClusterBoundingBox: { min: Cell; max: Cell } | null;
  /** SovNation: the drop zones of its latest airlifts (execution/Bridgehead.ts). */
  bridgeheads: Bridgehead[];
  /** SovNation: what its ships are told to do (execution/fleet). */
  fleetMissions: FleetMission[];
  /** What its own screen shows of them. */
  setFleet(status: FleetMissionStatus[] | null): void;
  /** SovNation: its landing under way, for its owner's screen. */
  setLanding(landing: LandingStatus | null): void;
  readonly landing: LandingStatus | null;
  /** SovNation: where its boats that wait for their soldiers will land. */
  boatsWaiting(): readonly TileRef[];
  lastTileChange(): Tick;
  /** Has its land looked at again: an attack may find it walled in. */
  stirLand(): void;
  /** Counter bumped on every ownership change of one of this player's tiles (also when its border set can change). */
  tileChangeVersion(): number;
  /** Whether its structures may have lost their land since this was asked. */
  takeUnsettled(): boolean;
  /** Whether some that did stayed its own: they are looked over again. */
  structuresLeftBehind(some: boolean): void;

  isDisconnected(): boolean;
  markDisconnected(
    isDisconnected: boolean,
    snapshot?: DisconnectSnapshot,
  ): void;
  disconnectSnapshot(): DisconnectSnapshot | null;
  disconnectedAtTick(): number | null;

  hasSpawned(): boolean;
  setSpawnTile(spawnTile: TileRef): void;
  spawnTile(): TileRef | undefined;

  // Territory
  tiles(): ReadonlyTileSet;
  borderTiles(): ReadonlyTileSet;
  numTilesOwned(): number;
  conquer(tile: TileRef): void;
  relinquish(tile: TileRef): void;

  // Resources & Troops
  gold(): Gold;
  /** Sets gold outright, as starting gold is: not counted as income. */
  setGold(gold: Gold): void;
  addGold(toAdd: Gold, tile?: TileRef): void;
  removeGold(toRemove: Gold): Gold;

  // Cumulative trade revenue, surfaced on the live PlayerUpdate so clients can
  // compute per-source gold rates (leaderboard "Ship/Train Trade Gold/min").
  // Mirrors StatsSchemas GOLD_INDEX_TRADE / GOLD_INDEX_TRAIN_* semantics.
  tradeGold(): Gold;
  addTradeGold(toAdd: Gold): void;
  trainGold(): Gold;
  addTrainGold(toAdd: Gold): void;

  // Cumulative piracy revenue (captured trade ships; GOLD_INDEX_STEAL).
  piracyGold(): Gold;
  addPiracyGold(toAdd: Gold): void;

  // Cumulative gold received from ALL sources (workers, trade, trains,
  // piracy, conquest, donations). Incremented inside addGold(); surfaced on
  // the live PlayerUpdate for the leaderboard "Gold Income/min" column.
  goldEarned(): Gold;
  troops(): number;
  setTroops(troops: number): void;
  addTroops(troops: number): void;
  removeTroops(troops: number): number;

  // Units
  // Fixed-arity + array overloads instead of a rest parameter: the rest array
  // would be allocated on every call, and this is one of the hottest calls in
  // the simulation. With no arguments the player's live unit array is
  // returned — do not mutate it; typed queries return a fresh snapshot array.
  units(): Unit[];
  units(types: readonly UnitType[]): Unit[];
  units(type: UnitType, type2?: UnitType, type3?: UnitType): Unit[];
  unitCount(type: UnitType): number;
  unitsConstructed(type: UnitType): number;
  unitsOwned(type: UnitType): number;
  /** SovNation: EMP missiles fired in the last minute, for the next's price. */
  empShotsLately(): number;
  noteEmpShot(): void;
  buildableUnits(
    tile: TileRef | null,
    units?: readonly PlayerBuildableUnitType[],
    includeBuildPreview?: boolean,
  ): BuildableUnit[];
  // free skips the gold check and charge, for units the game hands out.
  canBuild(
    type: UnitType,
    targetTile: TileRef,
    validTiles?: TileRef[] | null,
    free?: boolean,
  ): TileRef | false;
  buildUnit<T extends UnitType>(
    type: T,
    spawnTile: TileRef,
    params: UnitParams<T>,
    free?: boolean,
  ): Unit;

  // Returns the existing unit that can be upgraded,
  // or false if it cannot be upgraded.
  // New units of the same type can upgrade existing units.
  // e.g. if a place a new city here, can it upgrade an existing city?
  findUnitToUpgrade(type: UnitType, targetTile: TileRef): Unit | false;
  canUpgradeUnit(unit: Unit): boolean;
  upgradeUnit(unit: Unit): void;
  /** How many more SAM launchers it may own, by its size (samLimit). */
  samsLeft(): number;
  captureUnit(unit: Unit): void;

  // Relations & Diplomacy
  nearby(): (Player | TerraNullius)[];
  sharesBorderWith(other: Player | TerraNullius): boolean;
  relation(other: Player): Relation;
  allRelationsSorted(): { player: Player; relation: Relation }[];
  updateRelation(other: Player, delta: number): void;
  decayRelations(): void;
  isOnSameTeam(other: Player): boolean;
  // Either allied or on same team.
  isFriendly(other: Player, treatAFKFriendly?: boolean): boolean;
  /** SovNation: a friend, or a country a signed peace holds with. */
  isPeacefulWith(other: Player): boolean;
  team(): Team | null;
  /** Scenario editor: puts the nation on a team, or on none. */
  setTeam(team: Team | null): void;
  incomingAllianceRequests(): AllianceRequest[];
  outgoingAllianceRequests(): AllianceRequest[];
  alliances(): MutableAlliance[];
  expiredAlliances(): Alliance[];
  allies(): Player[];
  isAlliedWith(other: Player): boolean;
  allianceWith(other: Player): MutableAlliance | null;
  allianceInfo(other: Player): AllianceInfo | null;
  canSendAllianceRequest(other: Player): boolean;
  breakAlliance(alliance: Alliance): void;
  removeAllAlliances(): void;
  createAllianceRequest(recipient: Player): AllianceRequest | null;
  betrayals(): number;

  // Targeting
  canTarget(other: Player): boolean;
  target(other: Player): void;
  targets(): Player[];
  transitiveTargets(): Player[];

  // Communication
  canSendEmoji(recipient: Player | typeof AllPlayers): boolean;
  outgoingEmojis(): EmojiMessage[];
  sendEmoji(recipient: Player | typeof AllPlayers, emoji: string): void;
  canSendQuickChat(recipient: Player): boolean;
  recordQuickChat(recipient: Player): void;

  // Donation
  canDonateGold(recipient: Player): boolean;
  canDonateTroops(recipient: Player): boolean;
  /** Ticks before another gift to `recipient`, 0 when none is needed. */
  donationWait(recipient: Player): Tick;
  donateTroops(recipient: Player, troops: number): boolean;
  donateGold(recipient: Player, gold: Gold): boolean;
  canDeleteUnit(): boolean;
  recordDeleteUnit(): void;
  canEmbargoAll(): boolean;
  recordEmbargoAll(): void;

  // Embargo
  hasEmbargoAgainst(other: Player): boolean;
  // Excludes the temporary embargo every attacked player places on its attacker
  hasManualEmbargoAgainst(other: Player): boolean;
  tradingPartners(): Player[];
  addEmbargo(other: Player, isTemporary: boolean): void;
  getEmbargoes(): Embargo[];
  stopEmbargo(other: Player): void;
  endTemporaryEmbargo(other: Player): void;
  canTrade(other: Player): boolean;

  // Attacking.
  canAttack(tile: TileRef): boolean;
  canAttackPlayer(player: Player, treatAFKFriendly?: boolean): boolean;
  isImmune(): boolean;

  createAttack(
    target: Player | TerraNullius,
    troops: number,
    sourceTile: TileRef | null,
    border: Set<number>,
    frontTile?: TileRef | null,
  ): Attack;
  outgoingAttacks(): Attack[];
  incomingAttacks(): Attack[];
  orderRetreat(attackID: string): void;
  executeRetreat(attackID: string): void;

  // Misc
  toUpdate(
    statsOut?: number[],
    attackTroopsOut?: number[],
  ): PlayerUpdate | null;
  playerProfile(): PlayerProfile;
  // WARNING: this operation is expensive.
  bestTransportShipSpawn(tile: TileRef): TileRef | false;
}

export interface Game extends GameLike {
  // Map & Dimensions
  isOnMap(cell: Cell): boolean;
  width(): number;
  height(): number;
  map(): GameMap;
  miniMap(): GameMap;
  /** Bumped when a tile changes hands, or its fallout or its terrain does. */
  territoryVersion(): number;
  forEachTile(fn: (tile: TileRef) => void): void;
  // Zero-allocation neighbor iteration (cardinal only), in the same N, S, W, E
  // order as neighbors().
  forEachNeighbor(tile: TileRef, callback: (neighbor: TileRef) => void): void;
  // Writes the cardinal neighbors of ref into out (same N, S, W, E order as
  // neighbors()) and returns the count. Reuse out across calls to avoid
  // allocation.
  neighbors4(ref: TileRef, out: TileRef[]): number;
  neighbors8(ref: TileRef, out: TileRef[]): number;
  // Zero-allocation neighbor iteration for performance-critical cluster calculation
  // Alternative to neighborsWithDiag() that returns arrays
  // Avoids creating intermediate arrays and uses a callback for better performance
  forEachNeighborWithDiag(
    tile: TileRef,
    callback: (neighbor: TileRef) => void,
  ): void;

  // Player Management
  player(id: PlayerID): Player;
  players(): Player[];
  allPlayers(): Player[];
  playerByClientID(id: ClientID): Player | null;
  playerBySmallID(id: number): Player | TerraNullius;
  /** SovNation army field: told of every change of a tile's owner. */
  setTileOwnerListener(
    fn: ((tile: TileRef, prev: number, next: number) => void) | null,
  ): void;
  /**
   * SovNation coastal batteries: the shore tiles that changed hands since the
   * last call, some more than once. A restored game starts from none.
   */
  takeTurnedShore(): readonly TileRef[];
  hasPlayer(id: PlayerID): boolean;
  addPlayer(playerInfo: PlayerInfo): Player;
  terraNullius(): TerraNullius;
  owner(ref: TileRef): Player | TerraNullius;

  teams(): Team[];
  teamTilesOwned(team: Team): number;
  totalLandTiles(): number;
  teamSpawnArea(team: Team): SpawnArea | undefined;

  // Alliances
  /**
   * Makes the two players allies from now, as an accepted request does,
   * for the config's alliance duration. Throws if they already are.
   */
  createAlliance(requestor: Player, recipient: Player): MutableAlliance;
  expireAlliance(alliance: Alliance): void;

  // Immunity timer
  isSpawnImmunityActive(): boolean;
  isNationSpawnImmunityActive(): boolean;
  elapsedGameSeconds(): number;

  // Game State
  ticks(): Tick;
  inSpawnPhase(): boolean;
  endSpawnPhase(): void;
  queueViewResync(): void;
  executeNextTick(): GameUpdates;
  drainPendingUpdates(): GameUpdates;
  drainPackedTileUpdates(): Uint32Array;
  recordMotionPlan(record: MotionPlanRecord): void;
  drainPackedMotionPlans(): Uint32Array | null;
  drainPackedPlayerUpdates(): Float64Array | null;
  drainPackedAttackUpdates(): Float64Array | null;
  // null ends the game with no winner (a cancelled match, e.g. a ranked game
  // that didn't fill): the record is archived winnerless and never ranked.
  setWinner(
    winner: Player | Team | null,
    allPlayersStats: AllPlayersStats,
  ): void;
  getWinner(): Player | Team | null;
  config(): EngineConfig;
  isPaused(): boolean;
  setPaused(paused: boolean): void;

  // Units
  unit(id: number): Unit | undefined;
  // See Player.units() for why this is not a rest parameter.
  units(): Unit[];
  units(types: readonly UnitType[]): Unit[];
  units(type: UnitType, type2?: UnitType, type3?: UnitType): Unit[];
  unitCount(type: UnitType): number;
  unitInfo(type: UnitType): EngineUnitInfo;
  hasUnitNearby(
    tile: TileRef,
    searchRange: number,
    type: UnitType,
    playerId?: PlayerID,
    includeUnderConstruction?: boolean,
  ): boolean;
  anyUnitNearby(
    tile: TileRef,
    searchRange: number,
    types: readonly UnitType[],
    predicate: (unit: Unit) => boolean,
    playerId?: PlayerID,
    includeUnderConstruction?: boolean,
  ): boolean;
  nearbyUnits(
    tile: TileRef,
    searchRange: number,
    types: UnitType | readonly UnitType[],
    predicate?: UnitPredicate,
    includeUnderConstruction?: boolean,
  ): Array<{ unit: Unit; distSquared: number }>;

  addExecution(...exec: Execution[]): void;
  executions(): Execution[];
  removeExecution(exec: Execution): void;
  /**
   * SovNation: said by an execution at the end of its tick: until that tick
   * the only thing left for it to do is to end with its building. It isn't
   * ticked again before, unless a building or a nuke comes, goes, changes
   * hands or changes in any way: then all are, once (wakeExecutions).
   */
  rest(exec: Execution, until: Tick): void;
  wakeExecutions(): void;
  takeoverPlayer(
    player: Player | PlayerID,
    localClientID: ClientID,
    identity?: PlayerIdentity,
  ): void;
  convertHumanToNation(player: Player | PlayerID, gameID: GameID): Execution;
  clearHumanPlayer(player: Player | PlayerID): void;
  clearOtherHumans(keptPlayer: Player | PlayerID): void;
  applySingleplayerConfig(difficulty?: Difficulty): void;
  displayMessage(
    message: string,
    type: MessageType,
    playerID: PlayerID | null,
    goldAmount?: bigint,
    params?: Record<string, string | number>,
    unitID?: number,
    focusPlayerID?: PlayerID,
    focusTile?: TileRef,
  ): void;
  displayIncomingUnit(
    unitID: number,
    message: string,
    type: MessageType,
    playerID: PlayerID | null,
  ): void;

  displayChat(
    message: string,
    category: string,
    target: PlayerID | undefined,
    playerID: PlayerID | null,
    isFrom: boolean,
    recipient: string,
  ): void;

  // Nations
  nations(): Nation[];
  addNation(info: PlayerInfo, team?: Team | null): Player;
  // Scenario editor (docs/ScenarioEditor.md)
  removeNation(nation: Player): void;
  restoreNation(info: PlayerInfo): void;
  removeAlliance(alliance: Alliance): void;
  setNationInfo(nation: Player, info: PlayerInfo): void;
  /**
   * Writes the authored terrain of the tiles and repairs the terrain around
   * them, except what waits for endTerrainEdit() (WaterManager.editTerrain).
   */
  setTerrain(tiles: readonly TileRef[], terrain: readonly number[]): void;
  /** Redoes the ocean bit and the depth of water with no coast. */
  endTerrainEdit(): void;
  /** The map16x the map generator would make from the minimap. */
  downscaleMiniMap(): GameMap;
  /**
   * Relabels the water components and rebuilds the water graph after
   * terrain edits. The scenario editor runs it before test play.
   */
  rebuildWaterGraph(): void;

  numTilesWithFallout(): number;
  stats(): Stats;

  addUpdate(update: GameUpdate): void;
  railNetwork(): RailNetwork;
  /**
   * Bumped whenever a City, Port or Factory is added or removed (the
   * structures the rail network connects) and whenever land turns to water
   * (rail paths route around it), so rail previews can be memoised while
   * other units churn.
   */
  structureVersion(): number;
  /** MIRVs launched so far by anyone; each one raises the next one's price. */
  mirvsLaunched(): number;
  recordMirvLaunch(): void;
  /**
   * Round-robin counter per ship kind, used to spread the ships' water
   * pathfinder rebuilds over WaterPathFinder.STAGGER_SPREAD ticks.
   */
  nextShipStagger(kind: "tradeShip" | "transportShip"): number;
  /** Tick each player was last hit by a nation MIRV, shared by all nations. */
  nationMirvTargets(): Map<PlayerID, Tick>;
  /** SovNation: who took land from whom (the nations' rapport de force). */
  conquests(): ConquestLedger;
  /** SovNation: who is at war with whom, and who made peace. */
  wars(): WarLedger;
  /** SovNation: what is done in the shadows, and by whom. */
  influences(): InfluenceBook;
  /** SovNation: the ships of the fleets on the water. */
  sea(): SeaTraffic;
  conquerPlayer(conqueror: Player, conquered: Player): void;
  miniWaterHPA(): PathFinder<number> | null;
  miniWaterGraph(): AbstractGraph | null;
  /**
   * SovNation: the map as ships know it today: water under ice reads as land
   * there (SeaChart). map() itself, for whoever looks for a way by water, in
   * a game without seasons. Read only.
   */
  seaMap(): GameMap;
  /** The same for the half-size map that routes are searched on. */
  seaMiniMap(): GameMap;
  /** SovNation: whether `tile` is water that is closed to ships today. */
  isClosedWater(tile: TileRef): boolean;
  /** SovNation: whether an island is drawn on the water at `tile`: ships go
   *  round it (DrawnIsles.ts). */
  isDrawnIsle(tile: TileRef): boolean;
  /** SovNation: whether a ship at `tile` is caught in the ice, with no way out. */
  isIcebound(tile: TileRef): boolean;
  /** SovNation: whether ships go from one to the other when nothing is frozen. */
  joinedInSummer(a: TileRef, b: TileRef): boolean;
  /** SovNation: what keeps attacks on foot off that land now, a flood, a
   *  sandstorm or a fire (ClosedGround.ts); null almost everywhere. */
  closedGround(tile: TileRef): ClosedBy | null;
  /** SovNation: what closes all of `front`, tiles of one country, to attacks
   *  on `target` (its small id), or null (engine-lib's ShutFront). */
  shutFront(
    front: Tiles,
    target: number,
    about?: TileRef | null,
  ): TileRef | null;
  /** SovNation: closes water to ships besides the winter's ice (WaterManager). */
  closeWater(closed: ClosedWater): void;
  /**
   * SovNation: breaks the ice within `radius` tiles of `tile`, at least that
   * under it; it opens to every ship within two seconds and stays open until
   * it would have thawed. `by` is what broke it. False when there was none.
   */
  breakIce(tile: TileRef, radius: number, by: UnitType): boolean;
  /** SovNation: whether there is unbroken ice on the water at `tile`. */
  isSolidIce(tile: TileRef): boolean;
  /** SovNation: whether the water at `tile` dried up: ships lie there until it
   *  is back, those that break the ice too. */
  isDryBed(tile: TileRef): boolean;
  /** Where armies walk over ice and dry beds, null in a game without seasons. */
  footWays(): FootWays | null;
  /** SovNation: whether the ice on the water at `tile` is broken. */
  isBrokenIce(tile: TileRef): boolean;
  /**
   * SovNation: the open water closest to `tile` by sea, across the ice, that
   * `barred` does not refuse; null when there is none within `reach` tiles.
   */
  openWaterBeyondIce(
    tile: TileRef,
    reach: number,
    barred: (tile: TileRef) => boolean,
  ): TileRef | null;
  /**
   * SovNation: routes on the seas as if nothing was frozen, for ships that
   * break the ice. Null in a game without seasons.
   */
  summerWaterHPA(): PathFinder<number> | null;
  summerWaterGraph(): AbstractGraph | null;
  getWaterComponent(tile: TileRef): number | null;
  hasWaterComponent(tile: TileRef, component: number): boolean;
  /**
   * Returns the approximate number of water tiles in the component
   * containing `tile`, or null if the tile has no water component. Useful for
   * filtering tiny water bodies (e.g. preventing AI port placement on ponds).
   */
  getWaterComponentSize(tile: TileRef): number | null;
  /**
   * Returns the set of water components that `player` shares with at least one
   * valid trade partner (cached). Used by nation AI for port-placement
   * heuristics. `null` means no usable water body for ports.
   */
  sharedWaterComponents(player: Player): Set<number> | null;
  /** Incremented each time the water navigation graph is rebuilt (e.g. after nuke terrain change). */
  waterGraphVersion(): number;

  /** Queue a land tile for conversion to water (batched every few ticks). Tile must be unowned. */
  queueWaterConversion(tile: TileRef): void;

  /** Queue a tile that was inside a nuke blast radius (for nukeable layer destruction). */
  queueNukeImpact(tile: TileRef): void;

  /** Drain all tiles from nuke impacts this tick. Called once per tick. */
  drainNukeImpacts(): TileRef[];
}
