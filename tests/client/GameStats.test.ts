import { beforeEach, describe, expect, it } from "vitest";
import { GameStats, type StatsSource } from "../../src/client/GameStats";

let stats: GameStats;
let gpuMs: number | null;
let unlocked: boolean;
const source: StatsSource = {
  quality: () => "medium",
  unlocked: () => unlocked,
  gpuMs: () => gpuMs,
};

/**
 * `seconds` of a game on a screen of `hz`, the map drawn one time in `every`
 * for `drawMs` each, a tick every `tickMs` for `tickWork`. Returns its end.
 */
function play(
  hz: number,
  every: number,
  seconds = 4,
  { drawMs = 2, tickMs = 100, tickWork = 10, from = 0 } = {},
): number {
  let now = from;
  let nextTick = from;
  for (let i = 0; i < hz * seconds; i++) {
    now = from + (i * 1000) / hz;
    stats.screen(now);
    if (i % every === 0) stats.drawn(now, drawMs);
    if (now >= nextTick) {
      nextTick += tickMs;
      stats.tick(now);
      stats.worked(now, tickWork);
    }
  }
  return now;
}

describe("GameStats", () => {
  beforeEach(() => {
    stats = new GameStats();
    gpuMs = null;
    unlocked = false;
    stats.play(source);
    stats.watch(true);
  });

  it("counts the frames of the map, not those of the screen", () => {
    const now = stats.read(play(120, 2))!;
    expect(now.fps).toBe(60);
    expect(now.screenFps).toBe(120);
    expect(now.quality).toBe("medium");
  });

  it("tells the slowest moments", () => {
    let at = play(60, 1);
    // A second at 20 frames, then smooth again.
    at = play(20, 1, 1, { from: at + 50 });
    at = play(60, 1, 3, { from: at + 50 });
    const now = stats.read(at)!;
    expect(now.fps).toBe(60);
    expect(now.lowFps).toBe(20);
  });

  it("makes nothing of one late frame", () => {
    const at = play(60, 1);
    expect(stats.read(play(60, 1, 4, { from: at + 50 }))!.lowFps).toBe(60);
  });

  it("doesn't take a slow PC's pace for the screen's", () => {
    let at = play(15, 1);
    expect(stats.read(at)!.screenFps).toBeNull();
    at = play(120, 2, 2, { from: at + 66 });
    expect(stats.read(at)!.screenFps).toBe(120);
    at = play(30, 1, 2, { from: at + 33 });
    expect(stats.read(at)!.screenFps).toBe(120);
  });

  it("only knows a lower limit without the graphics card's time", () => {
    expect(stats.read(play(120, 2))!.possible).toEqual({
      fps: 60,
      atLeast: true,
    });
  });

  it("works out what a PC held back could draw", () => {
    gpuMs = 4;
    // A tenth of the time goes to the ticks: 900 ms for frames of 2 ms.
    const now = play(120, 2);
    expect(stats.read(now)!.possible).toEqual({ fps: 250, atLeast: false });
    gpuMs = 1;
    expect(stats.read(now)!.possible.fps).toBe(450);
  });

  it("says a PC at its limit does all it can", () => {
    gpuMs = 4;
    unlocked = true;
    expect(stats.read(play(120, 2))!.possible).toEqual({
      fps: 60,
      atLeast: false,
    });
  });

  it("gives the game's real speed, and none when it is paused", () => {
    expect(stats.read(play(60, 1))!.speed).toBeCloseTo(1, 1);
    stats.play(source);
    const at = play(60, 1, 4, { tickMs: 50 });
    expect(stats.read(at)!.speed).toBeCloseTo(2, 1);
    expect(
      stats.read(play(60, 1, 2, { from: at + 16, tickMs: 1e9 }))!.speed,
    ).toBe(0);
  });

  it("forgets what came before the tab was hidden", () => {
    const at = play(60, 1);
    stats.screen(at + 30_000);
    expect(stats.read(at + 30_000)).toBeNull();
    expect(stats.read(play(60, 1, 1, { from: at + 30_016 }))!.lowFps).toBe(60);
  });

  it("counts nothing while nobody looks or no game runs", () => {
    stats.watch(false);
    expect(stats.read(play(60, 1))).toBeNull();
    stats.watch(true);
    stats.play(null);
    expect(stats.read(play(60, 1))).toBeNull();
  });
});
