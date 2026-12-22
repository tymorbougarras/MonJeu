import {
  type Placed,
  roomOf,
  ROOMY,
} from "src/client/render/gl/passes/TokenRoom";
import { describe, expect, it } from "vitest";

/** The same sum the slow way. */
function slowly(places: Placed[]): number[] {
  return places.map((p, i) =>
    places
      .slice(0, i)
      .reduce((d, q) => Math.min(d, Math.hypot(p.x - q.x, p.y - q.y)), ROOMY),
  );
}

/** A crowded map: towns of a dozen buildings, and some alone. */
function crowd(): Placed[] {
  let seed = 11;
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  return Array.from({ length: 900 }, (_, i) => {
    const town = Math.floor(i / 12) * 97;
    return i % 5 === 0
      ? { x: Math.floor(next() * 2000), y: Math.floor(next() * 1000) }
      : {
          x: (town % 1900) + Math.floor(next() * 40),
          y: ((town * 3) % 900) + Math.floor(next() * 40),
        };
  });
}

describe("the room of a token", () => {
  it("is the distance to the nearest one that matters more", () => {
    const places = [
      { x: 50, y: 50 },
      { x: 53, y: 54 },
      { x: 53, y: 55 },
      { x: 900, y: 50 },
    ];
    expect([...roomOf(places)]).toEqual([ROOMY, 5, 1, ROOMY]);
  });

  it("is right on a crowded map", () => {
    const places = crowd();
    const rooms = roomOf(places);
    slowly(places).forEach((d, i) => expect(rooms[i]).toBeCloseTo(d, 3));
  });

  it("keeps apart all those that show", () => {
    const places = crowd();
    const rooms = roomOf(places);
    const shown = places.filter((_, i) => rooms[i] >= 20);
    expect(shown.length).toBeGreaterThan(40);
    const near = slowly(shown);
    expect(Math.min(...near)).toBeGreaterThanOrEqual(20);
  });
});
