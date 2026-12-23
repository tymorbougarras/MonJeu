import { afterEach, describe, expect, it, vi } from "vitest";
import { TickSteps } from "../../src/client/TickSteps";

describe("TickSteps", () => {
  const make = () => {
    const done: string[] = [];
    const steps = new TickSteps();
    const tick = (n: number) =>
      steps.plan([
        ["map", () => void done.push(`map ${n}`)],
        ["panels", () => void done.push(`panels ${n}`)],
      ]);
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
    steps.plan([
      [
        "map",
        () => {
          throw new Error("no map");
        },
      ],
      ["panels", () => void shown++],
    ]);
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
          steps.plan(
            Array.from({ length: parts }, (_, i) => [`${i}`, () => void n++]),
          );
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

    it("doesn't load the frames that follow a few late ones", () => {
      vi.useFakeTimers({ toFake: ["performance"] });
      const steps = new TickSteps();
      let n = 0;
      const tick = (frames: number, frameMs: number) => {
        steps.plan(
          Array.from({ length: 6 }, (_, i) => [`${i}`, () => void n++]),
        );
        return Array.from({ length: frames }, () => {
          n = 0;
          steps.next();
          vi.advanceTimersByTime(frameMs);
          return n;
        });
      };
      for (let i = 0; i < 10; i++) tick(6, 17);
      for (let i = 0; i < 3; i++) tick(2, 51);
      expect(tick(6, 17)).toEqual([1, 1, 1, 1, 1, 1]);
    });

    it("leaves alone the frame that already waits for the tick itself", () => {
      vi.useFakeTimers({ toFake: ["performance"] });
      const steps = new TickSteps();
      let done = "";
      const tick = (updateMs: number) => {
        done = "";
        const since = performance.now();
        vi.advanceTimersByTime(updateMs);
        steps.plan(
          ["a", "b", "c"].map((name) => [
            name,
            () => {
              done += name;
              vi.advanceTimersByTime(4);
            },
          ]),
          since,
        );
        for (let i = 0; i < 5; i++) {
          const from = performance.now();
          steps.next();
          done += " ";
          vi.advanceTimersByTime(Math.max(0, 20 - performance.now() + from));
        }
      };
      for (let i = 0; i < 8; i++) tick(0);
      expect(done.startsWith("a")).toBe(true);
      tick(12);
      expect(done.startsWith(" a")).toBe(true);
      expect(done.split(" ").join("")).toBe("abc");
    });

    it("shares the work out by what each part takes", () => {
      vi.useFakeTimers({ toFake: ["performance"] });
      const steps = new TickSteps();
      const last: string[][] = [];
      // One part takes as long as the four others.
      const part = (name: string, ms: number) =>
        [
          name,
          () => {
            vi.advanceTimersByTime(ms);
            last[last.length - 1].push(name);
          },
        ] as const;
      for (let tick = 0; tick < 30; tick++) {
        last.length = 0;
        steps.plan([
          part("a", 2),
          part("b", 2),
          part("long", 8),
          part("c", 2),
          part("d", 2),
        ]);
        for (let frame = 0; frame < 4; frame++) {
          const from = performance.now();
          last.push([]);
          steps.next();
          vi.advanceTimersByTime(Math.max(0, 30 - (performance.now() - from)));
        }
      }
      expect(last).toEqual([["a", "b"], ["long"], ["c"], ["d"]]);
    });
  });
});
