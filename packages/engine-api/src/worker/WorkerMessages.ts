import { NationMind } from "../Cheats";
import { EditorCommand } from "../EditorCommands";
import type { FleetAsk, FleetForecast } from "../game/Fleets";
import { TileRef } from "../game/GameMap";
import {
  BuildableUnit,
  ClickForecast,
  Difficulty,
  GroundForecast,
  HumanDisconnects,
  HumanStatsSnapshot,
  PlayerActions,
  PlayerBorderTiles,
  PlayerBuildableUnitType,
  PlayerID,
  PlayerProfile,
} from "../game/GameTypes";
import { ErrorUpdate, GameUpdateViewData } from "../game/GameUpdates";
import type { InfluenceAim, InfluenceOrder } from "../game/Influences";
import { MapFiles } from "../game/MapFiles";
import { SnapshotHeader } from "../game/SnapshotHeader";
import { ClientID, GameStartInfo, Turn } from "../Schemas";

export type WorkerMessageType =
  | "init"
  | "connect"
  | "initialized"
  | "init_error"
  | "turn"
  | "run_turns"
  | "run_turns_result"
  | "game_update"
  | "game_update_batch"
  | "game_error"
  | "player_actions"
  | "player_actions_result"
  | "player_actions_error"
  | "player_buildables"
  | "player_buildables_result"
  | "player_profile"
  | "player_profile_result"
  | "nation_mind"
  | "nation_mind_result"
  | "player_border_tiles"
  | "player_border_tiles_result"
  | "attack_clustered_positions"
  | "attack_clustered_positions_result"
  | "transport_ship_spawn"
  | "transport_ship_spawn_result"
  | "fleet_forecasts"
  | "fleet_forecasts_result"
  | "army_front"
  | "army_front_result"
  | "click_forecast"
  | "click_forecast_result"
  | "ground_forecast"
  | "ground_forecast_result"
  | "influence_aims"
  | "influence_aims_result"
  | "snapshot"
  | "snapshot_result"
  | "read_snapshot_header"
  | "read_snapshot_header_result"
  | "extract_snapshot"
  | "extract_snapshot_result"
  | "extract_snapshot_error"
  | "human_stats"
  | "human_stats_result"
  | "human_disconnects"
  | "human_disconnects_result"
  | "editor_command"
  | "editor_command_result";

// Base interface for all messages
interface BaseWorkerMessage {
  type: WorkerMessageType;
  id?: string;
}

// Messages from main thread to worker
export interface InitMessage extends BaseWorkerMessage {
  type: "init";
  gameStartInfo: GameStartInfo;
  clientID: ClientID | undefined;
  /** The game's map. The engine loads nothing itself. */
  map: MapFiles;
  /**
   * Resume from this game snapshot instead of starting a new game; "read" is
   * the one whose header this worker read last (read_snapshot_header).
   */
  snapshot?: Uint8Array | "read";
  /**
   * The scenario editor's engine: takes editor_command messages, which any
   * other worker rejects, and starts with no executions, since it never
   * ticks (docs/ScenarioEditor.md).
   */
  editor?: boolean;
}

/**
 * From now on, take messages from this port and answer on it, not the page.
 * Lets the page start the engine for another worker (replay processing) and
 * leave the two to talk directly.
 */
export interface ConnectMessage extends BaseWorkerMessage {
  type: "connect";
  port: MessagePort;
}

export interface TurnMessage extends BaseWorkerMessage {
  type: "turn";
  turn: Turn;
}

/**
 * Runs the turns at once, without yielding between ticks, and answers with
 * a RunTurnsResultMessage. For replay processing, which wants the game as
 * fast as it runs rather than in time with the turns.
 */
export interface RunTurnsMessage extends BaseWorkerMessage {
  type: "run_turns";
  turns: Turn[];
  /**
   * Throw the ticks' updates away, but for one that ends the game: for
   * whoever only wants the snapshot at the end.
   */
  quiet?: boolean;
}

// Messages from worker to main thread
export interface InitializedMessage extends BaseWorkerMessage {
  type: "initialized";
  /** The turns the game has already played: none, unless it was restored. */
  turnsPlayed: number;
}

/** The game couldn't be started; `error` says why. */
export interface InitErrorMessage extends BaseWorkerMessage {
  type: "init_error";
  error: string;
}

export interface GameUpdateMessage extends BaseWorkerMessage {
  type: "game_update";
  gameUpdate: GameUpdateViewData;
}

export interface GameUpdateBatchMessage extends BaseWorkerMessage {
  type: "game_update_batch";
  gameUpdates: GameUpdateViewData[];
}

/**
 * One update per tick that ran. On a tick error the run stops there: fewer
 * updates than turns, and `error` says why.
 */
