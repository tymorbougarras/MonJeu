import type { GameEvent } from "@sovnation/shared/EventBus";
import type { Battle } from "./BattleWatch";
import type { Hero } from "./Chronicle";
import type { Place } from "./Places";

/**
 * What the chronicle says out loud while the game is played: for the map, the
 * news and the ear. None is sent while the page catches up with a game.
 */

/** A battle has become a great one: its name shows on the map. */
export class BattleNamedEvent implements GameEvent {
  constructor(
    readonly battle: Readonly<Battle>,
    readonly place: Place,
    /** Second battle of this place, third… */
    readonly nth: number,
    /** The player fights in it. */
    readonly mine: boolean,
  ) {}
}

/** A named battle is over: a stone stays where it was fought. */
export class BattleRememberedEvent implements GameEvent {
  constructor(
    readonly x: number,
    readonly y: number,
    readonly mine: boolean,
  ) {}
}

/** A ship has sunk enough of the enemy to be given a name. */
export class ShipNamedEvent implements GameEvent {
  constructor(
    readonly ship: Readonly<Hero>,
    readonly tile: number,
    readonly mine: boolean,
  ) {}
}

/** One more mark on the hull of a ship that has a name. */
export class ShipMarkEvent implements GameEvent {
  constructor(
    readonly ship: Readonly<Hero>,
    readonly tile: number,
    readonly mine: boolean,
  ) {}
}

/** A ship that had a name went down. */
export class FamousShipLostEvent implements GameEvent {
  constructor(
    readonly ship: Readonly<Hero>,
    readonly tile: number,
    readonly mine: boolean,
    /** The player sank it. */
    readonly byMe: boolean,
  ) {}
}
