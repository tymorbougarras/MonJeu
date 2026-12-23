import { describe, expect, it } from "vitest";
import {
  buildingsOf,
  moversOf,
  UnitStates,
  unitsOfType,
  worksAt,
} from "../../../../src/client/render/frame/UnitStates";
import type { UnitState } from "../../../../src/client/render/types";

const unit = (id: number, unitType: string) => ({ id, unitType }) as UnitState;
const ids = (units: Iterable<UnitState>) => [...units].map((u) => u.id);

const all = [
  unit(4, "City"),
  unit(2, "Warship"),
  unit(9, "Port"),
  unit(1, "Train"),
  unit(7, "City"),
];

function sorted(): UnitStates {
  const units = new UnitStates();
  for (const u of all) units.set(u.id, u);
  return units;
}

describe("UnitStates", () => {
  it("tells buildings from the rest, in the order they came", () => {
    expect(ids(buildingsOf(sorted()))).toEqual([4, 9, 7]);
    expect(ids(moversOf(sorted()))).toEqual([2, 1]);
    expect(ids(unitsOfType(sorted(), "City"))).toEqual([4, 7]);
    expect(ids(unitsOfType(sorted(), "Shell"))).toEqual([]);
  });

  it("answers the same for any other map", () => {
    const plain = new Map(all.map((u) => [u.id, u]));
    expect(ids(buildingsOf(plain))).toEqual([4, 9, 7]);
    expect(ids(moversOf(plain))).toEqual([2, 1]);
    expect(ids(unitsOfType(plain, "City"))).toEqual([4, 7]);
  });

  it("forgets those that go", () => {
    const units = sorted();
    expect(units.delete(4)).toBe(true);
    expect(units.delete(4)).toBe(false);
    expect(units.size).toBe(4);
    expect(ids(buildingsOf(units))).toEqual([9, 7]);
    expect(ids(unitsOfType(units, "City"))).toEqual([7]);
    units.clear();
    expect(ids(moversOf(units))).toEqual([]);
  });

  it("sorts again one whose number is taken by another kind", () => {
    const units = sorted();
    units.set(4, unit(4, "Shell"));
    expect(ids(buildingsOf(units))).toEqual([9, 7]);
    expect(ids(moversOf(units))).toEqual([2, 1, 4]);
    expect(units.size).toBe(5);
  });
});

describe("a building at work", () => {
  const city = {
    ...unit(1, "City"),
    isActive: true,
    underConstruction: false,
  } as UnitState;

  it("is neither gone, nor being built, nor stopped", () => {
    expect(worksAt(city, 100)).toBe(true);
    expect(worksAt({ ...city, isActive: false }, 100)).toBe(false);
    expect(worksAt({ ...city, underConstruction: true }, 100)).toBe(false);
    for (const stop of ["conversionEnd", "disabledEnd"]) {
      expect(worksAt({ ...city, [stop]: 101 }, 100)).toBe(false);
      expect(worksAt({ ...city, [stop]: 100 }, 100)).toBe(true);
    }
  });
});
