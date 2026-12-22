import {
  PlayerBuildableUnitType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import type { OfIconName } from "../components/OfIcon";
import { translateText } from "../Utils";

/**
 * SovNation build bar: two digits, the category (1–5) then the item (1–9);
 * the same two again buy one more (up to what the gold allows), Esc goes
 * back. Orders to the forces you already have are in the Operations board
 * (OperationsBoard), not among what you buy.
 */
export interface BuildItem {
  type: PlayerBuildableUnitType;
  icon: OfIconName;
  /** Key under unit_type / build_menu.desc in the language files. */
  key: string;
  /** Show how many the player has. */
  counted: boolean;
}

export interface BuildCategory {
  /** Key under build_category in the language files. */
  key: string;
  icon: OfIconName;
  items: readonly BuildItem[];
}

const unit = (
  type: PlayerBuildableUnitType,
  icon: OfIconName,
  key: string,
  counted = true,
): BuildItem => ({ type, icon, key, counted });

export const BUILD_CATEGORIES: readonly BuildCategory[] = [
  {
    key: "economy",
    icon: "cat-economy",
    items: [
      unit(UnitType.City, "city", "city"),
      unit(UnitType.Farm, "farm", "farm"),
      unit(UnitType.Factory, "factory", "factory"),
      unit(UnitType.Port, "port", "port"),
      unit(UnitType.Airport, "airport", "airport"),
    ],
  },
  {
    key: "defense",
    icon: "cat-defense",
    items: [
      unit(UnitType.DefensePost, "defense-post", "defense_post"),
      unit(UnitType.SAMLauncher, "sam-launcher", "sam_launcher"),
      unit(UnitType.CoastalBattery, "coastal-battery", "coastal_battery"),
    ],
  },
  {
    key: "forces",
    icon: "cat-forces",
    items: [
      unit(UnitType.Warship, "warship", "warship"),
      unit(UnitType.Submarine, "submarine", "submarine"),
      unit(UnitType.AircraftCarrier, "carrier", "aircraft_carrier"),
      unit(UnitType.Bomber, "bomber", "bomber"),
    ],
  },
  {
    key: "nuclear",
    icon: "cat-nuclear",
    items: [
      unit(UnitType.MissileSilo, "missile-silo", "missile_silo"),
      unit(UnitType.AtomBomb, "atom-bomb", "atom_bomb", false),
      unit(UnitType.HydrogenBomb, "hydrogen-bomb", "hydrogen_bomb", false),
      unit(UnitType.MIRV, "mirv", "mirv", false),
      unit(UnitType.EmpMissile, "emp-missile", "emp_missile", false),
    ],
  },
  {
    key: "resources",
    icon: "cat-resources",
    items: [
      unit(UnitType.OilWell, "oil-well", "oil_well"),
      unit(UnitType.GasField, "gas-field", "gas_field"),
      unit(UnitType.GoldMine, "gold-mine", "gold_mine"),
      unit(UnitType.GrainFields, "grain-fields", "grain_fields"),
      unit(UnitType.Plantation, "plantation", "plantation"),
      unit(UnitType.Fishery, "fishery", "fishery"),
      unit(UnitType.RareEarthMine, "rare-earth-mine", "rare_earth_mine"),
      unit(UnitType.LumberCamp, "lumber-camp", "lumber_camp"),
      unit(UnitType.UraniumMine, "uranium-mine", "uranium_mine"),
    ],
  },
];

/** What the player calls a `type` the build bar sells. */
export function unitTypeName(type: UnitType): string {
  const item = BUILD_CATEGORIES.flatMap((c) => c.items).find(
    (i) => i.type === type,
  );
  return item === undefined ? type : translateText(`unit_type.${item.key}`);
}

/** Unit types each fleet-order kind moves. */
export const FLEET_KIND_TYPES = {
  warships: [UnitType.Warship],
  carriers: [UnitType.AircraftCarrier],
  submarines: [UnitType.Submarine],
  all: [UnitType.Warship, UnitType.AircraftCarrier, UnitType.Submarine],
} as const;

/**
 * The ships a fleet order sends: the `percent` share (at least one) of
 * `ships`, the closest to the target first, so the rest keep their posts.
 */
export function pickFleet<T>(
  ships: readonly T[],
  percent: number,
  distance: (ship: T) => number,
): T[] {
  if (ships.length === 0 || percent <= 0) return [];
  const count = Math.max(
    1,
    Math.min(ships.length, Math.round((ships.length * percent) / 100)),
  );
  return [...ships]
    .map((ship) => ({ ship, d: distance(ship) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, count)
    .map((entry) => entry.ship);
}

/** The category holding `type`, or -1. */
export function categoryOf(type: PlayerBuildableUnitType): number {
  return BUILD_CATEGORIES.findIndex((c) =>
    c.items.some((i) => i.type === type),
  );
}

/** Digit (1–9) of a key code, from the number row or the keypad, or null. */
export function digitOfCode(code: string): number | null {
  const m = /^(?:Digit|Numpad)([0-9])$/.exec(code);
  if (m === null) return null;
  const d = Number(m[1]);
  return d === 0 ? null : d;
}

/**
 * Whether buying several at once makes sense: ships, atom bombs, and
 * structures with levels (the extra ones are levels).
 */
export function isBulkBuyable(type: UnitType): boolean {
  switch (type) {
    case UnitType.Warship:
    case UnitType.AircraftCarrier:
    case UnitType.Submarine:
    case UnitType.Bomber:
    case UnitType.AtomBomb:
    case UnitType.City:
    case UnitType.Farm:
    case UnitType.Factory:
    case UnitType.Port:
    case UnitType.Airport:
    case UnitType.SAMLauncher:
    case UnitType.MissileSilo:
    case UnitType.CoastalBattery:
      return true;
    default:
      return false;
  }
}

/** The build bar's state changed from the keyboard: redraw it now. */
export class BuildBarChangedEvent {}
