import type { UnitState } from "../types";
import { STRUCTURE_TYPES } from "../types";

type Units = ReadonlyMap<number, UnitState>;

/**
 * The units of the map by their id, sorted as they come and go: late in the
 * game there are thousands, most of them buildings, and each layer only draws
 * a few kinds. A unit keeps its type for life.
 */
export class UnitStates extends Map<number, UnitState> {
  readonly buildings = new Map<number, UnitState>();
  readonly movers = new Map<number, UnitState>();
  readonly kinds = new Map<string, Map<number, UnitState>>();

  constructor() {
    super();
  }

  override set(id: number, unit: UnitState): this {
    const known = this.get(id);
    if (known !== undefined && known.unitType !== unit.unitType) {
      this.delete(id);
    }
    super.set(id, unit);
    const { unitType: type } = unit;
    (STRUCTURE_TYPES.has(type) ? this.buildings : this.movers).set(id, unit);
    const kind = this.kinds.get(type);
    if (kind === undefined) this.kinds.set(type, new Map([[id, unit]]));
    else kind.set(id, unit);
    return this;
  }

  override delete(id: number): boolean {
    const unit = this.get(id);
    if (unit === undefined) return false;
    this.buildings.delete(id);
    this.movers.delete(id);
    this.kinds.get(unit.unitType)?.delete(id);
    return super.delete(id);
  }

  override clear(): void {
    super.clear();
    this.buildings.clear();
    this.movers.clear();
    this.kinds.clear();
  }
}

/** Those that stay where they were built, in the order they came. */
export function buildingsOf(units: Units): Iterable<UnitState> {
  if (units instanceof UnitStates) return units.buildings.values();
  return only(units, (u) => STRUCTURE_TYPES.has(u.unitType));
}

/** All the others, in the order they came. */
export function moversOf(units: Units): Iterable<UnitState> {
  if (units instanceof UnitStates) return units.movers.values();
  return only(units, (u) => !STRUCTURE_TYPES.has(u.unitType));
}

/** Those of one type, in the order they came. */
export function unitsOfType(units: Units, type: string): Iterable<UnitState> {
  if (units instanceof UnitStates) return units.kinds.get(type)?.values() ?? [];
  return only(units, (u) => u.unitType === type);
}

/** Whether a building does its work now: built, and neither changing hands,
 *  nor struck, nor switched off. */
export function worksAt(unit: UnitState, tick: number): boolean {
  return (
    unit.isActive &&
    !unit.underConstruction &&
    tick >= Math.max(unit.conversionEnd ?? 0, unit.disabledEnd ?? 0)
  );
}

function only(units: Units, wanted: (u: UnitState) => boolean): UnitState[] {
  return [...units.values()].filter(wanted);
}
