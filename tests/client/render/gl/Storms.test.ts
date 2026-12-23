import { WorldEventKind } from "@sovnation/engine-lib/game/WorldEvents";
import { describe, expect, it } from "vitest";
import { StormsPass } from "../../../../src/client/render/gl/passes/StormsPass";
import {
  NOISE,
  noisePicture,
} from "../../../../src/client/render/gl/storms/Noise";
import {
  flashesOf,
  gone,
  placeOf,
  type Storm,
  stormOf,
  strengthOf,
  wayOf,
} from "../../../../src/client/render/gl/storms/Storms";

const HURRICANE: Storm = {
  id: 4,
  kind: "hurricane",
  x: 1000,
  y: 700,
  toX: 900,
  toY: 640,
  radius: 55,
  turn: 1,
  announced: 600,
  strikes: 605,
  over: 695,
};
const DAY = { sun: { mode: "off" }, ambient: 1, night: 0.42 } as const;
const ALL = { minX: 0, minY: 0, maxX: 4120, maxY: 2060 };
const camera = new Float32Array(9);

/** A context that draws nothing and counts what it is asked. */
function fakeGl() {
  const calls: Record<string, number> = {};
  const gl = new Proxy({} as Record<string, unknown>, {
    get(_, name: string) {
      if (name === name.toUpperCase()) return name;
      return () => {
        calls[name] = (calls[name] ?? 0) + 1;
        return /^get.*Parameter$/.test(name) ? true : {};
      };
    },
  });
  return { gl: gl as unknown as WebGL2RenderingContext, calls };
}

describe("a storm", () => {
  it("gathers in one place, then goes from one to the other", () => {
    expect(placeOf(HURRICANE, 601)).toEqual({ x: 1000, y: 700 });
    expect(placeOf(HURRICANE, 650)).toEqual({ x: 950, y: 670 });
    expect(placeOf(HURRICANE, 699)).toEqual({ x: 900, y: 640 });
  });

  it("comes and goes little by little, and is whole when it hurts", () => {
    expect(strengthOf(HURRICANE, 599)).toBe(0);
    expect(strengthOf(HURRICANE, 602.5)).toBeCloseTo(0.5);
    expect(strengthOf(HURRICANE, 605)).toBe(1);
    expect(strengthOf(HURRICANE, 695)).toBe(1);
    expect(strengthOf(HURRICANE, 697)).toBeCloseTo(0.5);
    expect(gone(HURRICANE, 698)).toBe(false);
    expect(gone(HURRICANE, 699)).toBe(true);
  });

  it("knows its way, even when it stays", () => {
    const [x, y] = wayOf(HURRICANE);
    expect(Math.hypot(x, y)).toBeCloseTo(1);
    expect(x).toBeLessThan(0);
    const still = { ...HURRICANE, toX: 1000, toY: 700 };
    expect(Math.hypot(...wayOf(still))).toBeCloseTo(1, 1);
  });

  it("flashes the same whichever way the seconds are cut", () => {
    const whole = flashesOf(HURRICANE, 605, 665);
    const cut = Array.from({ length: 60 }, (_, i) =>
      flashesOf(HURRICANE, 605 + i, 606 + i),
    ).flat();
    expect(whole.length).toBeGreaterThan(5);
    expect(cut).toEqual(whole);
    for (const f of whole) {
      const at = placeOf(HURRICANE, f.second);
      expect(Math.hypot(f.x - at.x, f.y - at.y)).toBeLessThan(55);
    }
    expect(flashesOf({ ...HURRICANE, kind: "sand" }, 605, 665)).toEqual([]);
  });

  it("strikes in the bank of a storm at sea, ahead of its rain", () => {
    for (const turn of [1, -1] as const) {
      const sea: Storm = { ...HURRICANE, kind: "sea", radius: 70, turn };
      const [wx, wy] = wayOf(sea);
      const all = flashesOf(sea, 605, 690);
      expect(all.length).toBeGreaterThan(15);
      for (const f of all) {
        const at = placeOf(sea, f.second);
        const ahead = ((f.x - at.x) * wx + (f.y - at.y) * wy) / 70;
        expect(ahead).toBeGreaterThan(0.1);
        expect(ahead).toBeLessThan(0.9);
      }
    }
  });

  it("is one of the world's events", () => {
    expect(stormOf(WorldEventKind.Hurricane)).toBe("hurricane");
    expect(stormOf(WorldEventKind.SeaIce)).toBe("cold");
    expect(stormOf(WorldEventKind.Pirates)).toBeNull();
  });
});

describe("StormsPass", () => {
  const drawn = (
    change: (pass: StormsPass) => void,
    view = ALL,
    second = 640,
  ) => {
    const { gl, calls } = fakeGl();
    const pass = new StormsPass(gl, 4120, 2060, {} as WebGLTexture);
    change(pass);
    pass.draw(camera, 2, view, second, DAY);
    return calls.drawArrays ?? 0;
  };

  it("draws what is in view and still about", () => {
    expect(drawn((p) => p.set([HURRICANE]))).toBe(1);
    expect(drawn((p) => p.set([]))).toBe(0);
    expect(drawn((p) => p.set([HURRICANE]), { ...ALL, minX: 1200 })).toBe(0);
    expect(drawn((p) => p.set([HURRICANE]), ALL, 700)).toBe(0);
  });

  it("is still seen with the motions off, as at the lowest quality", () => {
    expect(
      drawn((p) => {
        p.set([HURRICANE]);
        p.setLively(false);
      }),
    ).toBe(1);
  });

  it("does not flash with the motions off, nor catch up after a pause", () => {
    const { gl } = fakeGl();
    const pass = new StormsPass(gl, 4120, 2060, {} as WebGLTexture);
    pass.set([HURRICANE]);
    pass.flashes(606);
    expect(pass.flashes(690).length).toBeLessThan(2);
    pass.setLively(false);
    expect(pass.flashes(694)).toEqual([]);
  });
});

describe("the noise of the storms", () => {
  it("has no seam", () => {
    const picture = noisePicture();
    const at = (x: number, y: number, c: number) =>
      picture[(((y + NOISE) % NOISE) * NOISE + ((x + NOISE) % NOISE)) * 4 + c];
    // Across the edge, the soft clouds change no faster than inside.
    const step = (x: number) =>
      Math.max(
        ...Array.from({ length: NOISE }, (_, y) =>
          Math.abs(at(x, y, 0) - at(x - 1, y, 0)),
        ),
      );
    const inside = Math.max(...[20, 50, 80, 110].map(step));
    expect(step(0)).toBeLessThanOrEqual(inside * 1.6);
  });
});
