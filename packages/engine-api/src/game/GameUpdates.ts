import { CheatOrder, CheatRefusal } from "../Cheats";
import { AllPlayersStats, ClientID, Winner } from "../Schemas";
import type { FleetMissionStatus } from "./Fleets";
import { TileRef } from "./GameMap";
import {
  Diplomacy,
  EmojiMessage,
  GameUpdates,
  Gold,
  LandingStatus,
  MessageType,
  NameViewData,
  NukeState,
  PeaceReason,
  PlayerID,
  PlayerType,
  SamLauncherState,
  Team,
  Tick,
  TrainType,
  TransportShipState,
  UnitType,
  WarshipState,
} from "./GameTypes";
import type { InfluenceKind, PlayerInfluence } from "./Influences";

export interface GameUpdateViewData {
  tick: number;
  updates: GameUpdates;
  /**
   * Packed tile updates as `[tileRef, state]` uint32 pairs.
   *
   * `tileRef` is a `TileRef` (fits in uint32), and `state` is the packed per-tile
   * state (`uint16`) stored in a `uint32` lane.
   */
  packedTileUpdates: Uint32Array;
  /**
   * Optional packed motion plan records.
   *
   * When present, this buffer is expected to be transferred worker -> main
   * (similar to `packedTileUpdates`) to avoid structured-clone copies.
   */
  packedMotionPlans?: Uint32Array;
  /**
   * Packed unit updates (stride of 21 floats per unit, see UNIT_UPDATE_STRIDE).
   */
  packedUnitUpdates?: Float64Array;
  /**
   * Packed missile timer queues.
   * Format: `[unitId, queueLength, timer1, timer2, ...]`.
   */
  packedMissileTimers?: Uint32Array;
  /**
   * Packed per-player numeric stats as
   * `[smallID, tilesOwned, gold, troops, goldEarned]`
   * float64 quints — the fields that change for nearly every alive player
   * every tick. They travel here (transferred, not structured-cloned) instead
   * of in `PlayerUpdate` object diffs, which only carry them on a player's
   * first emission. Gold is exact in a float64 (game values stay far below
   * 2^53). Absent when no player's stats changed.
   */
  packedPlayerUpdates?: Float64Array;
  /**
   * Packed attack troop-count changes as
   * `[ownerSmallID, direction, index, troops]` float64 quads, where
   * `direction` is 0 for the owner's outgoingAttacks and 1 for
   * incomingAttacks, and `index` addresses that array. Troop counts change
   * every tick for every active attack, so they travel here instead of
   * re-sending whole attack arrays in PlayerUpdate diffs; the arrays
   * themselves are only resent when membership/order/retreating changes —
   * which also guarantees the receiver's indexes line up (see
   * packAttackTroopDeltas). Absent when no attack troop count changed.
   */
  packedAttackUpdates?: Float64Array;
  /**
   * Name placement per player. Only present on ticks where the worker
   * recomputed placements (spawn ticks, the first ticks, every 30th tick,
   * spawn end) — between those the values wouldn't change, so the record is
   * omitted instead of re-cloned every tick. Consumers keep the last applied
   * values.
   */
  playerNameViewData?: Record<string, NameViewData>;
  tickExecutionDuration?: number;
  pendingTurns?: number;
  /**
   * Packed tile refs that were inside a nuke blast radius this tick.
   * Used by the renderer to mark nukeable layer tiles as destroyed.
   * Absent when no nukes detonated.
   */
  packedNukeImpacts?: Uint32Array;
}

/**
 * Direction lane of a `packedAttackUpdates` quad: which of the owner's attack
 * arrays the index addresses. Encoder (PlayerImpl.toUpdate →
 * packAttackTroopDeltas) and decoder (client GameView.update) must both use
 * these.
 */
export const ATTACK_DELTA_OUTGOING = 0;
export const ATTACK_DELTA_INCOMING = 1;

export interface ErrorUpdate {
  errMsg: string;
  stack?: string;
}

