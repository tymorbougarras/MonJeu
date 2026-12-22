import { afterEach, describe, expect, it, vi } from "vitest";
import { TickSteps } from "../../src/client/TickSteps";

describe("TickSteps", () => {
  const make = () => {
    const done: string[] = [];
    const steps = new TickSteps();
    const tick = (n: number) =>
      steps.plan(
        () => void done.push(`map ${n}`),
        () => void done.push(`panels ${n}`),
      );
    return { steps, done, tick };
  };

  it("does one part after each frame, in order", () => {
    const { steps, done, tick } = make();
    tick(1);
    expect(done).toEqual([]);
    steps.next();
    expect(done).toEqual(["map 1"]);
    steps.next();
    steps.next();
    expect(done).toEqual(["map 1", "panels 1"]);
  });

  it("ends a tick before the next one, whatever the frames do", () => {
    const { steps, done, tick } = make();
    tick(1);
    steps.next();
    tick(2);
    expect(done).toEqual(["map 1", "panels 1"]);
    tick(3);
    expect(done).toEqual(["map 1", "panels 1", "map 2", "panels 2"]);
  });

  it("doesn't do a part twice when it fails", () => {
    const steps = new TickSteps();
    let shown = 0;
    steps.plan(
      () => {
        throw new Error("no map");
      },
      () => void shown++,
    );
    expect(() => steps.next()).toThrow("no map");
    steps.finish();
    expect(shown).toBe(1);
  });

  it("forgets what is left once the game stops", () => {
    const { steps, done, tick } = make();
    tick(1);
    steps.clear();
    steps.finish();
    expect(done).toEqual([]);
  });

  describe("with a clock", () => {
    afterEach(() => vi.useRealTimers());

    /** Parts done after each frame of a whole tick, once the pace is known. */
    const partsAFrame = (frameMs: number, tickMs: number, parts: number) => {
      vi.useFakeTimers({ toFake: ["performance"] });
      const steps = new TickSteps();
      let last: number[] = [];
      let done: number[] = [];
      let n = 0;
      for (let t = 0; t < 6000; t += frameMs) {
        vi.advanceTimersByTime(frameMs);
        if (t % tickMs < frameMs) {
          last = done;
          done = [];
          steps.plan(...Array.from({ length: parts }, () => () => void n++));
        }
        n = 0;
        steps.next();
        done.push(n);
      }
      return last;
    };

    it("does one at a time while frames are many", () => {
      expect(Math.max(...partsAFrame(10, 100, 5))).toBe(1);
    });

    it("does several when few frames come before the next tick", () => {
      const done = partsAFrame(33, 99, 5);
      expect(done.reduce((sum, n) => sum + n, 0)).toBe(5);
      expect(Math.max(...done)).toBe(2);
    });
  });
});
