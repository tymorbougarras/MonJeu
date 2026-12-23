import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import {
  assignPlaces,
  FORMATIONS,
  formationPlaces,
  Place,
  tooClose,
} from "@sovnation/engine-lib/game/Formation";
import { describe, expect, test } from "vitest";

/** SovNation: the places a fleet takes on the sea. */
const at = { x: 500, y: 500, fx: 1, fy: 0 };
const fleet = (guns: number, carriers = 0, subs = 0): UnitType[] => [
  ...new Array<UnitType>(guns).fill(UnitType.Warship),
  ...new Array<UnitType>(carriers).fill(UnitType.AircraftCarrier),
  ...new Array<UnitType>(subs).fill(UnitType.Submarine),
];
const openSea = () => 30;

function overlaps(places: ReadonlyArray<Place | null>): number {
  let n = 0;
  places.forEach((p, i) =>
    places.forEach((q, j) => {
      if (i < j && p !== null && q !== null && tooClose(p, q.x, q.y)) n++;
    }),
  );
  return n;
}

describe.each(FORMATIONS)("a fleet in %s", (formation) => {
  test.each([
    [1, 0, 0],
    [5, 0, 0],
    [13, 2, 3],
    [40, 0, 0],
  ])("of %i, %i and %i ships: a place each, none too close", (g, c, s) => {
    const types = fleet(g, c, s);
    const places = formationPlaces(formation, types, at, openSea);
    expect(places).toHaveLength(types.length);
    expect(places).not.toContain(null);
    expect(overlaps(places)).toBe(0);
  });

  test("keeps off the land, and off the ships that are there", () => {
    // A shore just behind the anchor.
    const room = (x: number) => (x < 495 ? -1 : 30);
    const there: Place[] = [{ x: 520, y: 500, dx: 0, dy: -1 }];
    const places = formationPlaces(formation, fleet(9), at, room, there);
    const found = places.filter((p) => p !== null);
    expect(found.length).toBeGreaterThan(6);
    for (const p of found) {
      expect(p.x).toBeGreaterThan(494);
      expect(tooClose(there[0], p.x, p.y)).toBe(false);
    }
    expect(overlaps(places)).toBe(0);
  });
});

test("one ship of an odd line takes the very spot, however shallow", () => {
  const places = formationPlaces("line", fleet(3), at, () => 0);
  expect(places[0]).toMatchObject({ x: 500, y: 500 });
});

test("ships take the place nearest to them, of their own kind", () => {
  const types = fleet(2, 1);
  const places = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 50, y: 50 },
  ];
  const ships = [
    { x: 90, y: 5, type: UnitType.Warship },
    { x: 5, y: 5, type: UnitType.Warship },
    { x: 0, y: 1, type: UnitType.AircraftCarrier },
  ];
  expect(assignPlaces(ships, places, types)).toEqual([1, 0, 2]);
});
