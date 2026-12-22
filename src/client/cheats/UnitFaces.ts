import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import type { OfIconName } from "../components/OfIcon";
import { BUILD_CATEGORIES } from "../hud/BuildCategories";
import { translateText } from "../Utils";

interface Face {
  icon: OfIconName;
  /** Key under unit_type in the language files. */
  key: string;
}

/** What nobody builds, but a click can land on. */
const OTHERS: readonly [UnitType, Face][] = [
  [UnitType.TransportShip, { icon: "boat", key: "boat" }],
  [UnitType.TradeShip, { icon: "trade-ship", key: "trade_ship" }],
  [UnitType.CargoPlane, { icon: "airport", key: "cargo_plane" }],
  [UnitType.FighterJet, { icon: "airport", key: "fighter_jet" }],
  [UnitType.TransportPlane, { icon: "airlift", key: "transport_plane" }],
];

/** Fired, never set down nor picked up. */
const FIRED: ReadonlySet<UnitType> = new Set([
  UnitType.AtomBomb,
  UnitType.HydrogenBomb,
  UnitType.MIRV,
  UnitType.EmpMissile,
]);

const FACES: ReadonlyMap<UnitType, Face> = new Map([
  ...BUILD_CATEGORIES.flatMap((c) =>
    c.items.map((i): [UnitType, Face] => [i.type, i]),
  ),
  ...OTHERS,
]);

export function unitIcon(type: UnitType): OfIconName {
  return FACES.get(type)?.icon ?? "target";
}

export function unitName(type: UnitType): string {
  const face = FACES.get(type);
  return face === undefined ? type : translateText(`unit_type.${face.key}`);
}

/** The panel's shelf: everything that can be set down on the map. */
export const PLACEABLE: readonly { key: string; types: UnitType[] }[] =
  BUILD_CATEGORIES.map((c) => ({
    key: c.key,
    types: c.items.map((i) => i.type as UnitType).filter((t) => !FIRED.has(t)),
  })).filter((shelf) => shelf.types.length > 0);

/** What the "edit" tool can pick up: what stands, sails or flies. */
export const EDITABLE: readonly UnitType[] = [...FACES.keys()].filter(
  (t) => !FIRED.has(t),
);
