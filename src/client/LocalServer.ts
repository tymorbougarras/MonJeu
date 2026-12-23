import {
  AllPlayersStats,
  ClientID,
  StampedIntent,
  Turn,
} from "@sovnation/engine-api/Schemas";
import { EventBus } from "@sovnation/shared/EventBus";
import {
  createPartialGameRecord,
  decompressGameRecord,
  replacer,
} from "@sovnation/shared/SharedUtil";
import {
  ClientMessage,
  ClientSendWinnerMessage,
  PartialGameRecord,
  PartialGameRecordSchema,
  PlayerRecord,
  ServerMessage,
  ServerStartGameMessage,
} from "@sovnation/shared/WireSchemas";
import { ClientEnv } from "src/client/ClientEnv";
import { z } from "zod";
import { getApiBase } from "./Api";
import { getAuthHeader, getPersistentID } from "./Auth";
import { LobbyConfig } from "./ClientGameRunner";
import {
  GameSpeedDownIntentEvent,
  GameSpeedUpIntentEvent,
  ReplaySpeedChangeEvent,
  StepTurnsEvent,
} from "./InputHandler";
import { startSingleplayerHeartbeat } from "./SingleplayerHeartbeat";
import { playCue } from "./sound/CuePlayer";
import {
  defaultReplaySpeedMultiplier,
  ReplaySpeedMultiplier,
} from "./utilities/ReplaySpeedMultiplier";

// Order: 0.5, 1, 2, max (same as ReplayPanel), after the test panel's two.
const SPEED_ORDER: ReplaySpeedMultiplier[] = [
  ReplaySpeedMultiplier.tenth,
  ReplaySpeedMultiplier.quarter,
  ReplaySpeedMultiplier.slow,
  ReplaySpeedMultiplier.normal,
  ReplaySpeedMultiplier.fast,
  ReplaySpeedMultiplier.fastest,
];

/** Between two looks at whether a turn that is late has been worked out. */
const LOOK_MS = 5;
/** A turn that begins later than this puts off those that follow. */
const MOST_LATE_MS = 50;

// build a small backlog so MAX can catch up.
const MAX_REPLAY_BACKLOG_TURNS = 60;

/** What an order of the test panel takes to be carried out: init, then tick. */
const CHEAT_ORDER_TURNS = 2;
/** The most a paused game goes on in one step: ten seconds. */
const MAX_STEP_TURNS = 100;

export class LocalServer {
  // All turns from the game record on replay.
  private replayTurns: Turn[] = [];

  private turns: Turn[] = [];

  private intents: StampedIntent[] = [];
  private startedAt: number;

  private paused = false;
  private replaySpeedMultiplier = defaultReplaySpeedMultiplier;

  private clientID: ClientID | undefined;
  private winner: ClientSendWinnerMessage | null = null;
  private allPlayersStats: AllPlayersStats = {};
  // Set only once an upload got a 2xx, so endGame() retries failed or
  // skipped win-time uploads during teardown.
  private archived = false;
  private archiveInFlight = false;

  private turnsExecuted = 0;
  private turnStartTime = 0;

  private turnTimer: NodeJS.Timeout | undefined;
  private ended = false;
  private stopHeartbeat: (() => void) | null = null;
  private clientConnect: () => void;
  private clientMessage: (message: ServerMessage) => void;

  constructor(
    private lobbyConfig: LobbyConfig,
    private isReplay: boolean,
    private eventBus: EventBus,
  ) {}

  public updateCallback(
    clientConnect: () => void,
    clientMessage: (message: ServerMessage) => void,
  ) {
    this.clientConnect = clientConnect;
    this.clientMessage = clientMessage;
  }

