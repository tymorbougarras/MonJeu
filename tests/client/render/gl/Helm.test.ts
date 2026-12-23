/**
 * How ships are steered on the screen: like ships.
 */

import { Helm, type Hull } from "@sovnation/engine-lib/sea/Helm";
import { SeaLanes } from "@sovnation/engine-lib/sea/SeaLanes";
import { describe, expect, it } from "vitest";
import {
  layRibbon,
  REACH,
} from "../../../../src/client/render/gl/passes/WakePass";

const DESTROYER: Hull = {
  length: 14.2,
  width: 3.7,
  radius: 13,
  top: 3,
  heavy: 11,
  lane: 0,
  isSmall: false,
};
const CARGO: Hull = {
  length: 6.4,
  width: 1.7,
  radius: 7,
  top: 1.2,
  heavy: 12,
  lane: 1.8,
  isSmall: true,
};

type Way = (tick: number) => [number, number];

/** Sails ships together, each its own way, and tells where they were drawn. */
function sail(
  ships: { hull: Hull; way: Way }[],
  ticks: number,
  isLand: (x: number, y: number) => boolean = () => false,
) {
  const lanes = new SeaLanes();
  lanes.setShores(isLand);
  const helms = ships.map(({ hull, way }) => {
    const helm = new Helm(hull, lanes);
    helm.rest(...way(0));
    return helm;
  });
  const drawn = [];
  for (let t = 1; t <= ticks; t++) {
    helms.forEach((h, i) => h.steer(...ships[i].way(t), t));
    drawn.push(
      helms.map(({ x, y, heading, speed, yaw }) => ({
        x,
        y,
        heading,
        speed,
        yaw,
      })),
    );
  }
  return { drawn, helms };
}

/** From one place to another, a tile a tick, then it stays there. */
const line =
  (x0: number, y0: number, x1: number, y1: number, pace = 1): Way =>
  (t) => {
    const far = Math.hypot(x1 - x0, y1 - y0);
    const k = Math.min(1, (t * pace) / far);
    return [Math.round(x0 + (x1 - x0) * k), Math.round(y0 + (y1 - y0) * k)];
  };

