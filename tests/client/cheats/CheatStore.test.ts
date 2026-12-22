import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  type CheatMarker,
  CheatStore,
  MAX_MARKERS,
} from "../../../src/client/cheats/CheatStore";

/** Just what CheatStore asks of IndexedDB, in memory. */
function fakeIndexedDB(): { open: () => IDBOpenDBRequest; opened: number } {
  const stores = new Map<
    string,
    { path?: string; rows: Map<string, unknown> }
  >();
  const request = <T>(result: T) => ({ result }) as IDBRequest<T>;
  const db = {
    createObjectStore: (name: string, opts?: { keyPath: string }) =>
      stores.set(name, { path: opts?.keyPath, rows: new Map() }),
    transaction: () => {
      const tx: Record<string, unknown> = {
        objectStore: (name: string) => {
          const { path, rows } = stores.get(name)!;
          return {
            put: (row: Record<string, string>, key?: string) => {
              rows.set(key ?? row[path!], row);
              return request(undefined);
            },
            get: (key: string) => request(rows.get(key)),
            getAll: () => request([...rows.values()]),
            delete: (key: string) => {
              rows.delete(key);
              return request(undefined);
            },
          };
        },
      };
      queueMicrotask(() =>
        queueMicrotask(() => (tx.oncomplete as () => void)?.()),
      );
      return tx;
    },
  };
  const fake = {
    opened: 0,
    open: () => {
      fake.opened++;
      const req = { result: db } as unknown as IDBOpenDBRequest;
      queueMicrotask(() => {
        if (stores.size === 0) req.onupgradeneeded?.(null as never);
        req.onsuccess?.(null as never);
      });
      return req;
    },
  };
  return fake;
}

const marker = (n: number): CheatMarker => ({
  id: `m${n}`,
  name: `Point ${n}`,
  createdAt: n,
  seconds: n * 60,
  tick: n * 600,
  map: "World4000",
  commit: "DEV",
  picture: null,
  camera: null,
});
const game = (n: number) => new Uint8Array([n]);

describe("what the test panel keeps in the browser", () => {
  let store: CheatStore;
  beforeEach(() => {
    vi.stubGlobal("indexedDB", fakeIndexedDB());
    store = new CheatStore();
    return () => vi.unstubAllGlobals();
  });

  it("gives the next page its game, once", async () => {
    await store.keepNext(game(9));
    expect(await store.takeNext()).toEqual(game(9));
    expect(await store.takeNext()).toBeUndefined();
  });

  it("lists the return points, the last one first", async () => {
    await store.addMarker(marker(1), game(1));
    await store.addMarker(marker(2), game(2));
    expect((await store.markers()).map((m) => m.id)).toEqual(["m2", "m1"]);
    expect(await store.markerGame("m1")).toEqual(game(1));
  });

  it("lets the oldest go, its game with it", async () => {
    for (let n = 1; n <= MAX_MARKERS + 2; n++) {
      await store.addMarker(marker(n), game(n));
    }
    const kept = await store.markers();
    expect(kept).toHaveLength(MAX_MARKERS);
    expect(kept.slice(-1)[0].id).toBe("m3");
    expect(await store.markerGame("m1")).toBeUndefined();
    expect(await store.markerGame("m3")).toEqual(game(3));
  });

  it("renames and removes one", async () => {
    await store.addMarker(marker(1), game(1));
    await store.addMarker(marker(2), game(2));
    await store.renameMarker("m1", "Avant la bombe");
    await store.renameMarker("gone", "Rien");
    await store.removeMarker("m2");
    expect(await store.markers()).toEqual([
      { ...marker(1), name: "Avant la bombe" },
    ]);
    expect(await store.markerGame("m2")).toBeUndefined();
  });

  it("opens the database again after a failure", async () => {
    const fake = fakeIndexedDB();
    const failing = {
      open: () => {
        const req = { error: new Error("no room") } as unknown;
        queueMicrotask(() =>
          (req as IDBOpenDBRequest).onerror?.(null as never),
        );
        return req as IDBOpenDBRequest;
      },
    };
    vi.stubGlobal("indexedDB", failing);
    await expect(store.markers()).rejects.toThrow("no room");
    vi.stubGlobal("indexedDB", fake);
    expect(await store.markers()).toEqual([]);
    expect(fake.opened).toBe(1);
  });
});
