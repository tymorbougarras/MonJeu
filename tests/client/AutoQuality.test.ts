import { describe, expect, it } from "vitest";
import { AutoQuality } from "../../src/client/AutoQuality";

const LOWEST = 2;

/** Plays `seconds` at the rate `fpsAt` gives for each level. */
function play(
  auto: AutoQuality,
  clock: { ms: number },
  seconds: number,
  fpsAt: (level: number) => number,
): number[] {
  const levels: number[] = [];
  const end = clock.ms + seconds * 1000;
  while (clock.ms < end) {
    clock.ms += 1000 / fpsAt(auto.level);
    if (auto.frame(clock.ms)) levels.push(auto.level);
  }
  return levels;
}

function start(level = 0) {
  const clock = { ms: 5000 };
  return { clock, auto: new AutoQuality(level, LOWEST, clock.ms) };
}

describe("AutoQuality", () => {
  it("leaves a PC that keeps up alone", () => {
    const { auto, clock } = start();
    expect(play(auto, clock, 1200, () => 60)).toEqual([]);
  });

  it("stops at the first level that is fluid", () => {
    const { auto, clock } = start();
    expect(play(auto, clock, 40, (level) => [30, 47, 58][level])).toEqual([1]);
  });

  it("goes straight to the lowest when the game crawls", () => {
    const { auto, clock } = start();
    expect(play(auto, clock, 20, (level) => [9, 16, 31][level])).toEqual([2]);
  });

  it("gives the picture back when drawing less brings nothing", () => {
    const { auto, clock } = start();
    // A browser held at 30 frames per second.
    const levels = play(auto, clock, 30 * 60, () => 30);
    expect(levels.slice(0, 2)).toEqual([1, 0]);
    expect(auto.level).toBe(0);
    // Tries again now and then only.
    expect(levels.length).toBeLessThanOrEqual(8);
  });

  it("doesn't judge a passing freeze, nor a hidden tab", () => {
    const { auto, clock } = start();
    play(auto, clock, 20, () => 60);
    for (let i = 0; i < 10; i++) {
      clock.ms += 300;
      expect(auto.frame(clock.ms)).toBe(false);
      play(auto, clock, 6, () => 60);
      clock.ms += 60_000;
      expect(auto.frame(clock.ms)).toBe(false);
      play(auto, clock, 6, () => 60);
    }
    expect(auto.level).toBe(0);
  });

  it("climbs back after a while, and waits longer when that fails", () => {
    const { auto, clock } = start(1);
    expect(play(auto, clock, 60, () => 60)).toEqual([]);
    expect(play(auto, clock, 30, () => 60)).toEqual([0]);

    const weak = start(1);
    const fps = (level: number) => [30, 60, 60][level];
    expect(play(weak.auto, weak.clock, 90, fps)).toEqual([0, 1]);
    expect(play(weak.auto, weak.clock, 200, fps)).toEqual([]);
    expect(play(weak.auto, weak.clock, 60, fps)).toEqual([0, 1]);
  });
});
