import { describe, expect, it } from "vitest";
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
});
