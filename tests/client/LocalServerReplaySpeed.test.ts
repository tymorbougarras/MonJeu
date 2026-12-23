import { Difficulty } from "@sovnation/engine-api/game/GameTypes";
import type {
  GameStartInfo,
  Intent,
  Turn,
} from "@sovnation/engine-api/Schemas";
import { EventBus } from "@sovnation/shared/EventBus";
import type { ServerMessage } from "@sovnation/shared/WireSchemas";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/client/Auth", () => ({
  getAuthHeader: vi.fn(async () => "Bearer test-jwt"),
  getPersistentID: vi.fn(() => "123e4567-e89b-12d3-a456-426614174000"),
}));

vi.mock("../../src/client/Api", () => ({
  getApiBase: vi.fn(() => "https://api.test"),
}));

vi.mock("src/client/ClientEnv", () => ({
  ClientEnv: {
    turnIntervalMs: vi.fn(() => 100),
    gitCommit: vi.fn(() => "DEV"),
  },
}));

import {
  GameSpeedDownIntentEvent,
  GameSpeedUpIntentEvent,
  ReplaySpeedChangeEvent,
  StepTurnsEvent,
} from "../../src/client/InputHandler";
import { LocalServer } from "../../src/client/LocalServer";
import { ReplaySpeedMultiplier } from "../../src/client/utilities/ReplaySpeedMultiplier";

const CLIENT_ID = "abCD1234";

function makeGameStartInfo(): GameStartInfo {
  return {
    gameID: "gameID12",
    lobbyCreatedAt: 1000,
    config: {
      gameMap: "Africa",
      difficulty: "Medium",
      donateGold: false,
      donateTroops: false,
      gameType: "Singleplayer",
      gameMode: "Free For All",
      gameMapSize: "Normal",
      nations: "default",
      bots: 400,
      infiniteGold: false,
      infiniteTroops: false,
      instantBuild: false,
      randomSpawn: false,
    },
    players: [
      {
        clientID: CLIENT_ID,
        username: "TestUser",
        clanTag: null,
      },
    ],
  } as GameStartInfo;
}

