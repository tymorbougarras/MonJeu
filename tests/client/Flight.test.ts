import { describe, expect, it } from "vitest";
import { flight } from "../../src/client/camera/Flight";

const ACROSS = 1440;

describe("the camera's flight", () => {
  it("leaves from where it is and lands where it was sent", () => {
    const from = { x: 100, y: 200, zoom: 4 };
    const to = { x: 1900, y: 700, zoom: 6 };
    const path = flight(from, to, ACROSS);
    const first = path.at(0);
    expect(first.x).toBeCloseTo(from.x, 6);
    expect(first.y).toBeCloseTo(from.y, 6);
    expect(first.zoom).toBeCloseTo(from.zoom, 6);
    const nearly = path.at(0.9999);
    expect(nearly.x).toBeCloseTo(to.x, 1);
    expect(nearly.zoom).toBeCloseTo(to.zoom, 2);
    expect(path.at(1)).toEqual(to);
  });

  it("draws back on a long way, hardly on a short one", () => {
    const lowest = (far: number) => {
      const path = flight(
        { x: 0, y: 0, zoom: 6 },
        { x: far, y: 0, zoom: 6 },
        ACROSS,
      );
      let least = Infinity;
      for (let i = 0; i <= 100; i++) {
        least = Math.min(least, path.at(i / 100).zoom);
      }
      return least;
    };
    expect(lowest(2000)).toBeLessThan(2);
    expect(lowest(40)).toBeGreaterThan(5.8);
  });

  it("only comes closer when it is already there", () => {
    const path = flight(
      { x: 5, y: 5, zoom: 1 },
      { x: 5, y: 5, zoom: 8 },
      ACROSS,
    );
    let last = 1;
    for (let i = 1; i <= 20; i++) {
      const view = path.at(i / 20);
      expect(view.x).toBe(5);
      expect(view.zoom).toBeGreaterThanOrEqual(last);
      last = view.zoom;
    }
    expect(last).toBe(8);
  });

  it("takes longer the further it goes, within bounds", () => {
    const ms = (far: number) =>
      flight({ x: 0, y: 0, zoom: 6 }, { x: far, y: 0, zoom: 6 }, ACROSS).ms;
    expect(ms(10)).toBeGreaterThanOrEqual(400);
    expect(ms(600)).toBeGreaterThan(ms(100));
    expect(ms(100000)).toBeLessThanOrEqual(2200);
  });
});
