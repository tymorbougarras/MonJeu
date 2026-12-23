import type { Plate } from "src/client/render/gl/passes/name-pass";
import type { Building } from "src/client/render/gl/study/PinLayout";
import { StudyMarks } from "src/client/render/gl/study/StudyMarks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const building = (slot: number, of: Partial<Building> = {}): Building => ({
  ...{ slot, x: 40 + slot * 60, y: 50, owner: 1, kind: 0, stage: 1, state: 0 },
  ...of,
});
const plate = (owner: number, x: number): Plate => ({
  ...{ owner, x, y: 200, line: 10, size: 9, halfTroops: 10 },
  ...{ left: x - 20, right: x + 20, bottom: 215 },
});

describe("the marks of the study view", () => {
  let now = 0;
  beforeEach(() => {
    now = 10_000;
    vi.spyOn(performance, "now").mockImplementation(() => now);
  });
  afterEach(() => vi.restoreAllMocks());

  /** The first number of what each call wrote, a frame at a time. */
  function screen(all: Building[]) {
    const written: number[][] = [];
    const drawn: number[] = [];
    const gl: any = new Proxy(
      {
        bufferSubData: (...a: any[]) =>
          written.push([...(a[2] as Float32Array).subarray(0, a[4])]),
        drawArraysInstanced: (...a: number[]) => drawn.push(a[3]),
        getShaderPrecisionFormat: () => ({ precision: 23 }),
      },
      { get: (own: any, key) => own[key] ?? (() => ({})) },
    );
    const marks = new StudyMarks(
      ...([gl, {}, () => ({}), () => 1] as unknown as ConstructorParameters<
        typeof StudyMarks
      >),
    );
    const source = {
      buildings: vi.fn(() => all.map((b) => ({ ...b }))),
      sum: () =>
        all.reduce((s, b) => s * 31 + b.owner * 8 + Math.floor(b.state), 7),
      stateAt: (slot: number) => all[slot].state,
    };
    const frame = (
      after = 16,
      looked = 0,
      looking = 0,
      names = [plate(1, 90)],
    ) => {
      now += after;
      written.length = 0;
      drawn.length = 0;
      marks.draw(
        ...([
          new Float32Array(9),
          { zoom: 4, mine: 1, looked, looking },
        ] as const),
        ...([source, () => names] as const),
      );
      // Pins have a point (their last number is 0), lines have not.
      return {
        pins: written.filter((w) => w[11] === 0).length,
        lines: written.filter((w) => w[11] > 0).length,
        drawn: [...drawn],
      };
    };
    return { frame, source };
  }

  it("writes the pins once, not at every frame", () => {
    const { frame, source } = screen([building(0), building(1), building(2)]);
    expect(frame().pins).toBe(1);
    for (let i = 0; i < 200; i++) expect(frame().pins).toBe(0);
    expect(source.buildings).toHaveBeenCalledTimes(1);
    expect(frame().drawn[0]).toBe(3);
  });

  it("puts the country looked at over the others, and fades without writing", () => {
    const all = [building(0), building(1, { owner: 2 })];
    const { frame } = screen(all);
    frame();
    expect(frame(16, 2, 0.1).pins).toBe(1);
    for (const far of [0.4, 0.8, 1]) expect(frame(16, 2, far).pins).toBe(0);
  });

  it("lays them out again when a building changes hands or a name moves", () => {
    const all = [building(0), building(1)];
    const { frame, source } = screen(all);
    frame();
    all[1].owner = 2;
    expect(frame().pins).toBe(0);
    expect(frame(1100).pins).toBe(1);
    expect(source.buildings).toHaveBeenCalledTimes(2);
    // A pixel is nothing, a hundred are something.
    frame(1100, 0, 0, [plate(1, 90.2)]);
    expect(source.buildings).toHaveBeenCalledTimes(2);
    frame(1100, 0, 0, [plate(1, 120)]);
    expect(source.buildings).toHaveBeenCalledTimes(3);
  });

  it("follows a reload without laying anything out", () => {
    const all = [building(0, { state: 4.1 }), building(1)];
    const { frame, source } = screen(all);
    frame();
    all[0].state = 4.6;
    expect(frame(1100).pins).toBe(1);
    expect(frame(1100).pins).toBe(0);
    expect(source.buildings).toHaveBeenCalledTimes(1);
  });
});
