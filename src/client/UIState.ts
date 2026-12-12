import { PlayerBuildableUnitType } from "@sovnation/engine-api/game/GameTypes";

export interface UIState {
  preventStacking?: boolean;
  attackRatio: number;
  ghostStructure: PlayerBuildableUnitType | null;
  rocketDirectionUp: boolean;
  upgradeMultiplier: number;
  /** SovNation build bar: the open category (BuildCategories), or null. */
  buildCategory?: number | null;
  /** SovNation: the next click on the map marches the army there (as G). */
  marchArmed?: boolean;
  /** SovNation: G is held down; the army follows the cursor. */
  armyHold?: boolean;
  /** SovNation: the next click on the map drops an airlift there. */
  airliftArmed?: boolean;
  /** SovNation: the next click on the sea sends part of a fleet there. */
  fleetArmed?: boolean;
  /** SovNation: which ships a fleet order sends, and what share of them. */
  fleetOrder?: FleetOrder;
}

/** Which ships a fleet order moves. Carriers bring their fighters along. */
export type FleetKind = "warships" | "carriers" | "submarines" | "all";

export interface FleetOrder {
  kind: FleetKind;
  /** Share of those ships to send, in percent. */
  percent: number;
}

export const DEFAULT_FLEET_ORDER: FleetOrder = {
  kind: "warships",
  percent: 50,
};
