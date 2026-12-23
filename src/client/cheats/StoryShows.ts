/**
 * The story of the game in the gallery of the test panel: each of its scenes
 * at once, in the middle of the screen. They are made up: nothing of them goes
 * into the chronicle, and nothing of the game changes. Only the film and
 * the front page are true: those of the game so far.
 */

import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { PlaySoundEffectEvent } from "../sound/Sounds";
import type { Battle } from "../story/BattleWatch";
import type { BattleMoment, Hero } from "../story/Chronicle";
import { Gazetteer } from "../story/Places";
import { flagCode, shipLabel, shipName } from "../story/ShipNames";
import {
  BattleNamedEvent,
  BattleRememberedEvent,
  FamousShipLostEvent,
  ShipNamedEvent,
  ShowStoryEvent,
  WonderPaysEvent,
  WonderTakenEvent,
} from "../story/StoryEvents";
import { onTheMap, storyLang } from "../story/Words";
import type { UnitView } from "../view";
import type { CheatDesk } from "./CheatDesk";

export const STORIES = [
  "battle",
  "battle_others",
  "stone",
  "ship",
  "ship_lost",
  "ship_sunk",
  "wonder_won",
  "wonder_pays",
  "wonder_lost",
  "film",
  "page",
] as const;
export type StoryShow = (typeof STORIES)[number];

const SHIPS = [
  UnitType.Warship,
  UnitType.AircraftCarrier,
  UnitType.Submarine,
] as const;
/** The board of a ship stays this long, ms. */
const BOARD_STAYS = 8000;

let putAway: ReturnType<typeof setTimeout> | null = null;

export function playStory(show: StoryShow, desk: CheatDesk): void {
  const { game } = desk;
  const { camera, view, eventBus } = desk.place;
  if (show === "film" || show === "page") {
    eventBus.emit(new ShowStoryEvent(show));
    return;
  }
  const at = camera.screenToWorldCoordinates(innerWidth / 2, innerHeight / 2);
  if (!game.isValidCoord(at.x, at.y)) return;
  const tile = game.ref(at.x, at.y);
  const me = desk.me()?.smallID() ?? 1;
  const other =
    desk.countries().find((p) => p.smallID() !== me && p.isAlive()) ?? null;
  const them = other?.smallID() ?? me;

  if (show === "battle" || show === "battle_others") {
    const sea = !game.isLand(tile);
    const { place } = new Gazetteer(game.width(), game.height()).nearest(
      at.x,
      at.y,
      sea,
    );
    const battle = { x: at.x, y: at.y, attacker: me, defender: them };
    eventBus.emit(
      new BattleNamedEvent(battle as Battle, place, 1, show === "battle"),
    );
    return;
  }
  if (show === "stone") {
    // For its sound: the stones it sets are those of the game.
    const over = {
      x: at.x,
      y: at.y,
      attacker: me,
      defender: them,
      place: null,
    };
    eventBus.emit(new BattleRememberedEvent(over as BattleMoment, true));
    // Until the next battle of the game sets down its own.
    view.setMemorials([{ x: at.x, y: at.y, fresh: true }]);
    // Not the news of a battle: the ones of this game would come back.
    eventBus.emit(new PlaySoundEffectEvent("state/battle-remembered"));
    return;
  }
  if (show.startsWith("wonder")) {
    // The first of the list will do: they all have the same words.
    eventBus.emit(
      show === "wonder_won"
        ? new WonderTakenEvent(0, tile, them, me)
        : show === "wonder_pays"
          ? new WonderPaysEvent(0, tile, me)
          : new WonderTakenEvent(0, tile, me, them),
    );
    return;
  }

  let ship: UnitView | null = null;
  let near = Infinity;
  for (const type of SHIPS) {
    for (const u of game.units(type)) {
      const d = Math.hypot(game.x(u.tile()) - at.x, game.y(u.tile()) - at.y);
      if (d < near) [near, ship] = [d, u];
    }
  }
  const hero: Hero = {
    unit: ship?.id() ?? 0,
    of: show === "ship_sunk" ? them : me,
    what: "warship",
    sunk: 5,
    transports: 2,
    name: shipName(
      flagCode((show === "ship_sunk" ? other : desk.me())?.cosmetics.flag),
      tile,
      new Set(),
    ),
    namedAt: null,
    lost: null,
    lostTo: null,
  };
  if (show !== "ship") {
    const mine = show === "ship_lost";
    eventBus.emit(new FamousShipLostEvent(hero, tile, mine, !mine));
    return;
  }
  eventBus.emit(new ShipNamedEvent(hero, ship?.tile() ?? tile, true));
  if (ship === null) return;
  view.setFamousShip({
    unit: ship.id(),
    unitType: ship.type(),
    sunk: hero.sunk,
    boats: hero.transports,
    name: onTheMap(shipLabel(hero.name!, storyLang())),
    mine: true,
  });
  if (putAway !== null) clearTimeout(putAway);
  putAway = setTimeout(() => view.setFamousShip(null), BOARD_STAYS);
}
