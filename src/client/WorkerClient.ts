import type { NationMind } from "@sovnation/engine-api/Cheats";
import type { EditorCommand } from "@sovnation/engine-api/EditorCommands";
import type {
  FleetAsk,
  FleetForecast,
} from "@sovnation/engine-api/game/Fleets";
import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  BuildableUnit,
  Cell,
  HumanDisconnects,
  HumanStatsSnapshot,
  ClickForecast,
  GroundForecast,
  PlayerActions,
  PlayerBorderTiles,
  PlayerBuildableUnitType,
  PlayerID,
  PlayerProfile,
} from "@sovnation/engine-api/game/GameTypes";
import {
  ErrorUpdate,
  GameUpdateViewData,
} from "@sovnation/engine-api/game/GameUpdates";
import type {
  InfluenceAim,
  InfluenceOrder,
} from "@sovnation/engine-api/game/Influences";
import { MapFiles } from "@sovnation/engine-api/game/MapFiles";
import { SnapshotHeader } from "@sovnation/engine-api/game/SnapshotHeader";
import { ClientID, GameStartInfo, Turn } from "@sovnation/engine-api/Schemas";
import {
  EditorCommandMessage,
  InitMessage,
  ReadSnapshotHeaderMessage,
  RunTurnsMessage,
  WorkerMessage,
} from "@sovnation/engine-api/worker/WorkerMessages";
import { mapFilesTransfer } from "@sovnation/shared/GameMapLoader";
import { generateID } from "@sovnation/shared/SharedUtil";
import { mapFilesForEngine } from "./TerrainMapFileLoader";

// Inlined as a same-origin Blob (Vite's `?worker&inline`), sidestepping the
// cross-origin `new Worker(url)` restriction that would otherwise apply when
// the worker bundle is served from the CDN. The dynamic import keeps the
// ~700 KB base64 payload in its own chunk, fetched when a game starts,
// instead of inside the main bundle.
export const loadGameWorker = () =>
  import("@sovnation/engine/worker/Worker.worker?worker&inline");

export async function createGameWorker(): Promise<Worker> {
  const { default: GameWorker } = await loadGameWorker();
  return new GameWorker();
}

// A header is one decode of a few MB; far past that, the worker is stuck.
const READ_SNAPSHOT_HEADER_TIMEOUT_MS = 30_000;

/** readSnapshotHeader's worker read the bytes and found no snapshot it decodes. */
export class UnreadableSnapshotError extends Error {}

/** How long the worker that read a snapshot waits for the game to start. */
const READER_WAITS_MS = 20_000;

/** The worker that read a snapshot a game is about to start from. */
let reader: {
  worker: Worker;
  snapshot: Uint8Array;
  timer: ReturnType<typeof setTimeout>;
} | null = null;

/** That worker, if it read this very snapshot: it has it open already. */
function takeReader(snapshot: Uint8Array | undefined): Worker | null {
  if (reader === null || reader.snapshot !== snapshot) return null;
  const { worker, timer } = reader;
  clearTimeout(timer);
  reader = null;
  return worker;
}

/**
 * Reads a snapshot's header on a worker of its own: the page can't load the
 * engine, and a resume has to know the game's config and humans before it
 * can start one. The bytes are copied, not transferred, so the caller can
 * still start the game from them.
 *
 * @param toPlay a game starts from it next (WorkerClient given these very
 *   bytes): the worker goes on with what it read.
 */
export async function readSnapshotHeader(
  snapshot: Uint8Array,
  toPlay = false,
): Promise<SnapshotHeader> {
  const worker = await createGameWorker();
  let kept = false;
  const listening = new AbortController();
  const { signal } = listening;
  try {
    const header = await new Promise<SnapshotHeader>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error("Timed out reading the snapshot")),
        READ_SNAPSHOT_HEADER_TIMEOUT_MS,
      );
      worker.addEventListener(
        "message",
        (e: MessageEvent<WorkerMessage>) => {
          if (e.data.type !== "read_snapshot_header_result") return;
          clearTimeout(timer);
          if (e.data.header === null) {
            reject(
              new UnreadableSnapshotError(
                e.data.error ?? "Not a game snapshot",
              ),
            );
          } else {
            resolve(e.data.header);
          }
        },
        { signal },
      );
      worker.addEventListener(
        "error",
        (e: ErrorEvent) => {
          clearTimeout(timer);
          reject(new Error(e.message || "The snapshot reader failed"));
        },
        { signal },
      );
      worker.postMessage({
        type: "read_snapshot_header",
        snapshot,
      } satisfies ReadSnapshotHeaderMessage);
    });
    if (toPlay) {
      takeReader(reader?.snapshot)?.terminate();
      const timer = setTimeout(
        () => takeReader(snapshot)?.terminate(),
        READER_WAITS_MS,
      );
      reader = { worker, snapshot, timer };
      kept = true;
    }
    return header;
  } finally {
    listening.abort();
    if (!kept) worker.terminate();
  }
}

