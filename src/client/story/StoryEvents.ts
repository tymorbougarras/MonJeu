import type { GameEvent } from "@sovnation/shared/EventBus";
import type { OfIconName } from "../components/OfIcon";
import type { EventParam } from "../hud/layers/EventText";
import type { Battle } from "./BattleWatch";
import type { BattleMoment, Hero } from "./Chronicle";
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
    readonly battle: Readonly<BattleMoment>,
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

/** A wonder of the world has another master, or none. */
export class WonderTakenEvent implements GameEvent {
  constructor(
    /** Number in WONDERS. */
    readonly wonder: number,
    readonly tile: number,
    /** Small ids, 0 for nobody. */
    readonly from: number,
    readonly to: number,
  ) {}
}

/** Its land was kept long enough: a wonder begins to pay its master. */
export class WonderPaysEvent implements GameEvent {
  constructor(
    readonly wonder: number,
    readonly tile: number,
    readonly owner: number,
  ) {}
}

/** Somebody asks for the film of the game, or for the newspaper's front page
 *  (StoryShowController). */
export class ShowStoryEvent implements GameEvent {
  constructor(readonly show: "film" | "page") {}
}

/** Somebody wants the end screen back, that they had closed (WinModal). */
export class ShowEndScreenEvent implements GameEvent {}

/** The end screen has been shown: it can be asked for again. */
export class EndScreenShownEvent implements GameEvent {}

/** The winner goes on with the game they have just won (WinModal). */
export class KeepPlayingEvent implements GameEvent {}

/** The film plays, with its own music, or no longer does. */
export class FilmPlaysEvent implements GameEvent {
  constructor(readonly plays: boolean) {}
}

/** The newspaper comes out: the press, then the sheet that lands. */
export class FrontPageOutEvent implements GameEvent {}

/** A line of the news for the player (EventsDisplay). */
export class NewsEvent implements GameEvent {
  constructor(
    readonly news: {
      /** Of the translation. */
      key: string;
      params: Record<string, EventParam>;
      /** The params that stand out. */
      strong: readonly string[];
      icon: OfIconName;
      /** Where a click on it goes. */
      tile?: number;
      /** Good to know, no more. */
      minor?: boolean;
      /** It says all there is to say about the loss of this unit. */
      insteadOfLoss?: number;
    },
  ) {}
}
