import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import type { HereView } from "../hud/here/Look";
import type { BedName } from "./Sounds";

/** A bed of the world under the map. */
export type Place = Extract<BedName, `amb/${string}`>;

/** What stands or goes on the map for as long as it does, and what it is heard
 *  as by whoever leans over it. */
export const PLACES: ReadonlyMap<UnitType, Place> = new Map([
  [UnitType.City, "amb/city"],
  [UnitType.Factory, "amb/factory"],
  [UnitType.Port, "amb/port"],
  [UnitType.Fishery, "amb/fishery"],
  [UnitType.Airport, "amb/airport"],
  [UnitType.Farm, "amb/farm"],
  [UnitType.GrainFields, "amb/grain"],
  [UnitType.Plantation, "amb/plantation"],
  [UnitType.LumberCamp, "amb/forest"],
  [UnitType.MissileSilo, "amb/silo"],
  [UnitType.SAMLauncher, "amb/radar"],
  [UnitType.DefensePost, "amb/post"],
  [UnitType.CoastalBattery, "amb/battery"],
  [UnitType.MilitaryBridge, "amb/bridge"],
  [UnitType.OilWell, "amb/pump"],
  [UnitType.GasField, "amb/gas"],
  [UnitType.GoldMine, "amb/mine"],
  [UnitType.UraniumMine, "amb/uranium"],
  [UnitType.RareEarthMine, "amb/quarry"],
  [UnitType.Warship, "amb/ship"],
  [UnitType.AircraftCarrier, "amb/ship"],
  [UnitType.TransportShip, "amb/ship"],
  [UnitType.TradeShip, "amb/ship"],
  [UnitType.Submarine, "amb/deep"],
  [UnitType.Train, "amb/train"],
  [UnitType.CargoPlane, "amb/plane"],
  [UnitType.TransportPlane, "amb/plane"],
  [UnitType.FighterJet, "amb/jet"],
  [UnitType.Bomber, "amb/jet"],
] as const);

/** What is being built, whatever it will be. */
export const WORKS: Place = "amb/works";

/** The same place once it is dark; the others that sleep only grow quiet. */
export const BY_NIGHT: Partial<Record<Place, Place>> = {
  "amb/sea": "amb/night-sea",
  "amb/city": "amb/night-city",
};
/** Birds and people are all there is to hear of them by day. */
export const ASLEEP: ReadonlySet<Place> = new Set<Place>([
  "amb/farm",
  "amb/grain",
  "amb/plantation",
  "amb/forest",
  "amb/woods",
  "amb/village",
  "amb/works",
]);

/** The famous places (`nature.sight.*`). A mountain has its wind, a rock of
 *  the desert its sand. */
export const SIGHTS = {
  angel: "amb/falls",
  aoraki: "amb/cold",
  baobabs: "amb/savanna",
  bromo: "amb/volcano",
  canyon: "amb/desert",
  chott: "amb/desert",
  danxia: "amb/desert",
  denali: "amb/cold",
  djerba: "amb/south",
  elbrus: "amb/cold",
  etna: "amb/volcano",
  everest: "amb/cold",
  geiranger: "amb/falls",
  iceland: "amb/volcano",
  iguazu: "amb/falls",
  kilimanjaro: "amb/cold",
  klyuchevskaya: "amb/volcano",
  matterhorn: "amb/cold",
  moraine: "amb/river",
  niagara: "amb/falls",
  paine: "amb/cold",
  pamukkale: "amb/spring",
  popocatepetl: "amb/volcano",
  prismatic: "amb/spring",
  puys: "amb/woods",
  richat: "amb/desert",
  sossusvlei: "amb/desert",
  tablemountain: "amb/south",
  uluru: "amb/desert",
  uyuni: "amb/desert",
  victoria: "amb/falls",
  wadirum: "amb/desert",
  yosemite: "amb/woods",
  zhangjiajie: "amb/jungle",
} as const satisfies Record<string, Place>;

/**
 * What the land or the water itself is at a point, as the map draws it: a
 * famous place, houses, a wood, a reef. Null where there is only the open
 * country, which has its own beds.
 */
export function wildAt(
  view: Partial<HereView>,
  x: number,
  y: number,
): Place | null {
  const seen = view.natureAt?.(x, y) ?? null;
  if (seen !== null && seen.kind === "sight") {
    const name = seen.name.replace("nature.sight.", "");
    return (SIGHTS as Partial<Record<string, Place>>)[name] ?? null;
  }
  const thing = view.standingAt?.(x, y) ?? null;
  if (thing !== null && thing.what === "house" && thing.harm === "none") {
    return "amb/village";
  }
  if (seen !== null) return seen.wood === null ? null : "amb/woods";
  const sea = view.seaAt?.(x, y) ?? null;
  if (sea === null) return null;
  if (sea.name === "sea.rapids") return "amb/river";
  return sea.kind === "reef" ? "amb/reef" : null;
}