  start() {
    console.log("local server starting");
    this.waitForTurn();

    this.eventBus.on(ReplaySpeedChangeEvent, (event) => {
      this.replaySpeedMultiplier = event.replaySpeedMultiplier;
      this.waitForTurn();
    });

    if (!this.isReplay) {
      this.eventBus.on(StepTurnsEvent, (event) =>
        this.stepWhilePaused(Math.min(event.turns, MAX_STEP_TURNS)),
      );

      this.eventBus.on(GameSpeedUpIntentEvent, () => {
        const idx = SPEED_ORDER.indexOf(this.replaySpeedMultiplier);
        if (idx < 0 || idx >= SPEED_ORDER.length - 1) return;
        this.replaySpeedMultiplier = SPEED_ORDER[idx + 1];
        playCue("ui/tick");
        this.eventBus.emit(
          new ReplaySpeedChangeEvent(this.replaySpeedMultiplier),
        );
      });

      this.eventBus.on(GameSpeedDownIntentEvent, () => {
        const idx = SPEED_ORDER.indexOf(this.replaySpeedMultiplier);
        // The test panel's two are only chosen there.
        if (idx <= SPEED_ORDER.indexOf(ReplaySpeedMultiplier.slow)) return;
        this.replaySpeedMultiplier = SPEED_ORDER[idx - 1];
        playCue("ui/tick");
        this.eventBus.emit(
          new ReplaySpeedChangeEvent(this.replaySpeedMultiplier),
        );
      });
    }

    this.startedAt = Date.now();
    this.clientConnect();
    if (this.lobbyConfig.gameRecord) {
      this.replayTurns = decompressGameRecord(
        this.lobbyConfig.gameRecord,
      ).turns;
    }
    if (this.lobbyConfig.gameStartInfo === undefined) {
      throw new Error("missing gameStartInfo");
    }
    this.clientID = this.lobbyConfig.gameStartInfo.players[0]?.clientID;
    if (!this.clientID) {
      throw new Error("missing clientID");
    }
    this.clientMessage({
      type: "start",
      gameStartInfo: this.lobbyConfig.gameStartInfo,
      turns: [],
      lobbyCreatedAt: this.lobbyConfig.gameStartInfo.lobbyCreatedAt,
      // Don't send myClientID for replays — viewer has no player identity.
      myClientID: this.lobbyConfig.gameRecord ? undefined : this.clientID,
    } satisfies ServerStartGameMessage);
    // A resumed game opens paused, so the player can get their bearings. The
    // pause turn is also the tick that brings the view up to the save.
    if (this.lobbyConfig.snapshot !== undefined) {
      this.onMessage({
        type: "intent",
        intent: { type: "toggle_pause", paused: true },
      });
    }
    // Last, so a start() that throws above leaves no interval behind.
    if (!this.isReplay) {
      this.stopHeartbeat = startSingleplayerHeartbeat(
        this.lobbyConfig.gameStartInfo.gameID,
      );
    }
  }

  onMessage(clientMsg: ClientMessage) {
    if (clientMsg.type === "rejoin") {
      if (!this.clientID) {
        throw new Error("missing clientID");
      }
      this.clientMessage({
        type: "start",
        gameStartInfo: this.lobbyConfig.gameStartInfo!,
        turns: this.turns,
        lobbyCreatedAt: this.lobbyConfig.gameStartInfo!.lobbyCreatedAt,
        myClientID: this.lobbyConfig.gameRecord ? undefined : this.clientID,
      } satisfies ServerStartGameMessage);
    }
    if (clientMsg.type === "intent") {
      // Server stamps clientID - client doesn't send it
      const stampedIntent = {
        ...clientMsg.intent,
        clientID: this.clientID!,
      };
      if (stampedIntent.type === "toggle_pause") {
        if (stampedIntent.paused) {
          // Pausing: add intent and end turn before pause takes effect
          this.intents.push(stampedIntent);
          this.endTurn();
          this.paused = true;
        } else {
          // Unpausing: clear pause flag before adding intent so next turn can execute.
          // The resume goes first, ahead of the orders given during the pause.
          this.paused = false;
          this.intents.unshift(stampedIntent);
          this.endTurn();
        }
        return;
      }
      // Replays take no intents. SovNation: a solo pause is a pause to
      // think: the orders given meanwhile wait and leave together at the
      // resume (they used to vanish without a word, and what was being
      // built was unselected).
      if (this.lobbyConfig.gameRecord) {
        return;
      }

      // The test panel's orders show at once, pause or not: the world moves
      // just enough to carry them out.
      if (this.paused && stampedIntent.type === "cheat_order") {
        this.stepWhilePaused(CHEAT_ORDER_TURNS, [stampedIntent]);
        return;
      }

      this.intents.push(stampedIntent);
    }
    if (clientMsg.type === "hash") {
      if (!this.lobbyConfig.gameRecord) {
        if (clientMsg.turnNumber % 100 === 0) {
          // In singleplayer, only store hash every 100 turns to reduce size of game record.
          const turn = this.turns[clientMsg.turnNumber];
          if (turn) {
            turn.hash = clientMsg.hash;
          }
        }
        return;
      }
      // If we are replaying a game then verify hash.
      const archivedHash = this.replayTurns[clientMsg.turnNumber].hash;
      if (!archivedHash) {
        console.warn(
          `no archived hash found for turn ${clientMsg.turnNumber}, client hash: ${clientMsg.hash}`,
        );
        return;
      }
      if (archivedHash !== clientMsg.hash) {
        console.error(
          `desync detected on turn ${clientMsg.turnNumber}, client hash: ${clientMsg.hash}, server hash: ${archivedHash}`,
        );
        this.clientMessage({
          type: "desync",
          turn: clientMsg.turnNumber,
          correctHash: archivedHash,
          clientsWithCorrectHash: 0,
          totalActiveClients: 1,
          yourHash: clientMsg.hash,
        });
      } else {
        console.log(
          `hash verified on turn ${clientMsg.turnNumber}, client hash: ${clientMsg.hash}, server hash: ${archivedHash}`,
        );
      }
    }
    if (clientMsg.type === "winner") {
      this.winner = clientMsg;
      this.allPlayersStats = clientMsg.allPlayersStats;
      if (!this.isReplay) {
        // Archive as soon as the game is decided: endGame() only runs during
        // page teardown, where the auth refresh and upload race document
        // destruction and can silently lose the record (#4931).
        this.archiveGameRecord(false);
      }
    }
  }

