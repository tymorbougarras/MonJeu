import { YEAR_TICKS } from "@sovnation/engine-lib/game/Seasons";
import { describe, expect, it } from "vitest";
import { auroras } from "../../../../src/client/render/gl/sky/Auroras";
import {
  Cold,
  thunder,
  wetness,
  yearOf,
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

const W = 4120;
const H = 2060;
const JANUARY = 0;
const JULY = 0.54;
/** Seconds of the game at which its first year ends: a January. */
const YEAR = YEAR_TICKS / 10;
const NEW_YEAR = YEAR * 0.69;
const CALENDAR = { seasons: true, shift: 0 };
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

  it("snows where the engine's winter is, never near the equator", () => {
    const cold = new Cold(W, H);
    const at = (lat: number, lon: number, second: number) =>
      cold.snows(
        ((lon + 169.6) / 362.7) * W,
        ((90.3 - lat) / 175.5) * H,
        second,
        CALENDAR,
      );
    const july = NEW_YEAR + YEAR / 2;
    expect(at(60, 90, NEW_YEAR)).toBe(true);
    expect(at(60, 90, july)).toBe(false);
    expect(at(5, 20, NEW_YEAR)).toBe(false);
    expect(at(5, 20, july)).toBe(false);
    // Off the map there is no climate.
    expect(cold.snows(-40, 100, NEW_YEAR, CALENDAR)).toBe(false);
  });

  it("follows the calendar of the test panel, and stops without seasons", () => {
    const cold = new Cold(W, H);
    const siberia = [((90 + 169.6) / 362.7) * W, (30.3 / 175.5) * H] as const;
    const winter = { seasons: true, shift: NEW_YEAR * 10 };
    expect(cold.snows(...siberia, 0, CALENDAR)).toBe(false);
    expect(cold.snows(...siberia, 0, winter)).toBe(true);
    const off = { seasons: false, shift: 0 };
    expect(cold.snows(...siberia, NEW_YEAR, off)).toBe(false);
    expect(yearOf(0, off)).toBe(yearOf(NEW_YEAR, off));
  });

  it("thunders in summer more than in winter", () => {
    expect(thunder(45, JULY)).toBeGreaterThan(thunder(45, JANUARY) * 2);
  });
});

describe("the weather", () => {
  const weather = new Weather(W, H);

  it("is the same for everyone at the same second", () => {
    expect(weather.at(1234, CALENDAR)).toEqual(
      new Weather(W, H).at(1234, CALENDAR),
    );
    expect(weather.clouds(77)).toEqual(new Weather(W, H).clouds(77));
  });

  it("gathers, drifts and thins out, and never jumps", () => {
    let before = new Map<number, Shower>();
    for (let t = 300; t < 900; t++) {
      const now = new Map(weather.at(t, CALENDAR).map((s) => [s.key, s]));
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
      const showers = weather.at(t, CALENDAR);
      expect(showers.length).toBeGreaterThan(3);
      const covered = showers.reduce((sum, s) => sum + 4 * s.wide * s.tall, 0);
      expect(covered / (W * H)).toBeLessThan(0.07);
    }
  });

  it("has snow in the winters, far from the equator", () => {
    let flurries = 0;
    for (let t = 0; t < 7200; t += 30) {
      for (const s of weather.at(t, CALENDAR)) {
        if (s.kind !== "snow") continue;
        flurries++;
        expect(Math.abs(latOf(s.y))).toBeGreaterThan(35);
      }
    }
    expect(flurries).toBeGreaterThan(50);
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
    for (let t = from; t < to; t += 5)
      all.push(...auroras(t, CALENDAR, dark, W, H));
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
      expect(auroras(t, CALENDAR, bright, W, H)).toEqual([]);
    }
  });
});
