import type {
  FleetCount,
  FleetMissionStatus,
  FleetOrder,
} from "@sovnation/engine-api/game/Fleets";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { describe, expect, test } from "vitest";
import {
  apportion,
  changesFor,
  type FleetPart,
  fleetParts,
  missing,
  slid,
  slide,
  step,
  withPlan,
} from "../../src/client/hud/FleetShares";
import type { GameView, PlayerView } from "../../src/client/view";

const { Warship, Submarine, AircraftCarrier } = UnitType;

function mission(
  id: number,
  order: FleetOrder,
  ships: number[],
  wanted: FleetCount,
): FleetMissionStatus {
  return {
    id,
    order,
    tile: id * 10,
    place: id * 10,
    target: 0,
    wanted,
    ships,
    mending: 0,
    stage: "there",
    holding: [],
    gold: 0,
  };
}

/** My ships by id, and my missions. */
function fleet(types: UnitType[], missions: FleetMissionStatus[]) {
  const ships = types.map((type, id) => ({
    id: () => id,
    type: () => type,
    isActive: () => true,
    isUnderConstruction: () => false,
  }));
  return {
    units: () => ships,
    fleetMissions: () => missions,
  } as unknown as PlayerView;
}
const game = { ticks: () => 100 } as GameView;

const part = (
  order: FleetOrder | null,
  has: FleetCount,
  wanted = has,
): FleetPart => ({
  mission:
    order === null
      ? null
      : mission(
          { send: 1, support: 2, land: 3, hold: 4, hunt: 5 }[order],
          order,
          [],
          wanted,
        ),
  has,
  wanted,
});
const counts = (parts: readonly FleetPart[]) => parts.map((p) => p.has);

describe("Ma flotte: who does what", () => {
  test("one part for each mission, the free ships last", () => {
    const me = fleet(
      [Warship, Warship, Warship, Submarine, AircraftCarrier],
      [
        mission(7, "hunt", [0, 3], [2, 1, 0]),
        mission(9, "hold", [1], [1, 0, 0]),
      ],
    );
    const parts = fleetParts(game, me);
    expect(parts.map((p) => p.mission?.id)).toEqual([7, 9, undefined]);
    expect(counts(parts)).toEqual([
      [1, 1, 0],
      [1, 0, 0],
      [1, 0, 1],
    ]);
    expect(missing(parts[0])).toEqual([1, 0, 0]);
    expect(missing(parts[2])).toEqual([0, 0, 0]);
  });

  test("what was just asked shows at once, never more ships than there are", () => {
    const me = fleet(
      [Warship, Warship, Submarine],
      [mission(7, "hunt", [0], [1, 0, 0])],
    );
    const ask = { ships: [5, 1, 0] as FleetCount, until: 130 };
    expect(counts(fleetParts(game, me, new Map([[7, ask]])))).toEqual([
      [2, 1, 0],
      [0, 0, 0],
    ]);
    // The engine never said yes: back to what is so.
    const late = { ...ask, until: 100 };
    expect(counts(fleetParts(game, me, new Map([[7, late]])))).toEqual([
      [1, 0, 0],
      [1, 1, 0],
    ]);
  });

  test("ships are shared out by kind, whole ones, warships first", () => {
    expect(apportion([4, 2, 0], 3)).toEqual([2, 1, 0]);
    expect(apportion([1, 1, 1], 1)).toEqual([1, 0, 0]);
    expect(apportion([1, 0, 1], 9)).toEqual([1, 0, 1]);
    expect(apportion([3, 0, 0], 0)).toEqual([0, 0, 0]);
  });

  test("a cut dragged right feeds the mission on its left", () => {
    const parts = [part("support", [1, 0, 0]), part(null, [3, 1, 0])];
    const s = slide(parts, 0, 2)!;
    expect(s.moved).toEqual([2, 0, 0]);
    expect(counts(slid(parts, s))).toEqual([
      [3, 0, 0],
      [1, 1, 0],
    ]);
    expect(changesFor(s)).toEqual([{ id: 2, ships: [3, 0, 0] }]);
    // The free ones lack nothing while it is dragged.
    expect(missing(slid(parts, s)[1])).toEqual([0, 0, 0]);
  });

  test("dragged left, it frees them; past the end, all of them", () => {
    const parts = [part("hunt", [2, 1, 0]), part(null, [0, 0, 0])];
    const s = slide(parts, 0, -10)!;
    expect(s.moved).toEqual([2, 1, 0]);
    expect(changesFor(s)).toEqual([{ id: 5, ships: [0, 0, 0] }]);
  });

  test("between two missions, those that leave go first", () => {
    const parts = [
      part("hunt", [1, 0, 0]),
      part("support", [3, 0, 0]),
      part(null, [0, 0, 0]),
    ];
    expect(changesFor(slide(parts, 0, 1)!)).toEqual([
      { id: 2, ships: [2, 0, 0] },
      { id: 5, ships: [2, 0, 0] },
    ]);
  });

  test("ships of no use to an order don't go", () => {
    // A blockade is held on the surface, a hunt goes without carriers.
    const free = part(null, [0, 3, 0]);
    expect(slide([part("hold", [1, 0, 0]), free], 0, 2)).toBeNull();
    const carrier = part(null, [1, 0, 2]);
    expect(slide([part("hunt", [1, 0, 0]), carrier], 0, 3)!.moved).toEqual([
      1, 0, 0,
    ]);
  });

  test("a mission that lost ships still wants them once it is given one", () => {
    const parts = [
      part("support", [1, 0, 0], [4, 0, 0]),
      part(null, [2, 0, 0]),
    ];
    expect(changesFor(slide(parts, 0, 1)!)).toEqual([
      { id: 2, ships: [4, 0, 0] },
    ]);
  });

  test("a plus takes a free ship or one from another mission", () => {
    const hunt = part("hunt", [1, 0, 0]);
    const other = part("support", [1, 0, 1]);
    const parts = [hunt, other, part(null, [0, 0, 0])];
    expect(step(parts, hunt, 0, 1)).toEqual({ id: 5, ships: [2, 0, 0] });
    expect(step(parts, hunt, 0, -1)).toEqual({ id: 5, ships: [0, 0, 0] });
    // Nobody has a submarine, a hunt takes no carrier.
    expect(step(parts, hunt, 1, 1)).toBeNull();
    expect(step(parts, hunt, 2, 1)).toBeNull();
    expect(step(parts, hunt, 1, -1)).toBeNull();
    expect(step(parts, parts[2], 0, 1)).toBeNull();
  });

  test("an order aimed at takes the free ones, then those merely sent", () => {
    const parts = [
      part("support", [2, 0, 0]),
      part("send", [2, 0, 0]),
      part(null, [1, 1, 0]),
    ];
    const now = withPlan(parts, { order: "hold", place: 5, ships: [4, 0, 0] });
    expect(counts(now)).toEqual([
      [1, 0, 0],
      [0, 0, 0],
      [4, 0, 0],
      [0, 1, 0],
    ]);
    expect(now[2].plan?.order).toBe("hold");
    expect(now[3]).toMatchObject({ mission: null });
  });
});
