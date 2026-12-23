/** The white threads behind the planes: whole, on the way they went. */

import { describe, expect, it, vi } from "vitest";
import { PieceRing } from "../../../../src/client/render/gl/passes/ContrailPass";
import { Courses } from "../../../../src/client/render/gl/units/Courses";
import type { Flying } from "../../../../src/client/render/gl/units/Flights";
import {
  LONGEST,
  type Piece,
  Trails,
} from "../../../../src/client/render/gl/units/Trails";

const plane = (type: string, more: Partial<Flying>): Flying => ({
  ...{ id: 4, type, owner: 1, x: 0, y: 0, heading: 0, there: 1 },
  ...{ height: 1, lastHeight: 1, bank: 0, lastBank: 0 },
  ...more,
});

/** A plane that goes round in a circle, each tick drawn to `shown` of it. */
function circle(type: string, ticks: number, shown: number, more = {}) {
  const trails = new Trails();
  const courses = new Courses(1000);
  const done: Piece[] = [];
  let growing: Piece[] = [];
  const from = shown - 1;
  for (let t = 1; t <= ticks; t++) {
    const a = t * 0.16;
    const f = plane(type, {
      x: 100 + 12 * Math.sin(a),
      y: 100 - 12 * Math.cos(a),
      heading: a,
      ...more,
    });
    courses.begin({ shown, from });
    const course = courses.place(4, f.x, f.y, f.heading, t);
    growing = [];
    trails.step(
      [{ flying: f, course }],
      t + from,
      from,
      (p) => done.push(p),
      (p) => growing.push(p),
    );
  }
  return { done, growing };
}

describe("a white thread", () => {
  it.each([1, 0.5])("has no gap and no angle, drawn to %s", (shown) => {
    const { done, growing } = circle("Cargo Plane", 30, shown);
    expect(done).toHaveLength(29);
    for (let i = 1; i < done.length; i++) {
      expect(done[i].from).toBe(done[i - 1].to);
      expect(done[i].to.at).toBeCloseTo(done[i].from.at + 1);
    }
    // What grows goes on from there, by the plane's tail.
    expect(growing).toHaveLength(1);
    expect(growing[0].from).toBe(done[done.length - 1].to);
    // On the circle the tail goes round.
    for (const { to } of done.slice(3)) {
      const far = Math.hypot(to.x - 100, to.y - 100);
      expect(far).toBeGreaterThan(11.8);
      expect(far).toBeLessThan(12.8);
    }
  });

  it("begins once the plane is up", () => {
    const low = { height: 0.2, lastHeight: 0.2 };
    expect(circle("Cargo Plane", 9, 1, low).done).toHaveLength(0);
  });

  it("comes off both wing tips of the others, as they lean", () => {
    expect(circle("Fighter Jet", 9, 1).done).toHaveLength(0);
    const leaning = { bank: 1, lastBank: 1 };
    expect(circle("Fighter Jet", 9, 1, leaning).done).toHaveLength(16);
  });

  it("stops where a plane is put elsewhere", () => {
    const trails = new Trails();
    const courses = new Courses(1000);
    const done = vi.fn();
    [100, 102, 500, 502].forEach((x, t) => {
      const f = plane("Cargo Plane", { x, y: 50 });
      const course = courses.place(4, x, 50, 0, t);
      trails.step([{ flying: f, course }], t, 0, done, () => {});
    });
    expect(done.mock.calls.length).toBe(2);
  });
});

describe("the ring of pieces", () => {
  const piece = (at: number): Piece => {
    const end = { x: at, y: 0, heading: 0, strength: 1 };
    return {
      from: { ...end, at },
      to: { ...end, at: at + 1 },
      ...{ life: 9, wide: 1 },
    };
  };
  /** What the graphics card holds. */
  function card(ring: PieceRing) {
    let held = new Float32Array(ring.bytes / 4);
    const gl = {
      bufferData: (_t: number, d: Float32Array) => (held = d.slice()),
      bufferSubData: (
        ...[, at, d, from, n]: [number, number, Float32Array, number, number]
      ) => held.set(d.subarray(from, from + n), at / 4),
    };
    return {
      send: () => ring.send(gl as unknown as WebGL2RenderingContext),
      drawn: () =>
        ring
          .runs()
          .flatMap(([first, n]) =>
            Array.from({ length: n }, (_, i) => held[(first + i) * 12]),
          ),
    };
  }

  it("draws what may still show, oldest first, however many there are", () => {
    const ring = new PieceRing(8);
    const { send, drawn } = card(ring);
    let next = 0;
    // A few planes, then many, then a few again.
    for (const each of [2, 2, 2, 9, 9, 1, 1, 1, 1, 1, 1, 3]) {
      const kept = next;
      for (let i = 0; i < each; i++) ring.push(piece(next++));
      ring.forget(Math.max(0, kept - 4));
      send();
      const first = Math.max(0, kept - 4);
      expect(drawn()).toEqual(
        Array.from({ length: next - first }, (_, i) => first + i),
      );
    }
    ring.clear();
    expect(drawn()).toEqual([]);
  });

  it("forgets no thread before its time", () => {
    expect(LONGEST).toBeGreaterThan(20);
    expect(LONGEST).toBeLessThan(80);
  });
});