export class WorkerClient {
  private worker: Worker | null = null;
  private isInitialized = false;
  private _turnsPlayed = 0;
  private messageHandlers: Map<string, (message: WorkerMessage) => void>;
  private gameUpdateCallback?: (
    update: GameUpdateViewData | ErrorUpdate,
  ) => void;

  constructor(
    private gameStartInfo: GameStartInfo,
    private clientID: ClientID | undefined,
    /** Resume from this game snapshot instead of starting a new game. */
    private snapshotToRestore?: Uint8Array,
    /**
     * The scenario editor: start an editor engine on these map files
     * instead of loading the game's map.
     */
    private editorMap?: MapFiles,
  ) {
    this.messageHandlers = new Map();
  }

  private handleWorkerMessage(event: MessageEvent<WorkerMessage>) {
    const message = event.data;

    switch (message.type) {
      case "game_update":
        if (this.gameUpdateCallback && message.gameUpdate) {
          this.gameUpdateCallback(message.gameUpdate);
        }
        break;
      case "game_update_batch":
        if (this.gameUpdateCallback && message.gameUpdates) {
          for (const gu of message.gameUpdates) {
            this.gameUpdateCallback(gu);
          }
        }
        break;
      case "game_error":
        if (this.gameUpdateCallback && message.error) {
          this.gameUpdateCallback(message.error);
        }
        break;

      case "initialized":
      default:
        if (message.id && this.messageHandlers.has(message.id)) {
          const handler = this.messageHandlers.get(message.id)!;
          handler(message);
          this.messageHandlers.delete(message.id);
        }
        break;
    }
  }

  /**
   * Hands the engine its game. It then opens it on its own, while the page
   * does its part: `ready` settles once it has.
   */
  async open(): Promise<{ ready: Promise<void> }> {
    // The engine fetches nothing: it gets the map in the init message.
    const { gameMap, gameMapSize } = this.gameStartInfo.config;
    // It may have been read already, to know what game it is.
    const readBy = takeReader(this.snapshotToRestore);
    const created = readBy ? Promise.resolve(readBy) : createGameWorker();
    let map: MapFiles;
    try {
      map = this.editorMap ?? (await mapFilesForEngine(gameMap, gameMapSize));
    } catch (err) {
      // Nothing will use the worker; don't leave it running.
      created.then(
        (w) => w.terminate(),
        () => {},
      );
      throw err;
    }
    const worker = await created;
    this.worker = worker;
    worker.addEventListener("message", this.handleWorkerMessage.bind(this));

    const ready = new Promise<void>((resolve, reject) => {
      const messageId = generateID();

      this.messageHandlers.set(messageId, (message) => {
        if (message.type === "initialized") {
          this.isInitialized = true;
          this._turnsPlayed = message.turnsPlayed;
          resolve();
        } else if (message.type === "init_error") {
          // No game will own this client, so nothing would stop the worker.
          this.cleanup();
          reject(new Error(message.error));
        }
      });

      const init: InitMessage = {
        type: "init",
        id: messageId,
        gameStartInfo: this.gameStartInfo,
        clientID: this.clientID,
        map,
        snapshot: readBy ? "read" : this.snapshotToRestore,
        editor: this.editorMap !== undefined,
      };
      worker.postMessage(init, mapFilesTransfer(map));
      // The engine has it: ten megabytes the page need not keep all game.
      this.snapshotToRestore = undefined;

      setTimeout(() => {
        if (!this.isInitialized) {
          this.cleanup();
          reject(new Error("Worker initialization timeout"));
        }
      }, 60000);
    });
    // Whoever opened the game may be busy when it fails.
    ready.catch(() => {});
    return { ready };
  }

  async initialize(): Promise<void> {
    await (
      await this.open()
    ).ready;
  }

  /** The turns the game had already played when it was initialized. */
  turnsPlayed(): number {
    return this._turnsPlayed;
  }

