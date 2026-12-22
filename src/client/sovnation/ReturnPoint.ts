import { CustomGameMap, GameType } from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import type { GameID, GameStartInfo } from "@sovnation/engine-api/Schemas";
import { ClientEnv } from "../ClientEnv";
import { withStory } from "../story/Recorder";
import type { GameView } from "../view/GameView";

/** Between two copies of a running game. */
export const COPY_EVERY_MS = 60_000;
/** Taking a copy stops the engine: a slow PC takes them less often… */
const COPY_COST_RATIO = 150;
/** …but still often enough for the way back to be short. */
const COPY_AT_MOST_MS = 5 * 60_000;

/** The game as this browser last copied it. */
export interface GameCopy {
  gameID: GameID;
  /** The build that wrote it: another one could play on differently. */
  commit: string;
  snapshot: Uint8Array;
}

/** Where the copy is kept: one, for the last game played. */
export interface CopyStore {
  read(): Promise<GameCopy | undefined>;
  write(copy: GameCopy): Promise<void>;
  clear(): Promise<void>;
}

/** Whether a game is one to come back to: online, on a map of ours. */
function hasReturn(config: GameStartInfo["config"]): boolean {
  return (
    config.gameType !== GameType.Singleplayer &&
    config.gameMap !== CustomGameMap
  );
}

/**
 * The way back into a game with friends (22 Dec 2026). The server only keeps
 * the orders given since the start, so after an F5 or a cut the page had to
 * play the whole game again: two minutes of waiting ten minutes in, about six
 * at half an hour. This browser keeps a copy of the game, taken every minute;
 * the page starts from it and plays only what it missed.
 *
 * No copy is taken before the start, during a pause nor once the game is won:
 * the page must see those orders go by to show them.
 */
export class ReturnPoint {
  private paused = false;
  private stopped = false;
  private copying = false;
  private copiedAt: number;
  private wait = COPY_EVERY_MS;

  constructor(
    private readonly game: GameView,
    private readonly gameID: GameID,
    private readonly store: CopyStore = copyStore,
    private readonly now: () => number = () => performance.now(),
  ) {
    this.stopped =
      !hasReturn(game.config().gameConfig()) ||
      game.config().isReplay() ||
      game.startedFromScenario();
    this.copiedAt = now();
  }

  /** After each tick, once the view has it. */
  update(): void {
    const pauses =
      this.game.updatesSinceLastTick()?.[GameUpdateType.GamePaused] ?? [];
    if (pauses.length > 0) this.paused = pauses[pauses.length - 1].paused;
    if (this.stopped || this.paused || this.copying) return;
    if (this.game.inSpawnPhase() || this.game.gameOver()) return;
    if (this.now() - this.copiedAt < this.wait) return;
    void this.copy();
  }

  private async copy(): Promise<void> {
    this.copying = true;
    const start = this.now();
    try {
      const commit = ClientEnv.gitCommit();
      const snapshot = withStory(
        this.game,
        await this.game.worker.snapshot(commit),
      );
      this.wait = Math.min(
        Math.max((this.now() - start) * COPY_COST_RATIO, COPY_EVERY_MS),
        COPY_AT_MOST_MS,
      );
      // Paused, won or out of step while it was being taken.
      if (this.stopped || this.paused || this.game.gameOver()) return;
      await this.store.write({ gameID: this.gameID, commit, snapshot });
    } catch (err) {
      console.warn("Failed to copy the game for a quick return", err);
    } finally {
      this.copiedAt = this.now();
      this.copying = false;
    }
  }

  stop(): void {
    this.stopped = true;
  }

  /** This PC no longer agrees with the others: its copy would not either. */
  async forget(): Promise<void> {
    this.stopped = true;
    await forgetCopy(this.store);
  }
}

/** The copy to start `game` from, if this browser has a good one. */
export async function copyToReturnTo(
  game: GameStartInfo,
  store: CopyStore = copyStore,
): Promise<Uint8Array | undefined> {
  if (!hasReturn(game.config) || game.scenario !== undefined) return undefined;
  try {
    const copy = await store.read();
    return copy?.gameID === game.gameID && copy.commit === ClientEnv.gitCommit()
      ? copy.snapshot
      : undefined;
  } catch (err) {
    console.warn("Failed to read the copy of the game", err);
    return undefined;
  }
}

export async function forgetCopy(store: CopyStore = copyStore): Promise<void> {
  try {
    await store.clear();
  } catch (err) {
    console.warn("Failed to drop the copy of the game", err);
  }
}

const DB_NAME = "sovnation-return";
const STORE = "copy";
const KEY = "last";

/** Its own database: the homepage's list of saved games never shows it. */
export class IndexedDbCopyStore implements CopyStore {
  private db: Promise<IDBDatabase> | null = null;

  private open(): Promise<IDBDatabase> {
    // A failed open is tried again next time.
    this.db ??= new Promise<IDBDatabase>((resolve, reject) => {
      const req = globalThis.indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }).catch((e: unknown) => {
      this.db = null;
      throw e;
    });
    return this.db;
  }

  private async run<T>(
    mode: IDBTransactionMode,
    act: (store: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> {
    const tx = (await this.open()).transaction(STORE, mode);
    const req = act(tx.objectStore(STORE));
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }

  read(): Promise<GameCopy | undefined> {
    return this.run("readonly", (s) => s.get(KEY));
  }

  async write(copy: GameCopy): Promise<void> {
    await this.run("readwrite", (s) => s.put(copy, KEY));
  }

  async clear(): Promise<void> {
    await this.run("readwrite", (s) => s.delete(KEY));
  }
}

const copyStore = new IndexedDbCopyStore();
