/**
 * What the solo test panel keeps in this browser, in a database of its own:
 * the saves' list on the homepage never shows any of it.
 */

/** A return point: a game to come back to as often as wanted. */
export interface CheatMarker {
  id: string;
  name: string;
  createdAt: number;
  /** Seconds of play, and the engine's tick. */
  seconds: number;
  tick: number;
  map: string;
  /** The build that took it: another one may not read it any more. */
  commit: string;
  /** A small picture of the screen, as a data URL. */
  picture: string | null;
  camera: { x: number; y: number; scale: number } | null;
}

/** Return points kept: the oldest ones go. */
export const MAX_MARKERS = 12;

const DB_NAME = "sovnation-cheats";
/** The games themselves, by key. */
const GAMES = "games";
/** The return points' details, by id. */
const MARKERS = "markers";
/** The game the next page goes on with. */
const NEXT = "next";

export class CheatStore {
  private db: Promise<IDBDatabase> | null = null;

  private open(): Promise<IDBDatabase> {
    // A failed open is tried again next time.
    this.db ??= new Promise<IDBDatabase>((resolve, reject) => {
      const req = globalThis.indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore(GAMES);
        req.result.createObjectStore(MARKERS, { keyPath: "id" });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }).catch((err: unknown) => {
      this.db = null;
      throw err;
    });
    return this.db;
  }

  private async run<T>(
    stores: string[],
    mode: IDBTransactionMode,
    act: (tx: IDBTransaction) => IDBRequest<T>,
  ): Promise<T> {
    const tx = (await this.open()).transaction(stores, mode);
    const req = act(tx);
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }

  async keepNext(snapshot: Uint8Array): Promise<void> {
    await this.run([GAMES], "readwrite", (tx) =>
      tx.objectStore(GAMES).put(snapshot, NEXT),
    );
  }

  async takeNext(): Promise<Uint8Array | undefined> {
    const snapshot = await this.run<Uint8Array | undefined>(
      [GAMES],
      "readonly",
      (tx) => tx.objectStore(GAMES).get(NEXT),
    );
    await this.run([GAMES], "readwrite", (tx) =>
      tx.objectStore(GAMES).delete(NEXT),
    );
    return snapshot;
  }

  /** The return points, the last one first. */
  async markers(): Promise<CheatMarker[]> {
    const all = await this.run<CheatMarker[]>([MARKERS], "readonly", (tx) =>
      tx.objectStore(MARKERS).getAll(),
    );
    return all.sort((a, b) => b.createdAt - a.createdAt);
  }

  /** Keeps one more, and lets the oldest go past MAX_MARKERS. */
  async addMarker(marker: CheatMarker, snapshot: Uint8Array): Promise<void> {
    await this.run([GAMES, MARKERS], "readwrite", (tx) => {
      tx.objectStore(GAMES).put(snapshot, marker.id);
      return tx.objectStore(MARKERS).put(marker);
    });
    const extra = (await this.markers()).slice(MAX_MARKERS);
    for (const m of extra) await this.removeMarker(m.id);
  }

  markerGame(id: string): Promise<Uint8Array | undefined> {
    return this.run<Uint8Array | undefined>([GAMES], "readonly", (tx) =>
      tx.objectStore(GAMES).get(id),
    );
  }

  async renameMarker(id: string, name: string): Promise<void> {
    const marker = (await this.markers()).find((m) => m.id === id);
    if (marker === undefined) return;
    await this.run([MARKERS], "readwrite", (tx) =>
      tx.objectStore(MARKERS).put({ ...marker, name }),
    );
  }

  async removeMarker(id: string): Promise<void> {
    await this.run([GAMES, MARKERS], "readwrite", (tx) => {
      tx.objectStore(GAMES).delete(id);
      return tx.objectStore(MARKERS).delete(id);
    });
  }
}

export const cheatStore = new CheatStore();