  // This is so the client can tell us when it finished processing the turn.
  public turnComplete() {
    this.turnsExecuted++;
  }

  /**
   * Runs `turns` of a paused game, with `intents` alone in the first: what
   * the player ordered during the pause still waits for the resume.
   */
  private stepWhilePaused(turns: number, intents: StampedIntent[] = []) {
    if (!this.paused) return;
    const waiting = this.intents;
    this.intents = intents;
    this.paused = false;
    for (let i = 0; i < turns; i++) this.endTurn();
    this.paused = true;
    this.intents = waiting;
  }

  // endTurn in this context means the server has collected all the intents
  // and will send the turn to the client.
  private endTurn() {
    if (this.paused) {
      return;
    }
    if (this.replayTurns.length > 0) {
      if (this.turns.length >= this.replayTurns.length) {
        this.endGame();
        return;
      }
      this.intents = this.replayTurns[this.turns.length].intents;
    }
    const pastTurn: Turn = {
      turnNumber: this.turns.length,
      intents: this.intents,
    };
    this.turns.push(pastTurn);
    this.intents = [];
    this.clientMessage({
      type: "turn",
      turn: pastTurn,
    });
  }

  /** When the next turn may begin, by the clock. */
  private turnDueAt(): number {
    const lasts = ClientEnv.turnIntervalMs() * this.replaySpeedMultiplier;
    return this.turnStartTime + lasts;
  }

  /**
   * Looks again when the next turn is due, then every few milliseconds while
   * the last one is still being worked out: two hundred looks a second are
   * felt on a slow PC.
   */
  private waitForTurn() {
    clearTimeout(this.turnTimer);
    if (this.ended) return;
    const left = this.turnDueAt() - Date.now() + 1;
    this.turnTimer = setTimeout(
      () => {
        this.beginTurn();
        this.waitForTurn();
      },
      Math.max(LOOK_MS, left),
    );
  }

  private beginTurn() {
    const backlog = Math.max(0, this.turns.length - this.turnsExecuted);
    const allowReplayBacklog =
      this.replaySpeedMultiplier === ReplaySpeedMultiplier.fastest &&
      this.lobbyConfig.gameRecord !== undefined;
    const maxBacklog = allowReplayBacklog ? MAX_REPLAY_BACKLOG_TURNS : 0;

    const canQueueNextTurn =
      backlog === 0 || (maxBacklog > 0 && backlog < maxBacklog);
    const now = Date.now();
    const late = now - this.turnDueAt();
    if (canQueueNextTurn && late > 0) {
      // Timers go off late on a page that draws all the time. That must not
      // put off all the turns after this one, or the whole game slows down.
      this.turnStartTime = late < MOST_LATE_MS ? now - late : now;
      // "Ending" the turn hands it to the client, which starts processing it.
      this.endTurn();
    }
  }