export enum GameUpdateType {
  // Tile updates are delivered via `packedTileUpdates` on the outer GameUpdateViewData.
  Tile,
  Unit,
  Player,
  DisplayEvent,
  DisplayChatEvent,
  AllianceRequest,
  AllianceRequestReply,
  BrokeAlliance,
  AllianceExpired,
  AllianceExtension,
  TargetPlayer,
  Emoji,
  Win,
  Hash,
  UnitIncoming,
  BonusEvent,
  RailroadDestructionEvent,
  RailroadConstructionEvent,
  RailroadSnapEvent,
  ConquestEvent,
  EmbargoEvent,
  SpawnPhaseEnd,
  GamePaused,
  DonateEvent,
  NukeLaunchBlocked,
  WorldEvent,
  ArmyField,
  ArmyPull,
  Peace,
  Wonder,
  Cheat,
  Kill,
  Losses,
  Influence,
  IceBroken,
  IceCrossing,
}

export type GameUpdate =
  | UnitUpdate
  | PlayerUpdate
  | AllianceRequestUpdate
  | AllianceRequestReplyUpdate
  | BrokeAllianceUpdate
  | AllianceExpiredUpdate
  | DisplayMessageUpdate
  | DisplayChatMessageUpdate
  | TargetPlayerUpdate
  | EmojiUpdate
  | WinUpdate
  | HashUpdate
  | UnitIncomingUpdate
  | AllianceExtensionUpdate
  | BonusEventUpdate
  | RailroadConstructionUpdate
  | RailroadDestructionUpdate
  | RailroadSnapUpdate
  | ConquestUpdate
  | EmbargoUpdate
  | SpawnPhaseEndUpdate
  | GamePausedUpdate
  | DonateEventUpdate
  | NukeLaunchBlockedUpdate
  | WorldEventUpdate
  | ArmyFieldUpdate
  | ArmyPullUpdate
  | PeaceUpdate
  | WonderUpdate
  | CheatUpdate
  | KillUpdate
  | LossesUpdate
  | InfluenceUpdate
  | IceBrokenUpdate
  | IceCrossingUpdate;

/**
 * SovNation: something happened between two countries about peace. Sent only
 * when one of the two is a person.
 */
/** What became of an order of the solo test panel. */
export interface CheatUpdate {
  type: GameUpdateType.Cheat;
  order: CheatOrder["do"];
  /** Null when it was carried out. */
  refusal: CheatRefusal | null;
}

export interface PeaceUpdate {
  type: GameUpdateType.Peace;
  /** "faded": no peace was signed, but nobody fights any more. */
  event: "offer" | "signed" | "refused" | "expired" | "over" | "faded";
  /** Small ids: who offered it, and to whom. */
  from: number;
  to: number;
  /** The tick the offer runs out (offer), or the peace ends (signed). */
  until: Tick;
  /** What weighed most for the nation that answered or offered. */
  reason?: PeaceReason;
}

export interface BonusEventUpdate {
  type: GameUpdateType.BonusEvent;
  player: PlayerID;
  tile: TileRef;
  gold: number;
  troops: number;
}

export interface RailroadConstructionUpdate {
  type: GameUpdateType.RailroadConstructionEvent;
  id: number;
  tiles: TileRef[];
}

export interface RailroadDestructionUpdate {
  type: GameUpdateType.RailroadDestructionEvent;
  id: number;
}

export interface RailroadSnapUpdate {
  type: GameUpdateType.RailroadSnapEvent;
  originalId: number;
  newId1: number;
  newId2: number;
  tiles1: TileRef[];
  tiles2: TileRef[];
}

export interface ConquestUpdate {
  type: GameUpdateType.ConquestEvent;
  conquerorId: PlayerID;
  conqueredId: PlayerID;
  gold: Gold;
}

export interface DonateEventUpdate {
  type: GameUpdateType.DonateEvent;
  donationType: "troops" | "gold";
  senderId: PlayerID;
  recipientId: PlayerID;
  amount: bigint;
}

