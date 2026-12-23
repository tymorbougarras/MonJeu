import type { TileRef } from "./GameMap";
import { UnitType } from "./GameTypes";

/**
 * SovNation: what a country asks of its ships. An order holds until it is
 * called off: the ships it was given to go there, fight, go home to mend and
 * come back by themselves.
 */
export const FLEET_ORDERS = [
  /** Go there and keep the place. */
  "send",
  /** Help the army against a country at war, all along the coast. */
  "support",
  /** Silence a beach, then bring the soldiers. */
  "land",
  /** Close a strait to the enemy; the others pay a toll. */
  "hold",
  /** Hunt the enemy's ships over a stretch of sea. */
  "hunt",
] as const;
export type FleetOrder = (typeof FLEET_ORDERS)[number];

/** The ships an order counts, in the order of its numbers (FleetCount). */
export const FLEET_TYPES = [
  UnitType.Warship,
  UnitType.Submarine,
  UnitType.AircraftCarrier,
] as const;
/** How many warships, submarines and carriers. */
export type FleetCount = [number, number, number];

/** How far a mission has come. */
export const FLEET_STAGES = [
  /** On its way. */
  "sailing",
  /** Where it was sent. */
  "there",
  /** A landing: the guns of the beach still fire. */
  "silencing",
  /** A landing: the boats are at sea. */
  "boats",
  /** Out of the guns' reach, for a submarine to silence them. */
  "waiting",
] as const;
export type FleetStage = (typeof FLEET_STAGES)[number];

/** One of a player's missions, as their own screen shows it. */
export interface FleetMissionStatus {
  id: number;
  order: FleetOrder;
  /** Where it was given. */
  tile: TileRef;
  /** Where its ships gather now. */
  place: TileRef;
  /** Small id of the country it is against, 0 for none. */
  target: number;
  /** Ships it should have. */
  wanted: FleetCount;
  /** Ids of the ships on it, those away to mend included. */
  ships: number[];
  /** How many of them are away to mend. */
  mending: number;
  stage: FleetStage;
  /** Ids of the guns and ports its submarines hold out of service. */
  holding: number[];
  /** Gold it brought in: tolls. */
  gold: number;
}

/** Why an order can't be given to the fleet. */
export type FleetRefusal =
  | "no_ships"
  | "no_way"
  | "not_at_war"
  | "no_beach"
  | "no_carrier"
  | "no_passage"
  | "no_sea";

/** An order somebody thinks of giving. */
export interface FleetAsk {
  order: FleetOrder;
  tile: TileRef;
  /** Warships, submarines and carriers for it. */
  ships: FleetCount;
  /** Id of the enemy ship it is to sink: the engine picks who goes. */
  prey?: number;
}

/**
 * What such an order would do, worked out by the rules that carry it out
 * (engine's fleet/Forecast.ts). To be read, never to be acted on.
 */
export interface FleetForecast {
  /** Null when it can be given; nothing else below is true otherwise. */
  refusal: FleetRefusal | null;
  /** Ships that sail at once... */
  ships: FleetCount;
  /** ...and those that finish mending first. */
  mending: number;
  /** How many of both leave another mission for it. */
  leaving: number;
  /** Until the first of them are there (ticks). */
  ticks: number;
  /** Where they gather. */
  place: TileRef;
  /** For the army: what the fighting off which they lie costs whoever
   *  attacks there, in percent of what it does without any ship. */
  fire?: { percent: number; defending: boolean };
  /** A landing: the guns to silence, and the boats that follow. */
  guns?: number;
  boats?: number;
  /** For the army or a landing: the guns that its submarines silence for the
   *  other ships, and the ports they close. */
  silenced?: number;
  closed?: number;
  /** A passage: which one (Passages.ts), the merchants in it now that would
   *  pay, and what each leaves. */
  passage?: number;
  merchants?: number;
  toll?: number;
  /** A hunt: the enemy ships in its zone now, as far as anyone can see. */
  enemies?: number;
}
