import { describe, expect, it } from "vitest";
import { auroras } from "../../../../src/client/render/gl/sky/Auroras";
import {
  snows,
  thunder,
  wetness,
} from "../../../../src/client/render/gl/sky/Climate";
import {
  cloudShapes,
  framesOf,
  SHAPE_H,
  SHAPE_W,
  SHAPES,
} from "../../../../src/client/render/gl/sky/CloudShapes";
import {
  type Shower,
  skyInView,
  Weather,
} from "../../../../src/client/render/gl/sky/Weather";
import { YEAR } from "../../../../src/client/render/gl/utils/Season";

const W = 4120;
const H = 2060;
const JANUARY = 0;
const JULY = 0.54;
/** Seconds of the game at which its first year ends: a January. */
const NEW_YEAR = YEAR * 0.69;
const latOf = (y: number) => 90.3 - (y / H) * 175.5;

describe("the climate", () => {
  it("leaves the deserts dry and follows the monsoon", () => {
    expect(wetness(22, 8, JULY)).toBeLessThan(0.1);
    expect(wetness(-23, -70, JANUARY)).toBeLessThan(0.1);
    const india = { july: wetness(21, 80, JULY), january: wetness(21, 80, 0) };
    expect(india.july).toBeGreaterThan(0.6);
    expect(india.january).toBeLessThan(0.3);
    // Tunis has its rain in winter.
    expect(wetness(37, 10, JANUARY)).toBeGreaterThan(wetness(37, 10, JULY) * 3);
  });

  it("snows in the winter of each half, never near the equator", () => {
    expect(snows(60, JANUARY)).toBe(true);
    expect(snows(60, JULY)).toBe(false);
    expect(snows(-55, JULY)).toBe(true);
    expect(snows(5, JANUARY)).toBe(false);
    expect(snows(5, JULY)).toBe(false);
  });

  it("thunders in summer more than in winter", () => {
    expect(thunder(45, JULY)).toBeGreaterThan(thunder(45, JANUARY) * 2);
  });
});

describe("the weather", () => {
  const weather = new Weather(W, H);

  it("is the same for everyone at the same second", () => {
    expect(weather.at(1234)).toEqual(new Weather(W, H).at(1234));
    expect(weather.clouds(77)).toEqual(new Weather(W, H).clouds(77));
  });

  it("gathers, drifts and thins out, and never jumps", () => {
    let before = new Map<number, Shower>();
    for (let t = 300; t < 900; t++) {
      const now = new Map(weather.at(t).map((s) => [s.key, s]));
      for (const [key, s] of now) {
        const last = before.get(key);
        if (last === undefined) {
          if (t > 300) expect(s.strength).toBeLessThan(0.1);
          continue;
        }
        expect(Math.hypot(s.x - last.x, s.y - last.y)).toBeLessThan(2);
        expect(Math.abs(s.strength - last.strength)).toBeLessThan(0.1);
        expect(s.kind).toBe(last.kind);
      }
      for (const [key, s] of before) {
        if (!now.has(key)) expect(s.strength).toBeLessThan(0.1);
      }
      before = now;
    }
  });

  it("always leaves most of the Earth clear, but never all of it", () => {
    for (let t = 0; t < 7200; t += 60) {
      const showers = weather.at(t);
      expect(showers.length).toBeGreaterThan(3);
      const covered = showers.reduce((sum, s) => sum + 4 * s.wide * s.tall, 0);
      expect(covered / (W * H)).toBeLessThan(0.07);
    }
  });

  it("snows only where it is winter", () => {
    for (let t = 0; t < 7200; t += 30) {
      for (const s of weather.at(t)) {
        if (s.kind === "snow") expect(Math.abs(latOf(s.y))).toBeGreaterThan(35);
      }
    }
  });

  it("strikes each flash once however the frames fall, and rarely", () => {
    const storm: Shower = {
      key: 5,
      kind: "storm",
      x: 1000,
      y: 1000,
      wide: 60,
      tall: 40,
      shape: 0,
      mirrored: false,
      strength: 1,
    };
    const whole = weather.strikes([storm], 0, 600);
    const pieces = [];
    for (let t = 0; t < 600; t += 0.25) {
      pieces.push(...weather.strikes([storm], t, t + 0.25));
    }
    expect(pieces).toEqual(whole);
    expect(whole.length).toBeGreaterThan(20);
    expect(whole.length).toBeLessThan(600 / 7);
    for (const s of whole) {
      expect(Math.abs(s.x - storm.x)).toBeLessThan(storm.wide);
      expect(Math.abs(s.y - storm.y)).toBeLessThan(storm.tall);
      expect(s.power).toBeGreaterThan(0);
      expect(s.power).toBeLessThanOrEqual(1);
    }
    expect(weather.strikes([{ ...storm, kind: "rain" }], 0, 600)).toEqual([]);
  });
});

