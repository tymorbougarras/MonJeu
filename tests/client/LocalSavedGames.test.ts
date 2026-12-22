import * as streamWeb from "node:stream/web";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  LOCAL_SAVES_CHANGED_EVENT,
  type LocalSaveBackend,
  type LocalSavedGame,
  LocalSavedGames,
  MAX_AUTO_SAVES,
  MAX_LOCAL_SAVES,
} from "../../src/client/LocalSavedGames";

const META = { name: "Earth", map: "World4000", tick: 4200 };
const GAME = new Uint8Array(5000).map((_, i) => i % 7);

function memoryBackend(): LocalSaveBackend {
  const info = new Map<string, LocalSavedGame>();
  const data = new Map<string, Uint8Array>();
  return {
    get: async (id) => data.get(id),
    put: async (i, d) => void (info.set(i.id, i), data.set(i.id, d)),
    putInfo: async (i) => void info.set(i.id, i),
    remove: async (id) => void (info.delete(id), data.delete(id)),
    list: async () => [...info.values()],
  };
}

describe("LocalSavedGames", () => {
  let clock: number;
  let backend: LocalSaveBackend;
  let saves: LocalSavedGames;

  // jsdom has none of these.
  beforeAll(() => {
    vi.stubGlobal("ReadableStream", streamWeb.ReadableStream);
    vi.stubGlobal("CompressionStream", streamWeb.CompressionStream);
    vi.stubGlobal("DecompressionStream", streamWeb.DecompressionStream);
  });
  afterAll(() => vi.unstubAllGlobals());

  beforeEach(() => {
    clock = Date.UTC(2026, 11, 21, 20);
    backend = memoryBackend();
    saves = new LocalSavedGames(
      async () => backend,
      () => (clock += 1000),
    );
  });

  it("gives back the game it was given", async () => {
    const saved = (await saves.save(GAME, META)) as LocalSavedGame;
    expect(saved).toMatchObject({ ...META, public: false, auto: false });
    // Kept gzipped.
    expect(saved.sizeBytes).toBeLessThan(GAME.length);
    expect(await saves.load(saved.id)).toEqual(GAME);
    expect(await saves.load("nope")).toBe("not_found");
  });

  it("lists the last save first", async () => {
    await saves.save(GAME, { ...META, name: "first" });
    await saves.save(GAME, { ...META, name: "second" });
    const list = (await saves.list()) as LocalSavedGame[];
    expect(list.map((s) => s.name)).toEqual(["second", "first"]);
  });

  it("writes a game's automatic saves over each other", async () => {
    await saves.autosave("game1", GAME, { ...META, tick: 600 });
    await saves.autosave("game1", GAME, { ...META, tick: 1200 });
    const list = (await saves.list()) as LocalSavedGame[];
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: "game1", tick: 1200, auto: true });
  });

  it("writes an automatic save as it is, and reads those gzipped before", async () => {
    // Compressing it held the page every minute.
    await saves.autosave("game1", GAME, META);
    expect(await backend.get("game1")).toEqual(GAME);
    expect(await saves.load("game1")).toEqual(GAME);

    const manual = (await saves.save(GAME, META)) as LocalSavedGame;
    const gzipped = await backend.get(manual.id);
    const info = (await saves.find("game1")) as LocalSavedGame;
    await backend.put(info, gzipped!);
    expect(await saves.load("game1")).toEqual(GAME);
  });

  it("keeps the last games' automatic saves, and every save of the player", async () => {
    await saves.save(GAME, META);
    for (let i = 0; i < MAX_AUTO_SAVES + 2; i++) {
      await saves.autosave(`game${i}`, GAME, META);
    }
    const list = (await saves.list()) as LocalSavedGame[];
    expect(list.filter((s) => s.auto).map((s) => s.id)).toEqual([
      "game4",
      "game3",
      "game2",
    ]);
    expect(list.filter((s) => !s.auto)).toHaveLength(1);
  });

  it("refuses one save too many, but never the automatic one", async () => {
    for (let i = 0; i < MAX_LOCAL_SAVES; i++) await saves.save(GAME, META);
    expect(await saves.save(GAME, META)).toBe("limit");
    expect(await saves.autosave("game", GAME, META)).toMatchObject({
      auto: true,
    });
  });

  it("makes a renamed automatic save the player's own", async () => {
    await saves.autosave("game", GAME, META);
    expect(await saves.rename("game", "My France")).toMatchObject({
      name: "My France",
      auto: false,
    });
    expect(await saves.load("game")).toEqual(GAME);
    expect(await saves.rename("nope", "x")).toBe("not_found");
  });

  it("tells the homepage when a save is deleted or renamed", async () => {
    const changed = vi.fn();
    window.addEventListener(LOCAL_SAVES_CHANGED_EVENT, changed);
    await saves.autosave("auto", GAME, META);
    expect(changed).not.toHaveBeenCalled();
    await saves.rename("auto", "Mine");
    expect(changed).toHaveBeenCalledTimes(1);
    await saves.remove("auto");
    expect(changed).toHaveBeenCalledTimes(2);
    window.removeEventListener(LOCAL_SAVES_CHANGED_EVENT, changed);
  });

  it("deletes a save", async () => {
    const saved = (await saves.save(GAME, META)) as LocalSavedGame;
    expect(await saves.remove(saved.id)).toBe(true);
    expect(await saves.list()).toEqual([]);
  });

  it("reports a browser that keeps nothing, rather than throwing", async () => {
    const none = new LocalSavedGames(async () => {
      throw new Error("no IndexedDB");
    });
    expect(await none.list()).toBe(false);
    expect(await none.save(GAME, META)).toBe("request_failed");
    expect(await none.autosave("x", GAME, META)).toBe("request_failed");
    expect(await none.load("x")).toBe("request_failed");
    expect(await none.find("x")).toBeUndefined();
  });
});