  start(gameUpdate: (gu: GameUpdateViewData | ErrorUpdate) => void) {
    if (!this.isInitialized) {
      throw new Error("Failed to initialize pathfinder");
    }
    this.gameUpdateCallback = gameUpdate;
  }

  sendTurn(turn: Turn) {
    if (!this.isInitialized) {
      throw new Error("Worker not initialized");
    }

    this.worker!.postMessage({
      type: "turn",
      turn,
    });
  }

  /**
   * Runs `turns` as fast as the engine goes, telling nobody what happens:
   * the game a jump in time prepares (cheats/TimeJump.ts). Says whether
   * someone won meanwhile.
   */
  runQuietly(turns: Turn[]): Promise<boolean> {
    return new Promise((resolve, reject) => {
      if (!this.isInitialized) {
        reject(new Error("Worker not initialized"));
        return;
      }
      const messageId = generateID();
      this.messageHandlers.set(messageId, (message) => {
        if (message.type !== "run_turns_result") return;
        if (message.error === undefined)
          resolve(message.gameUpdates.length > 0);
        else reject(new Error(message.error.errMsg));
      });
      this.worker!.postMessage({
        type: "run_turns",
        id: messageId,
        turns,
        quiet: true,
      } satisfies RunTurnsMessage);
    });
  }

  /**
   * Applies one command in an editor engine. Its updates reach the
   * callback given to start() before this resolves, with the map files
   * if the command was `export_terrain`. Rejects if the engine refused it,
   * having changed nothing.
   */
  editorCommand(command: EditorCommand): Promise<MapFiles | undefined> {
    return new Promise((resolve, reject) => {
      if (!this.isInitialized) {
        reject(new Error("Worker not initialized"));
        return;
      }
      const messageId = generateID();
      this.messageHandlers.set(messageId, (message) => {
        if (message.type !== "editor_command_result") return;
        if (message.error !== undefined) reject(new Error(message.error));
        else resolve(message.map);
      });
      this.worker!.postMessage({
        type: "editor_command",
        id: messageId,
        command,
      } satisfies EditorCommandMessage);
    });
  }

  /** Serializes the worker's game at its current tick (uncompressed). */
  snapshot(gitCommit?: string): Promise<Uint8Array> {
    return new Promise((resolve, reject) => {
      if (!this.isInitialized) {
        reject(new Error("Worker not initialized"));
        return;
      }

      const messageId = generateID();

      this.messageHandlers.set(messageId, (message) => {
        if (message.type === "snapshot_result") {
          if (message.snapshot === null) {
            reject(new Error("Snapshot failed"));
          } else {
            resolve(message.snapshot);
          }
        }
      });

      this.worker!.postMessage({
        type: "snapshot",
        id: messageId,
        gitCommit,
      });
    });
  }

  playerProfile(playerID: number): Promise<PlayerProfile> {
    return new Promise((resolve, reject) => {
      if (!this.isInitialized) {
        reject(new Error("Worker not initialized"));
        return;
      }

      const messageId = generateID();

      this.messageHandlers.set(messageId, (message) => {
        if (
          message.type === "player_profile_result" &&
          message.result !== undefined
        ) {
          resolve(message.result);
        }
      });

      this.worker!.postMessage({
        type: "player_profile",
        id: messageId,
        playerID: playerID,
      });
    });
  }

  /** What a nation has in mind (solo test panel); null without an answer. */
  nationMind(playerID: number): Promise<NationMind | null> {
    return new Promise((resolve, reject) => {
      if (!this.isInitialized) {
        reject(new Error("Worker not initialized"));
        return;
      }
      const messageId = generateID();
      this.messageHandlers.set(messageId, (message) => {
        if (message.type === "nation_mind_result") resolve(message.result);
      });
      this.worker!.postMessage({
        type: "nation_mind",
        id: messageId,
        playerID,
      });
    });
  }

  /** Every human's stats as they stand now (see HumanStats.ts). */
  humanStats(): Promise<HumanStatsSnapshot> {
    return this.askHumans("human_stats", (message) =>
      message.type === "human_stats_result" ? message.result : undefined,
    );
  }

  /**
   * The tick and who is disconnected right now, without the stats (see
   * HumanStats.ts): no copy of every player's stats where they aren't needed.
   */
  humanDisconnects(): Promise<HumanDisconnects> {
    return this.askHumans("human_disconnects", (message) =>
      message.type === "human_disconnects_result" ? message.result : undefined,
    );
  }