describe("skyInView", () => {
  const view = { minX: 0, minY: 0, maxX: 300, maxY: 200 };
  const rain: Shower = {
    key: 1,
    kind: "rain",
    x: 240,
    y: 100,
    wide: 60,
    tall: 40,
    shape: 0,
    mirrored: false,
    strength: 1,
  };

  it("says how much falls on the screen and on which side", () => {
    const sky = skyInView([rain], view);
    expect(sky.rain).toBeGreaterThan(0.1);
    expect(sky.rain).toBeLessThan(0.3);
    expect(sky.snow).toBe(0);
    expect(sky.storm).toBe(0);
    expect(sky.lean).toBeCloseTo(0.6);
    expect(skyInView([{ ...rain, strength: 0.5 }], view).rain).toBeCloseTo(
      sky.rain / 2,
    );
  });

  it("hears nothing of what is out of view, and never more than all", () => {
    expect(skyInView([{ ...rain, x: 900 }], view).rain).toBe(0);
    const flood = { ...rain, x: 150, wide: 900, tall: 600 };
    expect(skyInView([flood, flood], view).rain).toBe(1);
  });
});

describe("the outlines", () => {
  it("never touch the edge of their frame, nor leave it", () => {
    const shapes = cloudShapes();
    const frames = framesOf(shapes);
    expect(frames).toHaveLength(SHAPES);
    frames.forEach(([left, top, right, bottom], n) => {
      expect(right - left).toBeGreaterThan(0.4);
      expect(bottom - top).toBeGreaterThan(0.3);
      for (let y = 0; y < SHAPE_H; y++) {
        for (let x = 0; x < SHAPE_W; x++) {
          if (shapes[(n * SHAPE_H + y) * SHAPE_W + x] === 0) continue;
          expect(x > 0 && x < SHAPE_W - 1 && y > 0 && y < SHAPE_H - 1).toBe(
            true,
          );
          if (
            x / SHAPE_W < left ||
            (x + 1) / SHAPE_W > right ||
            y / SHAPE_H < top ||
            (y + 1) / SHAPE_H > bottom
          ) {
            throw new Error(`outline ${n} leaves its frame at ${x}, ${y}`);
          }
        }
      }
    });
  });
});

describe("auroras", () => {
  const dark = { sun: { mode: "night" }, ambient: 0.42, night: 0.42 } as const;
  const bright = { sun: { mode: "off" }, ambient: 1, night: 0.42 } as const;
  const seen = (from: number, to: number) => {
    const all = [];
    for (let t = from; t < to; t += 5) all.push(...auroras(t, dark, W, H));
    return all;
  };

  it("stand over the winter's pole, and over none in between", () => {
    const winter = seen(NEW_YEAR - 60, NEW_YEAR + 60);
    expect(winter.length).toBeGreaterThan(0);
    for (const a of winter) expect(latOf(a.y)).toBeGreaterThan(60);
    const summer = seen(NEW_YEAR + YEAR / 2 - 60, NEW_YEAR + YEAR / 2 + 60);
    expect(summer.length).toBeGreaterThan(0);
    for (const a of summer) expect(latOf(a.y)).toBeLessThan(-50);
    expect(
      seen(NEW_YEAR + YEAR * 0.25 - 20, NEW_YEAR + YEAR * 0.25 + 20),
    ).toEqual([]);
  });

  it("are for the night only", () => {
    for (let t = 0; t < 2400; t += 10) {
      expect(auroras(t, bright, W, H)).toEqual([]);
    }
  });
});
