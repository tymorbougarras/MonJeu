import type {
  BuildableUnit,
  PlayerBuildableUnitType,
  PlayerID,
} from "@sovnation/engine-api/game/GameTypes";
import type { InfluenceKind } from "@sovnation/engine-api/game/Influences";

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
  /** SovNation: the Operations board is open over the command bar. */
  operationsOpen?: boolean;
  /** SovNation: what the next click on the map launches: an attack of the
      Operations board, the defence of the coast clicked, or an Influence. */
  strikeArmed?: StrikeKind | "defend" | InfluenceKind | null;
  /** SovNation: whom the armed Influence is on, when it was opened from a
      country (its card, the ranking) and no click is needed to say it. */
  influenceTarget?: PlayerID | null;
  /** SovNation: what the next bounty puts on a head. */
  bountyGold?: number;
  /** SovNation: what a landing or an assault is chained to, bombs to fire. */
  strikeOptions?: StrikeOptions;
  /** SovNation: what atom bombs cost now (OperationsBoard keeps it). */
  bombPrice?: BuildableUnit | null;
  /** SovNation: the solo test panel has the map in hand (cheats/CheatTools). */
  mapTool?: MapTool | null;
}

/** Takes the clicks on the map instead of the game, until it is put down. */
export interface MapTool {
  /** A click, in screen pixels. */
  click(x: number, y: number): void;
  /** Put down by a right click or Escape. */
  drop(): void;
}

/** The attacks of the Operations board (rules: engine-lib StrikeRules). */
export type StrikeKind =
  | "salvo"
  | "bombers"
  | "saturation"
  | "landing"
  | "assault";

export interface StrikeOptions {
  /** The submarines fire just before the troops arrive. */
  salvo: boolean;
  /** The bombers come just before the troops. */
  bombers: boolean;
  /** Bombs of a saturation, or ENOUGH_BOMBS. */
  bombs: number;
}

/** As many bombs as it takes to get past the launchers over the spot. */
export const ENOUGH_BOMBS = 0;
export const DEFAULT_STRIKE_OPTIONS: StrikeOptions = {
  salvo: false,
  bombers: false,
  bombs: ENOUGH_BOMBS,
};

/** An order waiting for its spot: the next click on the map carries it. */
export type ArmedOrder =
  | "march"
  | "airlift"
  | "fleet"
  | "defend"
  | StrikeKind
  | InfluenceKind;

export function armedOrder(ui: UIState): ArmedOrder | null {
  if (ui.marchArmed === true) return "march";
  if (ui.airliftArmed === true) return "airlift";
  if (ui.fleetArmed === true) return "fleet";
  return ui.strikeArmed ?? null;
}

/** Arms `order` alone, or puts down whatever is armed (null). */
export function armOrder(ui: UIState, order: ArmedOrder | null): void {
  ui.marchArmed = order === "march";
  ui.airliftArmed = order === "airlift";
  ui.fleetArmed = order === "fleet";
  ui.strikeArmed =
    order === "march" || order === "airlift" || order === "fleet"
      ? null
      : order;
  ui.influenceTarget = null;
  if (order === "fleet") ui.fleetOrder ??= { ...DEFAULT_FLEET_ORDER };
  if (order === null) return;
  ui.ghostStructure = null;
  ui.operationsOpen = false;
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