  public endGame() {
    console.log("local server ending game");
    this.ended = true;
    clearTimeout(this.turnTimer);
    this.stopHeartbeat?.();
    this.stopHeartbeat = null;
    if (this.isReplay) {
      return;
    }
    // Fallback for games that end without a winner (e.g. quitting early);
    // decided games were already archived at win time.
    this.archiveGameRecord(true);
  }

  private archiveGameRecord(unloading: boolean) {
    if (this.archived || this.archiveInFlight) {
      return;
    }
    // A game resumed from a save is never archived: its turns start mid-game,
    // so the record could not replay, and archiving is what awards XP and
    // achievements, which a shared save one move from victory would farm.
    if (this.lobbyConfig.snapshot !== undefined) {
      return;
    }
    if (this.lobbyConfig.gameStartInfo === undefined) {
      throw new Error("missing gameStartInfo");
    }
    // Nor is a game on a published custom map: anyone can publish a map
    // that's won in a minute, so it mustn't award XP or achievements.
    if (this.lobbyConfig.gameStartInfo.config.customMap !== undefined) {
      return;
    }
    const startPlayer = this.lobbyConfig.gameStartInfo.players[0];
    const players: PlayerRecord[] = [
      {
        persistentID: getPersistentID(),
        username: startPlayer?.username ?? this.lobbyConfig.playerName,
        clanTag: startPlayer
          ? (startPlayer.clanTag ?? null)
          : (this.lobbyConfig.playerClanTag ?? null),
        clientID: this.clientID!,
        stats: this.allPlayersStats[this.clientID!],
        cosmetics: startPlayer?.cosmetics,
      },
    ];
    const record = createPartialGameRecord(
      this.lobbyConfig.gameStartInfo.gameID,
      this.lobbyConfig.gameStartInfo.config,
      players,
      this.turns,
      this.startedAt,
      Date.now(),
      this.winner?.winner,
    );

    const result = PartialGameRecordSchema.safeParse(record);
    if (!result.success) {
      const error = z.prettifyError(result.error);
      console.error("Error parsing game record", error);
      return;
    }

    void this.archiveGame(result.data, unloading);
  }

  private async archiveGame(
    record: PartialGameRecord,
    unloading: boolean,
  ): Promise<void> {
    this.archiveInFlight = true;
    try {
      const authHeader = await getAuthHeader();
      if (authHeader === "") {
        // The archive API requires a session. Guests have one too, so this
        // only trips when none could be established (e.g. API unreachable).
        return;
      }
      // Replays refuse to load unless the archived commit matches the client
      // build, and the API worker can't stamp it (it has a different build).
      const jsonString = JSON.stringify(
        { ...record, gitCommit: ClientEnv.gitCommit() },
        replacer,
      );
      const compressedData = await compress(jsonString);
      const response = await fetch(
        `${getApiBase()}/archive_singleplayer_game`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Content-Encoding": "gzip",
            Authorization: authHeader,
          },
          body: compressedData,
          // keepalive lets the request outlive page teardown but caps the body
          // at 64 KiB, so only set it when the page is actually unloading.
          keepalive: unloading,
        },
      );
      if (response.ok) {
        this.archived = true;
      } else {
        console.error(
          `Failed to archive singleplayer game: ${response.status}`,
        );
      }
    } catch (error) {
      console.warn("Failed to archive singleplayer game:", error);
    } finally {
      this.archiveInFlight = false;
    }
  }
}

async function compress(data: string): Promise<ArrayBuffer> {
  const stream = new CompressionStream("gzip");
  const writer = stream.writable.getWriter();
  const reader = stream.readable.getReader();

  // Write the data to the compression stream
  void writer.write(new TextEncoder().encode(data));
  void writer.close();

  // Read the compressed data
  const chunks: Uint8Array[] = [];
  let done = false;
  while (!done) {
    const { value, done: readerDone } = await reader.read();
    done = readerDone;
    if (value) {
      chunks.push(value);
    }
  }

  // Combine all chunks into a single Uint8Array
  const totalLength = chunks.reduce((acc, chunk) => acc + chunk.length, 0);
  const compressedData = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    compressedData.set(chunk, offset);
    offset += chunk.length;
  }

  return compressedData.buffer;
}
