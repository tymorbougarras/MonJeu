import { describe, expect, it } from "vitest";
import {
  fasterUnlocked,
  FramePacer,
  pacedFps,
} from "../../src/client/FramePacer";

/** Frames drawn in a second on a screen of this rate, and their gaps. */
function second(hz: number, unlocked = false) {
  const pacer = new FramePacer(() => unlocked);
  const drawn: number[] = [];
  for (let i = 0; i < hz; i++) {
    // Animation frame times come rounded to a tenth of a millisecond.
    const at = Math.round((i * 10_000) / hz) / 10;
    if (pacer.due(at)) drawn.push(i);
  }
  return {
    count: drawn.length,
    gaps: new Set(drawn.slice(1).map((at, i) => at - drawn[i])),
  };
}

describe("FramePacer", () => {
  it.each([30, 50, 60, 75, 100])("draws every frame at %i Hz", (hz) => {
    expect(second(hz).count).toBe(hz);
  });

  it.each([
    [120, 2],
    [144, 2],
    [165, 2],
    [240, 3],
  ])("draws evenly at %i Hz, one frame in %i", (hz, gap) => {
    const { count, gaps } = second(hz);
    expect([...gaps]).toEqual([gap]);
    expect(count).toBe(Math.ceil(hz / gap));
  });

  it.each([60, 120, 144, 240])("draws every frame at %i Hz unlocked", (hz) => {
    expect(second(hz, true).count).toBe(hz);
  });

  it("follows the setting during the game", () => {
    let unlocked = false;
    const pacer = new FramePacer(() => unlocked);
    expect(pacer.due(0)).toBe(true);
    expect(pacer.due(8)).toBe(false);
    unlocked = true;
    expect(pacer.due(9)).toBe(true);
  });

  it.each([30, 60, 75, 100, 120, 144, 165, 240])(
    "says how many frames it lets through at %i Hz",
    (hz) => {
      expect(Math.ceil(pacedFps(hz, false))).toBe(second(hz).count);
      expect(pacedFps(hz, true)).toBe(hz);
      expect(fasterUnlocked(hz)).toBe(second(hz).count < hz);
    },
  );
});
