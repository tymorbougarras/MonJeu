import { UnitType } from "@sovnation/engine-api/game/GameTypes";

/**
 * The kinds of buildings in the order the study view tells them, on the map
 * and in the corner card: what an attack has to reckon with first. The
 * resource sites come after them.
 */
export const STUDY_ORDER = [
  UnitType.MissileSilo,
  UnitType.SAMLauncher,
  UnitType.Port,
  UnitType.City,
  UnitType.Airport,
  UnitType.CoastalBattery,
  UnitType.DefensePost,
  UnitType.Factory,
  UnitType.Farm,
] as const;