export interface RunTurnsResultMessage extends BaseWorkerMessage {
  type: "run_turns_result";
  gameUpdates: GameUpdateViewData[];
  error?: ErrorUpdate;
}

export interface GameErrorMessage extends BaseWorkerMessage {
  type: "game_error";
  error: ErrorUpdate;
}

export interface PlayerActionsMessage extends BaseWorkerMessage {
  type: "player_actions";
  playerID: PlayerID;
  x?: number;
  y?: number;
  units?: readonly PlayerBuildableUnitType[] | null;
}

export interface PlayerActionsResultMessage extends BaseWorkerMessage {
  type: "player_actions_result";
  result: PlayerActions;
}

export interface PlayerActionsErrorMessage extends BaseWorkerMessage {
  type: "player_actions_error";
  error: string;
}

export interface PlayerBuildablesMessage extends BaseWorkerMessage {
  type: "player_buildables";
  playerID: PlayerID;
  x?: number;
  y?: number;
  units?: readonly PlayerBuildableUnitType[];
  // Include placement rails even when an upgrade target is also available.
  includeBuildPreview?: boolean;
}

export interface PlayerBuildablesResultMessage extends BaseWorkerMessage {
  type: "player_buildables_result";
  result: BuildableUnit[];
}

export interface PlayerProfileMessage extends BaseWorkerMessage {
  type: "player_profile";
  playerID: number;
}

export interface PlayerProfileResultMessage extends BaseWorkerMessage {
  type: "player_profile_result";
  result: PlayerProfile;
}

/** What a nation has in mind, for the solo test panel. */
export interface NationMindMessage extends BaseWorkerMessage {
  type: "nation_mind";
  /** Small id. */
  playerID: number;
}

export interface NationMindResultMessage extends BaseWorkerMessage {
  type: "nation_mind_result";
  /** Null when there is no such country. */
  result: NationMind | null;
}

export interface PlayerBorderTilesMessage extends BaseWorkerMessage {
  type: "player_border_tiles";
  playerID: PlayerID;
}

export interface PlayerBorderTilesResultMessage extends BaseWorkerMessage {
  type: "player_border_tiles_result";
  result: PlayerBorderTiles;
}

export interface AttackClusteredPositionsMessage extends BaseWorkerMessage {
  type: "attack_clustered_positions";
  playerID: number;
  attackID?: string;
}

export interface AttackClusteredPositionsResultMessage extends BaseWorkerMessage {
  type: "attack_clustered_positions_result";
  attacks: { id: string; positions: { x: number; y: number }[] }[];
}

export interface TransportShipSpawnMessage extends BaseWorkerMessage {
  type: "transport_ship_spawn";
  playerID: PlayerID;
  targetTile: TileRef;
}

export interface TransportShipSpawnResultMessage extends BaseWorkerMessage {
  type: "transport_ship_spawn_result";
  result: TileRef | false;
}

/** SovNation: the soldiers on each side of a front, near `tile`. */
export interface ArmyFrontMessage extends BaseWorkerMessage {
  type: "army_front";
  playerID: PlayerID;
  /** smallID of the player across the front. */
  targetSmallID: number;
  tile: TileRef;
}

export interface ArmyFrontResultMessage extends BaseWorkerMessage {
  type: "army_front_result";
  mine: number;
  theirs: number;
}

/** SovNation: what a click at `tile` would do, sending `troops`. */
export interface ClickForecastMessage extends BaseWorkerMessage {
  type: "click_forecast";
  playerID: PlayerID;
  /** smallID of whom it attacks (0: free land). */
  targetSmallID: number;
  tile: TileRef;
  troops: number;
}

export interface ClickForecastResultMessage extends BaseWorkerMessage {
  type: "click_forecast_result";
  /** Null where a click does nothing for now. */
  forecast: ClickForecast | null;
}

/** SovNation: what an attack with `troops` would cost on `tile`. */
export interface GroundForecastMessage extends BaseWorkerMessage {
  type: "ground_forecast";
  playerID: PlayerID;
  tile: TileRef;
  troops: number;
}

export interface GroundForecastResultMessage extends BaseWorkerMessage {
  type: "ground_forecast_result";
  /** Null where there is nothing to take: the sea, a wall of ice. */
  forecast: GroundForecast | null;
}

/** SovNation: what each of these orders to the fleet would do now. */
export interface FleetForecastsMessage extends BaseWorkerMessage {
  type: "fleet_forecasts";
  playerID: PlayerID;
  asks: FleetAsk[];
}

export interface FleetForecastsResultMessage extends BaseWorkerMessage {
  type: "fleet_forecasts_result";
  /** In the order they were asked. */
  forecasts: FleetForecast[];
}

