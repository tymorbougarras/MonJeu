import { describe, expect, it } from "vitest";
import { FramePacer } from "../../src/client/FramePacer";

/** Frames drawn in a second on a screen of this rate, and their gaps. */
function second(hz: number) {
  const pacer = new FramePacer();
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
});
