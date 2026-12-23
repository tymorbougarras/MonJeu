import {
  type Count,
  countsOf,
  fitLines,
  type Place,
  reachOf,
} from "src/client/render/gl/study/Tally";
import { describe, expect, it } from "vitest";

const own = (owner: number, kinds: number[]) =>
  kinds.map((kind) => ({ owner, kind }));

describe("what a country owns", () => {
  it("is told by kind, in order, all resource sites as one", () => {
    const counts = countsOf(own(1, [0, 0, 2, 1, 5, 6, 6]), [1, 0, 2, 5, 6], 5);
    expect(counts.get(1)).toEqual([
      { kind: 1, count: 1 },
      { kind: 0, count: 2 },
      { kind: 2, count: 1 },
      // Under the sign of what it has most of.
      { kind: 6, count: 3 },
    ]);
  });
});

/** Ten tiles a kind, and as many for how many more there are. */
const wide = (told: readonly Count[], more: number) =>
  told.length * 10 + (more > 0 ? 10 : 0);
const FIVE = [4, 3, 2, 1, 6].map((count, kind) => ({ kind, count }));

const room = (from: number, to: number) => ({ from, to });

function place(owner: number, x: number, of: Partial<Place> = {}): Place {
  const name = { x, y: 95, halfW: 20, halfH: 5 };
  return {
    ...{ owner, x, y: 100, size: 10, name, rooms: [room(x - 50, x + 50)] },
    ...of,
  };
}

const fit = (...places: Place[]) =>
  fitLines(
    places,
    new Map(places.map((p) => [p.owner, FIVE])),
    ...([wide, 8, 1] as const),
  );

describe("the line under a name", () => {
  it("says all where there is room", () => {
    expect(fit(place(1, 100)).get(1)).toEqual({ told: FIVE, more: 0, x: 100 });
  });

  it("stays within its country, and counts what it leaves out", () => {
    const line = fit(place(1, 100, { rooms: [room(80, 120)] })).get(1);
    expect(line).toEqual({ told: FIVE.slice(0, 3), more: 7, x: 100 });
  });

  it("may be as wide as the name when the land is not", () => {
    const rooms = [room(90, 110), room(70, 130)];
    expect(fit(place(1, 100, { rooms })).get(1)?.told).toHaveLength(5);
  });

  it("moves over in a country that goes farther on one side", () => {
    const line = fit(place(1, 100, { rooms: [room(90, 150)] })).get(1);
    expect(line).toMatchObject({ more: 0, x: 115 });
  });

  it("is not there for a country too small for it", () => {
    expect(fit(place(1, 100, { rooms: [room(88, 112)] })).size).toBe(0);
  });

  it("never touches another one, nor the name of a neighbour", () => {
    // The larger country is served first.
    const far = { x: 150, y: 99, halfW: 5, halfH: 5 };
    const large = place(2, 130, { y: 104, size: 20, name: far });
    const lines = fit(place(1, 100), large);
    expect([...lines.keys()]).toEqual([2]);
    const name = { x: 130, y: 104, halfW: 12, halfH: 4 };
    const beside = fit(place(1, 100), place(2, 300, { name })).get(1);
    // It is shorter there.
    expect(beside).toEqual({ told: FIVE.slice(0, 2), more: 9, x: 100 });
  });
});

describe("how far a country goes", () => {
  // Its land from 10 to 40, but for a river at 20, and an isle at 60.
  const ownerAt = (x: number) =>
    (x >= 10 && x < 40 && x !== 20 && x !== 21) || x === 60 ? 1 : 0;

  it("is over its rivers, not over the sea", () => {
    expect(reachOf(ownerAt, 1, 30.5, 5, 100)).toEqual({ from: 10, to: 40 });
  });

  it("is no farther than asked", () => {
    expect(reachOf(ownerAt, 1, 30.5, 5, 4)).toEqual({ from: 26, to: 35 });
  });

  it("is nothing off its land", () => {
    expect(reachOf(ownerAt, 1, 50, 5, 100)).toBeNull();
  });
});