export interface UnitUpdate {
  type: GameUpdateType.Unit;
  unitType: UnitType;
  troops: number;
  id: number;
  ownerID: number;
  lastOwnerID?: number;
  // TODO: make these tilerefs
  pos: TileRef;
  lastPos: TileRef;
  isActive: boolean;
  reachedTarget: boolean;
  warshipState?: WarshipState;
  transportShipState?: TransportShipState;
  nukeState?: NukeState;
  targetable: boolean;
  markedForDeletion: number | false;
  targetUnitId?: number; // Only for trade ships
  targetTile?: TileRef; // Only for nukes
  health?: number;
  underConstruction?: boolean;
  /**
   * SovNation: a structure out of service for a while (ticks): captured and
   * converting to its new owner, struck, or switched off by an EMP missile.
   */
  conversion?: {
    start: number;
    end: number;
    emp?: boolean;
    /** Small id of whoever's submarines hold it, if they do. */
    by?: number;
  };
  missileTimerQueue: number[];
  level: number;
  hasTrainStation: boolean;
  trainType?: TrainType; // Only for trains
  loaded?: boolean; // Only for trains
  samUpgrade?: SamLauncherState;
  /** SovNation: ships of a fleet under way. */
  hull?: ShipHull;
}

/**
 * SovNation: where the hull of a ship lies, in tiles, and the way it heads, in
 * radians from the east, clockwise. `pos` is the tile it is on.
 */
export interface ShipHull {
  x: number;
  y: number;
  heading: number;
}

/**
 * The game tells a hull in whole 64ths of a tile and 512ths of a radian, a
 * tenth of a pixel or so: a film of the game keeps each step in a few bytes.
 */
export const HULL_PARTS = { x: 64, y: 64, heading: 512 } as const;

export interface AttackUpdate {
  attackerID: number;
  targetID: number;
  troops: number;
  id: string;
  retreating: boolean;
}

/**
 * Player snapshot delivered worker -> main thread.
 *
 * Only `type` and `id` are guaranteed. Every other field is omitted when its
 * value matches the previous emission for the same player. The first emission
 * for a player always includes all fields; consumers must handle subsequent
 * partial updates by merging into local state, not overwriting.
 *
 * When adding a field here, also wire it into diffPlayerUpdate() and
 * applyStateUpdate() in PlayerStateUpdate.ts — otherwise it is only ever sent on
 * the first emission and later changes are silently dropped.
 */
export interface PlayerUpdate {
  type: GameUpdateType.Player;
  id: PlayerID;
  nameViewData?: NameViewData;
  clientID?: ClientID | null;
  name?: string;
  displayName?: string;
  clanTag?: string | null;
  nationFlag?: string | null;
  team?: Team;
  smallID?: number;
  playerType?: PlayerType;
  isAlive?: boolean;
  isDisconnected?: boolean;
  killedBy?: ClientID | null;
  deathPosition?: number | null;
  tilesOwned?: number;
  gold?: Gold;
  /** Cumulative ship-trade revenue (changes only on arrivals, so it diffs). */
  tradeGold?: Gold;
  /** Cumulative train revenue: own trains + external stops at own stations. */
  trainGold?: Gold;
  /** Cumulative piracy revenue: captured-ship payouts. */
  piracyGold?: Gold;
  /** Cumulative gold received from all sources (workers, trade, ...). */
  goldEarned?: Gold;
  troops?: number;
  allies?: number[];
  embargoes?: Set<PlayerID>;
  isTraitor?: boolean;
  traitorRemainingTicks?: number;
  inDoomsdayClock?: boolean;
  isDecaying?: boolean;
  markedDoomsdayClockTick?: number;
  targets?: number[];
  outgoingEmojis?: EmojiMessage[];
  outgoingAttacks?: AttackUpdate[];
  incomingAttacks?: AttackUpdate[];
  outgoingAllianceRequests?: PlayerID[];
  alliances?: AllianceView[];
  hasSpawned?: boolean;
  spawnTile?: TileRef;
  betrayals?: number;
  lastDeleteUnitTick?: Tick;
  isLobbyCreator?: boolean;
  /** Scenario nations: a human may be assigned this one. */
  playable?: boolean;
  /** SovNation: the continents and seas a person has land on (engine-lib Continents). */
  continents?: number;
  /** SovNation: a person's landing under way, null when there is none. */
  landing?: LandingStatus | null;
  /** SovNation: a person's missions at sea (Fleets.ts), null without any. */
  fleet?: FleetMissionStatus[] | null;
  /** SovNation: a person's wars, peaces and offers of peace to answer. */
  diplomacy?: Diplomacy;
  /** SovNation: what Influence does to it, null when nothing. */
  influence?: PlayerInfluence | null;
}