describe("LocalServer replay speed", () => {
  let server: LocalServer;

  afterEach(() => {
    server.endGame();
    vi.useRealTimers();
  });

  it("sleeps until the next turn, and only then looks for a late one", () => {
    vi.useFakeTimers();
    server = new LocalServer(
      {
        gameID: "gameID12",
        playerName: "TestUser",
        playerClanTag: null,
        gameStartInfo: makeGameStartInfo(),
      } as any,
      false,
      new EventBus(),
    );
    let turns = 0;
    let quick = true;
    server.updateCallback(
      () => {},
      (msg: ServerMessage) => {
        if (msg.type !== "turn") return;
        turns++;
        if (quick) server.turnComplete();
      },
    );
    server.start();
    const looks = vi.spyOn(globalThis, "setTimeout");
    vi.advanceTimersByTime(1000);
    expect(turns).toBeGreaterThanOrEqual(9);
    expect(looks.mock.calls.length).toBeLessThanOrEqual(turns * 2);
    // The last turn is still being worked out: no other begins meanwhile.
    quick = false;
    vi.advanceTimersByTime(300);
    const before = turns;
    vi.advanceTimersByTime(300);
    expect(turns).toBe(before);
    server.turnComplete();
    vi.advanceTimersByTime(10);
    expect(turns).toBe(before + 1);
    server.endGame();
    vi.advanceTimersByTime(1000);
    expect(vi.getTimerCount()).toBe(0);
    looks.mockRestore();
  });

  it("keeps the pace of the game when timers go off late", () => {
    vi.useFakeTimers();
    server = new LocalServer(
      {
        gameID: "gameID12",
        playerName: "TestUser",
        playerClanTag: null,
        gameStartInfo: makeGameStartInfo(),
      } as any,
      false,
      new EventBus(),
    );
    let turns = 0;
    server.updateCallback(
      () => {},
      (msg: ServerMessage) => {
        if (msg.type !== "turn") return;
        turns++;
        server.turnComplete();
      },
    );
    const real = globalThis.setTimeout;
    const late = vi
      .spyOn(globalThis, "setTimeout")
      .mockImplementation(((go: () => void, ms: number) =>
        real(go, ms + 25)) as any);
    server.start();
    vi.advanceTimersByTime(5000);
    expect(turns).toBeGreaterThanOrEqual(49);
    expect(turns).toBeLessThanOrEqual(51);
    // Nor does it catch up on a long stop.
    vi.setSystemTime(Date.now() + 3000);
    turns = 0;
    vi.advanceTimersByTime(1000);
    expect(turns).toBeLessThanOrEqual(11);
    late.mockRestore();
  });

  it("emitting ReplaySpeedChangeEvent stretches the turn interval", () => {
    vi.useFakeTimers();
    const bus = new EventBus();
    server = new LocalServer(
      {
        gameID: "gameID12",
        playerName: "TestUser",
        playerClanTag: null,
        gameStartInfo: makeGameStartInfo(),
      } as any,
      false,
      bus,
    );
    let turns = 0;
    server.updateCallback(
      () => {},
      (msg: ServerMessage) => {
        if (msg.type === "turn") {
          turns++;
          // Ack immediately so the backlog gate never throttles pacing.
          server.turnComplete();
        }
      },
    );
    server.start();

    vi.advanceTimersByTime(1000);
    const atNormalSpeed = turns;
    // 100ms interval at the default 1x multiplier: ~10 turns a second.
    expect(atNormalSpeed).toBeGreaterThanOrEqual(4);

    bus.emit(new ReplaySpeedChangeEvent(ReplaySpeedMultiplier.slow));
    turns = 0;
    vi.advanceTimersByTime(1000);

    // The 2x interval multiplier must roughly halve the cadence.
    expect(turns).toBeGreaterThan(0);
    expect(turns).toBeLessThan(atNormalSpeed);
  });

  /** A running game that acks its turns, and the turns it sent. */
  function started(): { bus: EventBus; turns: Turn[] } {
    vi.useFakeTimers();
    const bus = new EventBus();
    const turns: Turn[] = [];
    server = new LocalServer(
      {
        gameID: "gameID12",
        playerName: "TestUser",
        playerClanTag: null,
        gameStartInfo: makeGameStartInfo(),
      } as any,
      false,
      bus,
    );
    server.updateCallback(
      () => {},
      (msg: ServerMessage) => {
        if (msg.type !== "turn") return;
        turns.push(msg.turn);
        server.turnComplete();
      },
    );
    server.start();
    return { bus, turns };
  }

  const send = (intent: Intent) => server.onMessage({ type: "intent", intent });

  it("the test panel's slow motion, and the keys back out of it", () => {
    const { bus, turns } = started();
    bus.emit(new ReplaySpeedChangeEvent(ReplaySpeedMultiplier.tenth));
    vi.advanceTimersByTime(5000);
    expect(turns.length).toBeGreaterThanOrEqual(4);
    expect(turns.length).toBeLessThanOrEqual(6);
    let speed: number | null = null;
    bus.on(ReplaySpeedChangeEvent, (e) => (speed = e.replaySpeedMultiplier));
    bus.emit(new GameSpeedDownIntentEvent());
    expect(speed).toBeNull();
    bus.emit(new GameSpeedUpIntentEvent());
    expect(speed).toBe(ReplaySpeedMultiplier.quarter);
  });

  it("a paused game goes on step by step, and by nothing else", () => {
    const { bus, turns } = started();
    bus.emit(new StepTurnsEvent(3));
    expect(turns).toHaveLength(0);
    send({ type: "toggle_pause", paused: true });
    const before = turns.length;
    bus.emit(new StepTurnsEvent(3));
    expect(turns).toHaveLength(before + 3);
    vi.advanceTimersByTime(2000);
    expect(turns).toHaveLength(before + 3);
  });

  it("a cheat acts during a pause, the player's orders wait for its end", () => {
    const { turns } = started();
    send({ type: "toggle_pause", paused: true });
    send({ type: "cancel_attack", attackID: "someone1" });
    const before = turns.length;
    send({
      type: "cheat_order",
      order: { do: "difficulty", difficulty: Difficulty.Hard },
    });
    expect(turns).toHaveLength(before + 2);
    expect(turns[before].intents.map((i) => i.type)).toEqual(["cheat_order"]);
    expect(turns[before + 1].intents).toEqual([]);
    send({ type: "toggle_pause", paused: false });
    expect(turns[turns.length - 1].intents.map((i) => i.type)).toEqual([
      "toggle_pause",
      "cancel_attack",
    ]);
  });
});
