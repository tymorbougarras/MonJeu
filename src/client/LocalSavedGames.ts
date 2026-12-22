import type { SavedGame } from "@sovnation/shared/ApiSchemas";
import { gunzip, gzip, type SavedGameError } from "./SavedGamesApi";

/**
 * Solo games saved in this browser, for a player with no account to keep
 * them on (the Solo-only site has no API at all). They have the shape of the
 * account's saves (SavedGamesApi), so the same menu and the same list serve
 * both. IndexedDB, not localStorage: a late game is about 4 MB gzipped, 8
 * as it is.
 *
 * Next to the games the player saves, each game in progress keeps one
 * automatic save, overwritten as it goes (sovnation/SoloGuard.ts).
 */
export interface LocalSavedGame extends SavedGame {
  /** Kept by the game itself, not by the player. */
  auto: boolean;
}

/** What the player can keep before having to delete one. */
export const MAX_LOCAL_SAVES = 20;
/** The automatic saves kept: the last games played, the older ones go. */
export const MAX_AUTO_SAVES = 3;

/** On window, once a save was deleted or renamed: the homepage offers one. */
export const LOCAL_SAVES_CHANGED_EVENT = "local-saves-changed";

/** Storage backend (IndexedDB in the browser). */
export interface LocalSaveBackend {
  get(id: string): Promise<Uint8Array | undefined>;
  /** Writes the game and its details together. */
  put(info: LocalSavedGame, data: Uint8Array): Promise<void>;
  /** Writes the details alone. */
  putInfo(info: LocalSavedGame): Promise<void>;
  remove(id: string): Promise<void>;
  list(): Promise<LocalSavedGame[]>;
}

/** A snapshot itself starts with its codec's object tag, never with this. */
function isGzip(data: Uint8Array): boolean {
  return data[0] === 0x1f && data[1] === 0x8b;
}

export class LocalSavedGames {
  constructor(
    private readonly backend: () => Promise<LocalSaveBackend>,
    private readonly now: () => number = Date.now,
  ) {}

  /** This browser's saves, the last one first, or false if it keeps none. */
  async list(): Promise<LocalSavedGame[] | false> {
    try {
      const all = await (await this.backend()).list();
      return all.sort(
        (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
      );
    } catch (err) {
      console.warn("Failed to list this browser's saved games", err);
      return false;
    }
  }

  /** One save's details. */
  async find(id: string): Promise<LocalSavedGame | undefined> {
    const all = await this.list();
    return all === false ? undefined : all.find((s) => s.id === id);
  }

  /** Keeps an (uncompressed) snapshot as a new save. */
  async save(
    snapshot: Uint8Array,
    meta: { name: string; map: string; tick: number },
  ): Promise<LocalSavedGame | SavedGameError> {
    return this.write(crypto.randomUUID(), snapshot, meta, false);
  }

  /**
   * Keeps the game in progress under its own id, over what that id held,
   * and drops the automatic saves of the oldest games.
   */
  async autosave(
    id: string,
    snapshot: Uint8Array,
    meta: { name: string; map: string; tick: number },
  ): Promise<LocalSavedGame | SavedGameError> {
    const saved = await this.write(id, snapshot, meta, true);
    if (typeof saved === "string") return saved;
    const all = await this.list();
    if (all !== false) {
      const old = all.filter((s) => s.auto).slice(MAX_AUTO_SAVES);
      for (const save of old) await this.remove(save.id);
    }
    return saved;
  }

  private async write(
    id: string,
    snapshot: Uint8Array,
    meta: { name: string; map: string; tick: number },
    auto: boolean,
  ): Promise<LocalSavedGame | SavedGameError> {
    try {
      const backend = await this.backend();
      if (!auto) {
        const kept = (await backend.list()).filter((s) => !s.auto);
        if (kept.length >= MAX_LOCAL_SAVES) return "limit";
      }
      // An automatic save is written as it is: compressing its 8 MB holds
      // the page for a quarter of a second, every time (more on a slow PC).
      const data = auto ? snapshot : await gzip(snapshot);
      const info: LocalSavedGame = {
        id,
        name: meta.name,
        map: meta.map,
        tick: meta.tick,
        sizeBytes: data.length,
        public: false,
        createdAt: new Date(this.now()).toISOString(),
        auto,
      };
      await backend.put(info, data);
      return info;
    } catch (err) {
      console.warn("Failed to save the game in this browser", err);
      return "request_failed";
    }
  }

  /** The uncompressed snapshot. */
  async load(id: string): Promise<Uint8Array | SavedGameError> {
    try {
      const data = await (await this.backend()).get(id);
      if (data === undefined) return "not_found";
      return isGzip(data) ? await gunzip(data) : data;
    } catch (err) {
      console.warn("Failed to read a game saved in this browser", err);
      return "request_failed";
    }
  }

  async rename(
    id: string,
    name: string,
  ): Promise<LocalSavedGame | SavedGameError> {
    try {
      const backend = await this.backend();
      const save = (await backend.list()).find((s) => s.id === id);
      if (save === undefined) return "not_found";
      // A named save is the player's own from now on: no later game's
      // automatic save pushes it out.
      const renamed = { ...save, name: name.slice(0, 64), auto: false };
      await backend.putInfo(renamed);
      window.dispatchEvent(new Event(LOCAL_SAVES_CHANGED_EVENT));
      return renamed;
    } catch (err) {
      console.warn("Failed to rename a game saved in this browser", err);
      return "request_failed";
    }
  }

  async remove(id: string): Promise<true | SavedGameError> {
    try {
      await (await this.backend()).remove(id);
      window.dispatchEvent(new Event(LOCAL_SAVES_CHANGED_EVENT));
      return true;
    } catch (err) {
      console.warn("Failed to delete a game saved in this browser", err);
      return "request_failed";
    }
  }
}

const DB_NAME = "sovnation-saved-games";
const GAMES = "games";
// Kept apart so listing the saves doesn't load the games.
const INFO = "info";

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function openIndexedDbSaves(
  idb: IDBFactory = globalThis.indexedDB,
): Promise<LocalSaveBackend> {
  const open = idb.open(DB_NAME, 1);
  open.onupgradeneeded = () => {
    open.result.createObjectStore(GAMES);
    open.result.createObjectStore(INFO, { keyPath: "id" });
  };
  const db = await request(open);
  return {
    async get(id) {
      const tx = db.transaction(GAMES, "readonly");
      return (await request(tx.objectStore(GAMES).get(id))) as
        | Uint8Array
        | undefined;
    },
    async put(info, data) {
      const tx = db.transaction([GAMES, INFO], "readwrite");
      tx.objectStore(GAMES).put(data, info.id);
      tx.objectStore(INFO).put(info);
      await done(tx);
    },
    async putInfo(info) {
      const tx = db.transaction(INFO, "readwrite");
      tx.objectStore(INFO).put(info);
      await done(tx);
    },
    async remove(id) {
      const tx = db.transaction([GAMES, INFO], "readwrite");
      tx.objectStore(GAMES).delete(id);
      tx.objectStore(INFO).delete(id);
      await done(tx);
    },
    async list() {
      const tx = db.transaction(INFO, "readonly");
      return (await request(tx.objectStore(INFO).getAll())) as LocalSavedGame[];
    },
  };
}

let shared: Promise<LocalSaveBackend> | null = null;

/** This browser's saves, the database opened on first use. */
export const localSavedGames = new LocalSavedGames(() => {
  // A failed open is tried again next time.
  shared ??= openIndexedDbSaves().catch((e: unknown) => {
    shared = null;
    throw e;
  });
  return shared;
});