/**
 * SovNation: an influence began on a country, or is over. What it is and how
 * far it went is in the country's PlayerUpdate; this is the news of it. It
 * never says who ordered it.
 */
export interface InfluenceUpdate {
  type: GameUpdateType.Influence;
  /**
   * "raised": more gold was put on the same head. "broken": someone put an
   * end to it before its time. "running": already under way in a game that
   * was resumed, or a guerrilla that soldiers chased off a part of its land.
   */
  event: "began" | "raised" | "running" | "ended" | "broken";
  id: number;
  kind: InfluenceKind;
  /** Small id of the country it is on. */
  target: number;
  /** Guerrilla: the land they rise on, then the land that went back. */
  tiles?: TileRef[];
}

export interface AllianceView {
  id: number;
  other: PlayerID;
  createdAt: Tick;
  expiresAt: Tick;
  hasExtensionRequest: boolean;
}

export interface AllianceRequestUpdate {
  type: GameUpdateType.AllianceRequest;
  requestorID: number;
  recipientID: number;
  createdAt: Tick;
}

export interface AllianceRequestReplyUpdate {
  type: GameUpdateType.AllianceRequestReply;
  request: AllianceRequestUpdate;
  accepted: boolean;
  /** Not turned down: its time ran out. */
  unanswered?: boolean;
}

export interface BrokeAllianceUpdate {
  type: GameUpdateType.BrokeAlliance;
  traitorID: number;
  betrayedID: number;
  allianceID: number;
}

export interface AllianceExpiredUpdate {
  type: GameUpdateType.AllianceExpired;
  player1ID: number;
  player2ID: number;
}

export interface AllianceExtensionUpdate {
  type: GameUpdateType.AllianceExtension;
  playerID: number;
  allianceID: number;
}

export interface TargetPlayerUpdate {
  type: GameUpdateType.TargetPlayer;
  playerID: number;
  targetID: number;
}

export interface EmojiUpdate {
  type: GameUpdateType.Emoji;
  emoji: EmojiMessage;
}

export interface DisplayMessageUpdate {
  type: GameUpdateType.DisplayEvent;
  message: string;
  messageType: MessageType;
  goldAmount?: bigint;
  playerID: number | null;
  params?: Record<string, string | number>;
  unitID?: number;
  focusPlayerID?: number;
  /** A tile to take the camera to (where a bomb landed). */
  focusTile?: number;
}

export type DisplayChatMessageUpdate = {
  type: GameUpdateType.DisplayChatEvent;
  key: string;
  category: string;
  target: string | undefined;
  playerID: number | null;
  isFrom: boolean;
  recipient: string;
};

export interface WinUpdate {
  type: GameUpdateType.Win;
  allPlayersStats: AllPlayersStats;
  winner: Winner;
}

export interface HashUpdate {
  type: GameUpdateType.Hash;
  tick: Tick;
  hash: number;
}

export interface UnitIncomingUpdate {
  type: GameUpdateType.UnitIncoming;
  unitID: number;
  message: string;
  messageType: MessageType;
  playerID: number;
}

export interface EmbargoUpdate {
  type: GameUpdateType.EmbargoEvent;
  event: "start" | "stop";
  playerID: number;
  embargoedID: number;
}

export interface SpawnPhaseEndUpdate {
  type: GameUpdateType.SpawnPhaseEnd;
  startTick: Tick;
}

export interface GamePausedUpdate {
  type: GameUpdateType.GamePaused;
  paused: boolean;
}

export interface NukeLaunchBlockedUpdate {
  type: GameUpdateType.NukeLaunchBlocked;
  playerID: number;
  tile: TileRef;
}

/**
 * SovNation world event (see engine-lib/game/WorldEvents.ts): announced,
 * striking, then over. Sent to everyone.
 */
