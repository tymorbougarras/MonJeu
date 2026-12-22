import { GameMapType, GameType } from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import type { GameStartInfo } from "@sovnation/engine-api/Schemas";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const build = vi.hoisted(() => ({ commit: "abc" }));
vi.mock("../../src/client/ClientEnv", async (importOriginal) => {
  const mod =
    await importOriginal<typeof import("../../src/client/ClientEnv")>();
  mod.ClientEnv.gitCommit = () => build.commit;
  return mod;
});

import {
  COPY_EVERY_MS,
  copyToReturnTo,
  type GameCopy,
  ReturnPoint,
} from "../../src/client/sovnation/ReturnPoint";
import type { GameView } from "../../src/client/view/GameView";

const SNAPSHOT = new Uint8Array([1, 2, 3]);

describe("ReturnPoint", () => {
  let kept: GameCopy | undefined;
  let now: number;
  let state: {
    gameType: GameType;
    spawnPhase: boolean;
    over: boolean;
    pause: boolean | null;
    scenario: boolean;
    /** How long the engine takes to write a copy. */
    cost: number;
  };
  const snapshot = vi.fn(async () => {
    now += state.cost;
    return SNAPSHOT;
  });
  const store = {
    read: async () => kept,
    write: async (copy: GameCopy) => void (kept = copy),
    clear: async () => void (kept = undefined),
  };

  function create(): ReturnPoint {
    const game = {
      config: () => ({
        gameConfig: () => ({
          gameType: state.gameType,
          gameMap: GameMapType.World4000,
        }),
        isReplay: () => false,
      }),
      startedFromScenario: () => state.scenario,
      gameOver: () => state.over,
      inSpawnPhase: () => state.spawnPhase,
      updatesSinceLastTick: () => ({
        [GameUpdateType.GamePaused]:
          state.pause === null ? [] : [{ paused: state.pause }],
      }),
      worker: { snapshot },
    } as unknown as GameView;
    return new ReturnPoint(game, "game1", store, () => now);
  }

  /** `ms` later, one tick, and whatever it started. */
  async function tick(point: ReturnPoint, ms = COPY_EVERY_MS): Promise<void> {
    now += ms;
    point.update();
    await vi.waitFor(() => expect((point as any).copying).toBe(false));
  }

  const start = (over: Partial<GameStartInfo> = {}) =>
    ({
      gameID: "game1",
      config: { gameType: GameType.Private, gameMap: GameMapType.World4000 },
      ...over,
    }) as unknown as GameStartInfo;

  beforeEach(() => {
    kept = undefined;
    now = 0;
    build.commit = "abc";
    snapshot.mockClear();
    state = {
      gameType: GameType.Private,
      spawnPhase: false,
      over: false,
      pause: null,
      scenario: false,
      cost: 0,
    };
  });
  afterEach(() => vi.restoreAllMocks());

  it("copies a game with friends every minute, and starts from the copy", async () => {
    const point = create();
    await tick(point, COPY_EVERY_MS - 1);
    expect(kept).toBeUndefined();
    await tick(point, 1);
    expect(kept).toEqual({
      gameID: "game1",
      commit: "abc",
      snapshot: SNAPSHOT,
    });
    await tick(point, 1000);
    expect(snapshot).toHaveBeenCalledOnce();
    expect(await copyToReturnTo(start(), store)).toBe(SNAPSHOT);
  });

  it("ignores another game's copy, and one of another build", async () => {
    await tick(create());
    expect(
      await copyToReturnTo(start({ gameID: "game2" }), store),
    ).toBeUndefined();
    build.commit = "def";
    expect(await copyToReturnTo(start(), store)).toBeUndefined();
  });

  it.each([
    ["a solo game", { gameType: GameType.Singleplayer }],
    ["a scenario", { scenario: true }],
    ["the choice of a start", { spawnPhase: true }],
    ["a game already won", { over: true }],
  ])("takes none of %s", async (_, change) => {
    Object.assign(state, change);
    await tick(create());
    expect(snapshot).not.toHaveBeenCalled();
  });

  it("takes none while the host has paused the game", async () => {
    const point = create();
    state.pause = true;
    await tick(point);
    state.pause = null;
    await tick(point);
    expect(snapshot).not.toHaveBeenCalled();
    state.pause = false;
    await tick(point);
    expect(snapshot).toHaveBeenCalledOnce();
  });

  it("copies less often on a PC that takes long to write one", async () => {
    state.cost = 1000;
    const point = create();
    await tick(point);
    await tick(point);
    expect(snapshot).toHaveBeenCalledOnce();
    await tick(point, 90_000);
    expect(snapshot).toHaveBeenCalledTimes(2);
  });

  it("drops the copy, for good, once out of step with the others", async () => {
    const point = create();
    await tick(point);
    await point.forget();
    expect(kept).toBeUndefined();
    await tick(point);
    expect(kept).toBeUndefined();
  });

  it("plays it all again when the browser keeps nothing", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const broken = {
      ...store,
      read: () => Promise.reject(new Error("private window")),
    };
    expect(await copyToReturnTo(start(), broken)).toBeUndefined();
  });
});
