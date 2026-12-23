import type { TileRef } from "./GameMap";
import type { PlayerID, Tick } from "./GameTypes";

/**
 * SovNation "Influence": what one country does to another (or to itself) in
 * the shadows, for gold. No war is declared, relations stay as they are, and
 * everybody sees what is done but never who ordered it. The rules and the
 * numbers are in engine-lib/game/InfluenceRules.ts, what each one does in
 * engine/game/influence/.
 */
export const INFLUENCE_KINDS = [
  /** A flagless army lands on a border or a coast, and is paid as it fights. */
  "mercenaries",
  /** Nobody trades with it; its fleet and planes stay home without oil. */
  "embargo",
  /** Fighters take back land just lost to an invader. */
  "guerrilla",
  /** Towns stop earning and their people take up arms for a while. */
  "mobilization",
  /** Gold for whoever takes land from it. */
  "bounty",
  /** Everything that runs on electricity stops. */
  "cyberattack",
] as const;
export type InfluenceKind = (typeof INFLUENCE_KINDS)[number];

/** What a country does to itself; the others are aimed at someone. */
export function isOwnInfluence(kind: InfluenceKind): boolean {
  return kind === "guerrilla" || kind === "mobilization";
}

/**
 * The grey armies: players of the simulation without a country, hired in
 * turn. Nothing that lists countries shows them (isMercenary).
 */
export const MERCENARY_IDS: readonly PlayerID[] = [
  "Mercenary1",
  "Mercenary2",
  "Mercenary3",
  "Mercenary4",
  "Mercenary5",
  "Mercenary6",
  "Mercenary7",
  "Mercenary8",
  "Mercenary9",
];

export function isMercenary(id: PlayerID): boolean {
  return id.length === 10 && id.startsWith("Mercenary");
}

/** Why an influence can't be ordered now. */
export type InfluenceBlock =
  /** The opening truce still holds. */
  | "truce"
  /** Not a country, oneself, or a team mate. */
  | "no_target"
  /** The same is under way there already. */
  | "running"
  /** It has just been through that: not again before a tick. */
  | "sheltered"
  /** It is under as many things as one country may be, or has just been. */
  | "crowded"
  /** As many as may be hired are fighting there. */
  | "too_many"
  /** Mercenaries: no border and no coast near there. */
  | "not_a_border"
  /** Mercenaries, guerrilla: a flood, a fire or a sandstorm there. */
  | "closed_ground"
  /** Guerrilla: nobody took land around there lately. */
  | "nothing_lost"
  /** Guerrilla: a peace holds with whoever took the land. */
  | "peace"
  /** Mobilization: no town to raise soldiers from. */
  | "no_city"
  /** Cyberattack: no building that needs power. */
  | "nothing_to_stop"
  /** Bounty: under the least sum. */
  | "too_little"
  | "gold";

/** An order of a player (the "influence" intent), or of a nation. */
export interface InfluenceOrder {
  kind: InfluenceKind;
  /** Whom it is on; null for what one does to oneself. */
  target: PlayerID | null;
  /** Where, for the mercenaries and the guerrilla. */
  tile: TileRef | null;
  /** The sum, for a bounty. */
  gold: number;
}

/**
 * What an order would do now, as the engine sees it: its price and why it
 * would be refused. The screens ask for it before the click.
 */
export interface InfluenceAim {
  kind: InfluenceKind;
  /** Small id of the country it would be on; 0 for nobody. */
  target: number;
  block: InfluenceBlock | null;
  /** Tick from which the block is over, 0 when that is not known. */
  until: Tick;
  price: number;
  /** Where it would happen (the coast the mercenaries land on...). */
  tile: TileRef | null;
  /**
   * How much of it there would be: mercenaries or soldiers raised, tiles to
   * take back, buildings switched off, tiles that empty the bounty.
   */
  size: number;
  /** Mercenaries: gold they take each second they fight; else 0. */
  perSecond: number;
}

/**
 * An influence under way on a country, as everybody sees it. It never says
 * who ordered it.
 */
export interface InfluenceView {
  id: number;
  kind: InfluenceKind;
  since: Tick;
  /** The tick it ends by itself. */
  until: Tick;
  /** Where: the landing of the mercenaries, the middle of the lost land... */
  tile: TileRef | null;
  /**
   * Small id, 0 for nobody. Guerrilla: who gets the land back. Mercenaries:
   * their grey army.
   */
  other: number;
  /**
   * In thousandths. Guerrilla: how near the land is to going back.
   * Mercenaries: how many of them still stand. Embargo: 0 while an oil well
   * keeps the fleet going, else 1000. The others: 1000.
   */
  progress: number;
  /** Soldiers it has under arms now: the mercenaries, the levy. */
  troops: number;
  /** Bounty: the gold left on its head. */
  pot: number;
}

/**
 * An influence a person ordered, whom it is on and what it has cost: for
 * their own screen only, no other one may show it.
 */
export interface OwnInfluence {
  id: number;
  kind: InfluenceKind;
  /** Small id of the country it is on. */
  target: number;
  until: Tick;
  /** Gold paid so far, and what it takes each second (mercenaries). */
  paid: number;
  perSecond: number;
}

/** A kind and a tick: when it was ordered, or until when it can't be. */
export interface InfluenceTick {
  kind: InfluenceKind;
  tick: Tick;
}

/** All that Influence does to a country, and for a person what they do. */
export interface PlayerInfluence {
  /** What is under way on it, oldest first. */
  on: InfluenceView[];
  /** Until when it is left alone by each kind (or can't do it again). */
  safe: InfluenceTick[];
  /** People only, for their own screen: what they ordered and still runs. */
  own: OwnInfluence[];
  /** People only: what they ordered lately, which raises the next price. */
  uses: InfluenceTick[];
  /**
   * People only: gold to add to theirs on the screens of the others, so that
   * a purse that empties, or fills up again, the very second something
   * happens tells nobody who paid. It goes back to 0 little by little.
   */
  veil: number;
}