  private askHumans<T>(
    type: "human_stats" | "human_disconnects",
    read: (message: WorkerMessage) => T | undefined,
  ): Promise<T> {
    return new Promise((resolve, reject) => {
      if (!this.isInitialized) {
        reject(new Error("Worker not initialized"));
        return;
      }

      const messageId = generateID();
      // The worker has no error reply for these requests: a failure there
      // surfaces here as the timeout.
      const cleanup = (timer: ReturnType<typeof setTimeout>) => {
        clearTimeout(timer);
        this.messageHandlers.delete(messageId);
      };
      const timeout = setTimeout(() => {
        cleanup(timeout);
        console.warn(`${type} request timed out (request ${messageId})`);
        reject(new Error(`${type} request timed out`));
      }, 5000);

      this.messageHandlers.set(messageId, (message) => {
        const result = read(message);
        if (result !== undefined) {
          cleanup(timeout);
          resolve(result);
        }
      });

      this.worker!.postMessage({ type, id: messageId });
    });
  }

  playerBorderTiles(playerID: PlayerID): Promise<PlayerBorderTiles> {
    return new Promise((resolve, reject) => {
      if (!this.isInitialized) {
        reject(new Error("Worker not initialized"));
        return;
      }

      const messageId = generateID();

      this.messageHandlers.set(messageId, (message) => {
        if (
          message.type === "player_border_tiles_result" &&
          message.result !== undefined
        ) {
          resolve(message.result);
        }
      });

      this.worker!.postMessage({
        type: "player_border_tiles",
        id: messageId,
        playerID: playerID,
      });
    });
  }

  playerInteraction(
    playerID: PlayerID,
    x?: number,
    y?: number,
    units?: readonly PlayerBuildableUnitType[] | null,
  ): Promise<PlayerActions> {
    return new Promise((resolve, reject) => {
      if (!this.isInitialized) {
        reject(new Error("Worker not initialized"));
        return;
      }
      const messageId = generateID();
      const cleanup = (timer: ReturnType<typeof setTimeout>) => {
        clearTimeout(timer);
        this.messageHandlers.delete(messageId);
      };
      const timeout = setTimeout(() => {
        cleanup(timeout);
        console.warn(`player_actions request timed out (request ${messageId})`);
        reject(new Error("player_actions request timed out"));
      }, 5000);

      this.messageHandlers.set(messageId, (message) => {
        if (message.type === "player_actions_result") {
          cleanup(timeout);
          resolve(message.result);
        } else if (message.type === "player_actions_error") {
          cleanup(timeout);
          reject(new Error(message.error));
        }
      });

      this.worker!.postMessage({
        type: "player_actions",
        id: messageId,
        playerID,
        x,
        y,
        units,
      });
    });
  }

  playerBuildables(
    playerID: PlayerID,
    x?: number,
    y?: number,
    units?: readonly PlayerBuildableUnitType[],
    includeBuildPreview = false,
  ): Promise<BuildableUnit[]> {
    return new Promise((resolve, reject) => {
      if (!this.isInitialized) {
        reject(new Error("Worker not initialized"));
        return;
      }

      const messageId = generateID();
      const cleanup = () => {
        clearTimeout(timeout);
        this.messageHandlers.delete(messageId);
      };
      const timeout = setTimeout(() => {
        cleanup();
        reject(new Error("player_buildables request timed out"));
      }, 5000);

      this.messageHandlers.set(messageId, (message) => {
        if (
          message.type === "player_buildables_result" &&
          message.result !== undefined
        ) {
          cleanup();
          resolve(message.result);
        }
      });

      this.worker!.postMessage({
        type: "player_buildables",
        id: messageId,
        playerID,
        x,
        y,
        units,
        includeBuildPreview,
      });
    });
  }

  attackClusteredPositions(
    playerID: number,
    attackID?: string,
  ): Promise<{ id: string; positions: Cell[] }[]> {
    return new Promise((resolve, reject) => {
      if (!this.isInitialized) {
        reject(new Error("Worker not initialized"));
        return;
      }

      const messageId = generateID();

      const timeout = setTimeout(() => {
        this.messageHandlers.delete(messageId);
        reject(new Error("attack_clustered_positions request timed out"));
      }, 5000);

      this.messageHandlers.set(messageId, (message) => {
        clearTimeout(timeout);
        if (message.type !== "attack_clustered_positions_result") {
          reject(
            new Error(
              `Unexpected message type for attackClusteredPositions: ${message.type}`,
            ),
          );
          return;
        }
        resolve(
          message.attacks.map((a) => ({
            id: a.id,
            positions: a.positions.map((c) => new Cell(c.x, c.y)),
          })),
        );
      });

      this.worker!.postMessage({
        type: "attack_clustered_positions",
        id: messageId,
        playerID,
        attackID,
      });
    });
  }