export interface WorldEventUpdate {
  type: GameUpdateType.WorldEvent;
  id: number;
  /** WorldEventKind. */
  kind: number;
  /** Index of the region in the kind's list (resource boom: type*16+region). */
  region: number;
  /** The centre; a storm that travels goes from there as it strikes... */
  tile: TileRef;
  /** ...to there as it ends, at an even pace (eventCentre). */
  to?: TileRef;
  /** In tiles; 0 for an event that hits everyone. */
  radius: number;
  /** WorldEventPhase. */
  phase: number;
  startAt: number;
  endAt: number;
}

/**
 * SovNation: the ice of a sea was broken there. It stays open until that ice
 * would have thawed (Seasons.ts), and is whole again the winter after. Sent
 * to everyone, and once for all the ice broken when a game resumes.
 */
export interface IceBrokenUpdate {
  type: GameUpdateType.IceBroken;
  /** Tiles of the half-size map (2 by 2 tiles of the map: a climate cell). */
  cells: Uint32Array;
  /** Where the bomb fell, or where the ship is. */
  tile: TileRef;
  /** What broke it; null in a game resumed. */
  by: UnitType | null;
}

/**
 * SovNation: an attack goes over the water on foot, over the ice or over the
 * bed of a dry river. Sent when it first sets foot on the other bank, every
 * two seconds with the troops it has left, and once more when it no longer
 * does. Not kept: a game resumed says nothing of it until the next time.
 */
export interface IceCrossingUpdate {
  type: GameUpdateType.IceCrossing;
  attack: string;
  /** Small id of the attacker. */
  owner: number;
  /** The two banks, on the same row or in the same column. */
  from: TileRef;
  to: TileRef;
  troops: number;
  open: boolean;
  /** Over because the ice broke under it. */
  broke: boolean;
}

/**
 * SovNation wonder (see engine-lib/game/Wonders.ts): its land changed hands,
 * or it was kept long enough to pay. All of them are sent once when a game
 * starts or resumes. Sent to everyone.
 */
export interface WonderUpdate {
  type: GameUpdateType.Wonder;
  /** Number in WONDERS. */
  wonder: number;
  tile: TileRef;
  /** Small id of who has its land; 0 for nobody, or a tribe. */
  owner: number;
  /** Who had it before; the same as `owner` when it did not change hands. */
  before: number;
  /** Tick the owner took it: it pays WONDER_HOLD_TICKS later. */
  since: number;
  /** It pays its owner. */
  held: boolean;
}

/**
 * SovNation: an enemy destroyed this unit, for the story of the game. The
 * unit's own last update says what it was and where. Sent to everyone:
 * whoever shows it must not give a hidden submarine away.
 */
export interface KillUpdate {
  type: GameUpdateType.Kill;
  unit: number;
  /** Small id of who did it. */
  by: number;
  /** The unit that fired, when one did (not a bomb, nor a fighter). */
  with: number | null;
}

/**
 * SovNation: the soldiers an attack cost each side this tick, for the story
 * of the game. Nothing for an attack on nobody's land.
 */
export interface LossesUpdate {
  type: GameUpdateType.Losses;
  /** Small ids. */
  attacker: number;
  defender: number;
  /** Lost by the attacker, and by the defender. */
  lost: number;
  killed: number;
}

/**
 * SovNation living army: how dark each (owner, cell) of the troop field is
 * now, for the cells that changed since the last one. Cells are
 * ARMY_FIELD_CELL tiles square, numbered row by row; a value of 0 means the
 * owner has no troops left there.
 */