/** SovNation: what each of these Influence orders would do, and cost, now. */
export interface InfluenceAimsMessage extends BaseWorkerMessage {
  type: "influence_aims";
  playerID: PlayerID;
  orders: InfluenceOrder[];
}

export interface InfluenceAimsResultMessage extends BaseWorkerMessage {
  type: "influence_aims_result";
  /** One for each order asked about. */
  aims: InfluenceAim[];
}

export interface SnapshotMessage extends BaseWorkerMessage {
  type: "snapshot";
  gitCommit?: string;
}

export interface SnapshotResultMessage extends BaseWorkerMessage {
  type: "snapshot_result";
  /** Uncompressed; null if the snapshot failed (see the worker log). */
  snapshot: Uint8Array | null;
}

/** Reads a snapshot's header. Answered without an initialized game. */
export interface ReadSnapshotHeaderMessage extends BaseWorkerMessage {
  type: "read_snapshot_header";
  snapshot: Uint8Array;
}

export interface ReadSnapshotHeaderResultMessage extends BaseWorkerMessage {
  type: "read_snapshot_header_result";
  /** Null if the bytes are not a snapshot this build can read. */
  header: SnapshotHeader | null;
  error?: string;
}

export interface HumanStatsMessage extends BaseWorkerMessage {
  type: "human_stats";
}

export interface HumanStatsResultMessage extends BaseWorkerMessage {
  type: "human_stats_result";
  result: HumanStatsSnapshot;
}

export interface ExtractSnapshotMessage extends BaseWorkerMessage {
  type: "extract_snapshot";
  gameStartInfo: GameStartInfo;
  turns: Turn[];
  map: MapFiles;
  targetTick: number;
  chosenPlayerID: PlayerID;
  localClientID: ClientID;
  difficulty?: Difficulty;
  newGameID?: string;
}

export interface ExtractSnapshotResultMessage extends BaseWorkerMessage {
  type: "extract_snapshot_result";
  snapshot: Uint8Array;
  gameStartInfo: GameStartInfo;
  tick: number;
}

export interface ExtractSnapshotErrorMessage extends BaseWorkerMessage {
  type: "extract_snapshot_error";
  error: string;
}

export interface HumanDisconnectsMessage extends BaseWorkerMessage {
  type: "human_disconnects";
}

export interface HumanDisconnectsResultMessage extends BaseWorkerMessage {
  type: "human_disconnects_result";
  result: HumanDisconnects;
}

/**
 * Applies one editor command. The updates it made arrive as a
 * game_update_batch for the current tick, then an EditorCommandResultMessage.
 */
export interface EditorCommandMessage extends BaseWorkerMessage {
  type: "editor_command";
  command: EditorCommand;
}

/**
 * `error` says why the command was rejected; a rejected one changed nothing.
 * `map` is the map files an `export_terrain` wrote.
 */
export interface EditorCommandResultMessage extends BaseWorkerMessage {
  type: "editor_command_result";
  error?: string;
  map?: MapFiles;
}

// Union types for type safety
export type MainThreadMessage =
  | InitMessage
  | ConnectMessage
  | TurnMessage
  | RunTurnsMessage
  | PlayerActionsMessage
  | PlayerBuildablesMessage
  | PlayerProfileMessage
  | NationMindMessage
  | PlayerBorderTilesMessage
  | AttackClusteredPositionsMessage
  | TransportShipSpawnMessage
  | FleetForecastsMessage
  | ArmyFrontMessage
  | ClickForecastMessage
  | GroundForecastMessage
  | InfluenceAimsMessage
  | SnapshotMessage
  | ReadSnapshotHeaderMessage
  | ExtractSnapshotMessage
  | HumanStatsMessage
  | HumanDisconnectsMessage
  | EditorCommandMessage;

// Message send from worker
export type WorkerMessage =
  | InitializedMessage
  | InitErrorMessage
  | GameUpdateMessage
  | GameUpdateBatchMessage
  | RunTurnsResultMessage
  | GameErrorMessage
  | PlayerActionsResultMessage
  | PlayerActionsErrorMessage
  | PlayerBuildablesResultMessage
  | PlayerProfileResultMessage
  | NationMindResultMessage
  | PlayerBorderTilesResultMessage
  | AttackClusteredPositionsResultMessage
  | TransportShipSpawnResultMessage
  | FleetForecastsResultMessage
  | ArmyFrontResultMessage
  | ClickForecastResultMessage
  | GroundForecastResultMessage
  | InfluenceAimsResultMessage
  | SnapshotResultMessage
  | ReadSnapshotHeaderResultMessage
  | ExtractSnapshotResultMessage
  | ExtractSnapshotErrorMessage
  | HumanStatsResultMessage
  | HumanDisconnectsResultMessage
  | EditorCommandResultMessage;
