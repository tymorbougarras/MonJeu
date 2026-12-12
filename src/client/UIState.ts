import { PlayerBuildableUnitType } from "@sovnation/engine-api/game/GameTypes";

export interface UIState {
  preventStacking?: boolean;
  attackRatio: number;
  ghostStructure: PlayerBuildableUnitType | null;
  rocketDirectionUp: boolean;
  upgradeMultiplier: number;
  /** SovNation build bar: the open category (BuildCategories), or null. */
  buildCategory?: number | null;
  /** SovNation: the next click on the map drops an airlift there. */
  airliftArmed?: boolean;
}
