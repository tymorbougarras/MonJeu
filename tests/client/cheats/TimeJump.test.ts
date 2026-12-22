import type { CheatRules } from "@sovnation/engine-api/Cheats";
import type { GameStartInfo, Turn } from "@sovnation/engine-api/Schemas";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  type JumpEngine,
  type JumpPilot,
  type JumpProgress,
  TimeJump,
} from "../../../src/client/cheats/TimeJump";
import { ClientEnv } from "../../../src/client/ClientEnv";

const FROM = new Uint8Array([1, 2, 3]);
const AFTER = new Uint8Array([4, 5, 6]);

/** An engine that notes the turns it is given. */
function makeEngine(opts: { wonAfter?: number; stuck?: boolean } = {}) {
  const turns: Turn[] = [];
  const cleanup = vi.fn();
  const engine: JumpEngine = {
    initialize: async () => {},
    runQuietly: (more: Turn[]) => {
      if (opts.stuck) return new Promise<boolean>(() => {});
      turns.push(...more);
      return Promise.resolve(turns.length >= (opts.wonAfter ?? Infinity));
    },
    snapshot: async () => AFTER,
    cleanup,
  } as unknown as JumpEngine;
  return { engine, turns, cleanup };
}

function rulesSent(turns: Turn[]): { at: number; rules: CheatRules }[] {
  return turns.flatMap((t) =>
    t.intents.flatMap((i) =>
      i.type === "cheat_order" && i.order.do === "rules"
        ? [{ at: t.turnNumber, rules: i.order.rules }]
        : [],
    ),
  );
}

function jump(rules: CheatRules, engine: JumpEngine, from?: Uint8Array[]) {
  let clock = 0;
  return new TimeJump(
    {} as GameStartInfo,
    "client-a",
    rules,
    (snapshot) => {
      from?.push(snapshot);
      return engine;
    },
    () => (clock += 100),
  );
}

describe("a jump to another minute", () => {
  beforeAll(() => {
    vi.spyOn(ClientEnv, "gitCommit").mockReturnValue("DEV");
  });
  afterAll(() => void vi.restoreAllMocks());

  it("plays every tick up to the minute asked, from the game given", async () => {
    const { engine, turns, cleanup } = makeEngine();
    const from: Uint8Array[] = [];
    const seen: JumpProgress[] = [];
    const result = await jump({}, engine, from).run(
      FROM,
      300,
      330,
      "nation",
      (p) => seen.push(p),
    );
    expect(from).toEqual([FROM]);
    expect(result).toEqual({ snapshot: AFTER, seconds: 330, won: false });
    // 30 s of ten ticks, and the three that give the player's rules back.
    expect(turns).toHaveLength(303);
    expect(turns.map((t) => t.turnNumber)).toEqual(turns.map((_, i) => i));
    expect(seen.slice(-1)[0]).toMatchObject({
      share: 1,
      seconds: 330,
      leftMs: 0,
    });
    expect(seen.map((p) => p.share)).toEqual(
      seen.map((p) => p.share).sort((a, b) => a - b),
    );
    expect(cleanup).toHaveBeenCalled();
  });

  it.each<[JumpPilot, CheatRules, CheatRules]>([
    ["nation", {}, { invincible: "me", autoplay: true }],
    ["still", {}, { invincible: "me" }],
    [
      "nation",
      { gold: "me", invincible: "nations" },
      { gold: "me", invincible: "all", autoplay: true },
    ],
  ])(
    "keeps the player alive on the way (%s), then gives their rules back",
    async (pilot, mine, travelling) => {
      const { engine, turns } = makeEngine();
      await jump(mine, engine).run(FROM, 0, 20, pilot, () => {});
      expect(rulesSent(turns)).toEqual([
        { at: 0, rules: travelling },
        { at: 200, rules: mine },
      ]);
    },
  );

  it("stops where someone wins", async () => {
    const { engine } = makeEngine({ wonAfter: 120 });
    const result = await jump({}, engine).run(FROM, 0, 600, "still", () => {});
    expect(result).toMatchObject({ won: true, seconds: 12 });
  });

  it("stops at the minute reached when asked", async () => {
    const { engine } = makeEngine();
    const j = jump({}, engine);
    const result = await j.run(FROM, 0, 600, "still", (p) => {
      if (p.seconds >= 20) j.stopHere();
    });
    expect(result).toMatchObject({ won: false, seconds: 20 });
  });

  it("called off, gives nothing, even from an engine that never answers", async () => {
    const { engine, cleanup } = makeEngine({ stuck: true });
    const j = jump({}, engine);
    const result = j.run(FROM, 0, 600, "still", () => {});
    j.cancel();
    expect(await result).toBeNull();
    expect(cleanup).toHaveBeenCalled();
  });

  it("says what went wrong with the engine", async () => {
    const { engine, cleanup } = makeEngine();
    engine.initialize = async () => {
      throw new Error("no worker");
    };
    await expect(
      jump({}, engine).run(FROM, 0, 60, "still", () => {}),
    ).rejects.toThrow("no worker");
    expect(cleanup).toHaveBeenCalled();
  });
});