export interface ArmyFieldUpdate {
  type: GameUpdateType.ArmyField;
  /** The tick of the field step. */
  tick: number;
  /** Ticks between two steps. */
  stepTicks: number;
  owners: number[];
  cells: number[];
  /** How many soldiers stand there: a shade of 0..255 (ArmyShade.shadeOf). */
  values: number[];
  /**
   * Troops on the march, as [smallID, troops] pairs, for every player with
   * any (the others have none). The rest of a player's troops are at rest;
   * those of its attacks are in `columns`.
   */
  marching: number[];
  /**
   * Every group of soldiers on the move, whole each time, WALKER_FIELDS
   * numbers each: the owner's smallID, the column it walks in (0: the guard,
   * at home), its cell, the next one on its way (its own when it has none),
   * how far it is into it (0 to 1), how many they are, and how fast they walk
   * now, in tiles a tick (0: they wait).
   */
  walkers: Float32Array;
  /** Every attack under way or on its way, whole each time. */
  columns: ArmyColumn[];
  /** Every boat that waits for its soldiers on a coast, whole each time. */
  boats: ArmyBoat[];
  /**
   * Where they fight, whole each time, FIGHT_FIELDS numbers each: the cell
   * (of the land attacked), the attacker's and the defender's smallIDs, how
   * many attackers there are there for each defender (over EDGE they
   * advance), and the other way round (over EDGE they are pushed back).
   * None where no attacker has come yet.
   */
  fights: number[];
}

export const WALKER_FIELDS = 7;
export const FIGHT_FIELDS = 5;

/** What a column of soldiers does at the front. */
export enum ColumnState {
  Holds = 0,
  Advances = 1,
  FallsBack = 2,
}

/** The soldiers sent to one front: those who fight there, those who come. */
export interface ArmyColumn {
  id: number;
  /** AttackUpdate.id. */
  attack: string;
  owner: number;
  /** The smallID of whom they attack, 0 for free land. */
  target: number;
  /** At the front. */
  front: number;
  /** On their way there. */
  coming: number;
  state: ColumnState;
  /** The owner's side of the middle of the front. */
  at: TileRef;
}

/** A boat about to leave: its soldiers are among `walkers`, column 0. */
export interface ArmyBoat {
  owner: number;
  /** The coast it leaves from, and where it goes. */
  at: TileRef;
  to: TileRef;
  /** Soldiers there, and on their way there. */
  there: number;
  coming: number;
  /** Ticks after which it leaves with those who are there. */
  left: number;
}

/**
 * SovNation key G: the troops one player's G holds, or has just let go, sent
 * every tick while they move. Where they are is in ArmyFieldUpdate, with all
 * the others, and in `army` between two of these.
 */
export interface ArmyPullUpdate {
  type: GameUpdateType.ArmyPull;
  tick: number;
  /** The player's smallID. */
  owner: number;
  /** Whether some of them are on the way. */
  walking: boolean;
  /** The army G holds now; null once let go (or lost). */
  held: {
    /** Troops absorbed, and all the army there was to absorb from. */
    troops: number;
    total: number;
    /** Of those absorbed, how many stand where they gather; the others are on
     *  their way. */
    here: number;
    /** 0: absorbing; 1: aiming. */
    phase: number;
    /** Whom letting go attacks: smallID, 0 free land, -1 nobody. */
    strike: number;
    /** Defenders facing that front (-1: there is no front there now). */
    facing: number;
    /** Attackers for each of them, were G let go: verdictOf(). */
    odds: number;
    /** Whether letting go sends boats. */
    boat: boolean;
    /** Across an ocean, where it takes a carrier to land: no boat goes. */
    barred: boolean;
    /** The pool they make under the cursor: its middle, and its radius in
     *  tiles (0: they line up along a front or a coast instead). */
    at: TileRef;
    wide: number;
    /** Where they gather: `at` itself, or the front or coast they take. */
    muster: TileRef;
  } | null;
  /** G was just let go over `tile`: whom it attacks (as in held), and
   *  whether boats go. */
  sent: { tile: TileRef; strike: number; boat: boolean } | null;
  /** Troops just arrived where they were let go: [tile, troops] each. */
  landed: number[];
  /** Nothing of it moves any more: the last update of this gesture. */
  done: boolean;
  /**
   * That player's army as it is now, its guard and its attacks too, the way
   * ArmyFieldUpdate tells of it: the shades that changed since it was last
   * told of, and every group on the move. Null when nothing is told now.
   */
  army: { cells: number[]; values: number[]; walkers: Float32Array } | null;
}

/** Side of a troop field cell, in tiles. */
export const ARMY_FIELD_CELL = 8;