  transportShipSpawn(
    playerID: PlayerID,
    targetTile: TileRef,
  ): Promise<TileRef | false> {
    return new Promise((resolve, reject) => {
      if (!this.isInitialized) {
        reject(new Error("Worker not initialized"));
        return;
      }

      const messageId = generateID();

      this.messageHandlers.set(messageId, (message) => {
        if (
          message.type === "transport_ship_spawn_result" &&
          message.result !== undefined
        ) {
          resolve(message.result);
        }
      });

      this.worker!.postMessage({
        type: "transport_ship_spawn",
        id: messageId,
        playerID: playerID,
        targetTile: targetTile,
      });
    });
  }

  /** SovNation: the soldiers on each side of a front, near `tile`. */
  armyFront(
    playerID: PlayerID,
    targetSmallID: number,
    tile: TileRef,
  ): Promise<{ mine: number; theirs: number }> {
    return new Promise((resolve, reject) => {
      if (!this.isInitialized) {
        reject(new Error("Worker not initialized"));
        return;
      }
      const messageId = generateID();
      this.messageHandlers.set(messageId, (message) => {
        if (message.type === "army_front_result") {
          resolve({ mine: message.mine, theirs: message.theirs });
        }
      });
      this.worker!.postMessage({
        type: "army_front",
        id: messageId,
        playerID,
        targetSmallID,
        tile,
      });
    });
  }

  /** SovNation: what a click at `tile` would do, sending `troops`. */
  clickForecast(
    playerID: PlayerID,
    targetSmallID: number,
    tile: TileRef,
    troops: number,
  ): Promise<ClickForecast | null> {
    return new Promise((resolve, reject) => {
      if (!this.isInitialized) {
        reject(new Error("Worker not initialized"));
        return;
      }
      const messageId = generateID();
      this.messageHandlers.set(messageId, (message) => {
        if (message.type === "click_forecast_result") {
          resolve(message.forecast);
        }
      });
      this.worker!.postMessage({
        type: "click_forecast",
        id: messageId,
        playerID,
        targetSmallID,
        tile,
        troops,
      });
    });
  }

  /** SovNation: what each of these orders to the fleet would do now. */
  fleetForecasts(
    playerID: PlayerID,
    asks: FleetAsk[],
  ): Promise<FleetForecast[]> {
    return new Promise((resolve, reject) => {
      if (!this.isInitialized) {
        reject(new Error("Worker not initialized"));
        return;
      }
      const messageId = generateID();
      this.messageHandlers.set(messageId, (message) => {
        if (message.type === "fleet_forecasts_result") {
          resolve(message.forecasts);
        }
      });
      this.worker!.postMessage({
        type: "fleet_forecasts",
        id: messageId,
        playerID,
        asks,
      });
    });
  }

  /** SovNation: what an attack with `troops` would cost on `tile`. */
  groundForecast(
    playerID: PlayerID,
    tile: TileRef,
    troops: number,
  ): Promise<GroundForecast | null> {
    return new Promise((resolve, reject) => {
      if (!this.isInitialized) {
        reject(new Error("Worker not initialized"));
        return;
      }
      const messageId = generateID();
      this.messageHandlers.set(messageId, (message) => {
        if (message.type === "ground_forecast_result") {
          resolve(message.forecast);
        }
      });
      this.worker!.postMessage({
        type: "ground_forecast",
        id: messageId,
        playerID,
        tile,
        troops,
      });
    });
  }

  /** SovNation: what each of these Influence orders would do, and cost, now. */
  influenceAims(
    playerID: PlayerID,
    orders: InfluenceOrder[],
  ): Promise<InfluenceAim[]> {
    return new Promise((resolve, reject) => {
      if (!this.isInitialized) {
        reject(new Error("Worker not initialized"));
        return;
      }
      const messageId = generateID();
      this.messageHandlers.set(messageId, (message) => {
        if (message.type === "influence_aims_result") resolve(message.aims);
      });
      this.worker!.postMessage({
        type: "influence_aims",
        id: messageId,
        playerID,
        orders,
      });
    });
  }

  cleanup() {
    this.worker?.terminate();
    this.messageHandlers.clear();
    this.gameUpdateCallback = undefined;
  }
}