describe("the helm of a ship", () => {
  it("only ever goes where the bow points, and never turns on the spot", () => {
    const there = line(100, 100, 200, 100, 2);
    const back = line(200, 100, 100, 130, 2);
    const way: Way = (t) => (t < 50 ? there(t) : back(t - 50));
    const { drawn } = sail([{ hull: DESTROYER, way }], 100);
    for (let i = 1; i < drawn.length; i++) {
      const [was] = drawn[i - 1];
      const [is] = drawn[i];
      const made = Math.hypot(is.x - was.x, is.y - was.y);
      if (made > 0.2) {
        const bow =
          ((is.x - was.x) * Math.cos(is.heading) +
            (is.y - was.y) * Math.sin(is.heading)) /
          made;
        expect(bow).toBeGreaterThan(0.95);
      }
      expect(Math.abs(is.yaw)).toBeLessThanOrEqual(made / 5 + 0.02);
    }
  });

  it("comes to rest on the very tile of the game", () => {
    for (const to of [
      [160, 100],
      [104, 103],
      [70, 140],
    ]) {
      const way = line(100, 100, to[0], to[1]);
      const { helms } = sail([{ hull: DESTROYER, way }], 180);
      expect(helms[0].x).toBeCloseTo(to[0], 3);
      expect(helms[0].y).toBeCloseTo(to[1], 3);
      expect(helms[0].speed).toBe(0);
    }
  });

  it("is under way as it comes into view, on a way that is known", () => {
    const lanes = new SeaLanes();
    const helm = new Helm(CARGO, lanes);
    // Its pilot is some ticks ahead of it.
    const way = (t: number) => [300 + t, 200] as const;
    const came = Array.from({ length: 16 }, (_, i) => way(i - 8));
    helm.cameAlong(came, 300, 200);
    expect(helm.isAimed).toBe(true);
    expect(helm.heading).toBeCloseTo(0);
    for (let t = 0; t < 30; t++) {
      const { x } = helm;
      helm.steer(...way(t + 8), t);
      expect(helm.x - x).toBeGreaterThan(0.6);
      expect(helm.x - x).toBeLessThan(1.4);
      expect(Math.abs(helm.x - way(t + 1)[0])).toBeLessThan(2);
    }
  });

  it("keeps to the water up a river that bends", () => {
    // Three tiles wide: east, then south, then back west.
    const isLand = (x: number, y: number) =>
      !(
        (x < 162 && y > 98 && y < 102) ||
        (x > 158 && x < 162 && y > 98 && y < 142) ||
        (x < 162 && y > 138 && y < 142)
      );
    const way: Way = (t) => {
      if (t < 60) return [100 + t, 100];
      if (t < 100) return [160, 100 + t - 60];
      return [Math.max(100, 160 - (t - 100)), 140];
    };
    const { drawn, helms } = sail([{ hull: DESTROYER, way }], 260, isLand);
    const ashore = drawn.filter(([s]) =>
      isLand(Math.floor(s.x + 0.5), Math.floor(s.y + 0.5)),
    );
    expect(ashore).toEqual([]);
    expect([helms[0].x, helms[0].y].map(Math.round)).toEqual([100, 140]);
  });

  it("keeps cargo ships that come across to the right of each other", () => {
    const { drawn } = sail(
      [
        { hull: CARGO, way: line(100, 100, 200, 100) },
        { hull: CARGO, way: line(200, 100, 100, 100) },
      ],
      70,
    );
    const [east, west] = drawn.reduce((a, b) =>
      Math.abs(a[0].x - a[1].x) < Math.abs(b[0].x - b[1].x) ? a : b,
    );
    // South is to the right of the one that goes east.
    expect(east.y - west.y).toBeGreaterThan(CARGO.width);
  });

  it("keeps its distance from the ship ahead", () => {
    // Two on the same tiles, the second one six ticks behind.
    const lead = line(100, 100, 300, 100, 1);
    const { drawn } = sail(
      [
        { hull: DESTROYER, way: lead },
        { hull: DESTROYER, way: (t) => lead(Math.max(0, t - 6)) },
      ],
      150,
    );
    for (const [a, b] of drawn.slice(90)) {
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(DESTROYER.width);
    }
    const [a, b] = drawn[drawn.length - 1];
    expect(a.x - b.x).toBeGreaterThan(DESTROYER.length);
  });
});

describe("the ribbon of a wake", () => {
  const FLOATS = 17;
  const lay = (path: number[]) => {
    const into: number[] = [];
    layRibbon(
      {
        course: {
          ...{ x: 50, y: 50, vx: 1, vy: 0, heading: 0, turn: 0 },
          ...{ lastX: 49, lastY: 50, lastVx: 1, lastVy: 0 },
          ...{ lastHeading: 0, lastTurn: 0 },
        },
        path,
        length: 10,
        width: 3,
        from: 1,
        to: 1,
      },
      into,
    );
    return Array.from({ length: into.length / FLOATS }, (_, i) =>
      into.slice(i * FLOATS, (i + 1) * FLOATS),
    );
  };

  it("is one piece after the other, without a gap", () => {
    const pieces = lay([47, 50, 44, 51, 42, 53, 41, 56, 41, 59]);
    for (let i = 1; i < pieces.length; i++) {
      // Where one ends, as wide, the next begins.
      expect(pieces[i].slice(0, 2)).toEqual(pieces[i - 1].slice(2, 4));
      expect(pieces[i].slice(4, 6)).toEqual(pieces[i - 1].slice(6, 8));
      expect(pieces[i][8]).toBe(pieces[i - 1][9]);
    }
    // It bends as the ship did.
    expect(pieces.some(([, , x, y]) => x === 41 && y === 56)).toBe(true);
  });

  it("goes straight on where the ship has not come that far", () => {
    const pieces = lay([]);
    const [, , x, y] = pieces[pieces.length - 1];
    expect(y).toBe(50);
    // From its bow, 4.4 tiles ahead of its middle.
    expect(x).toBeCloseTo(50 + 4.4 - 10 * (REACH.least + REACH.power));
  });
});
