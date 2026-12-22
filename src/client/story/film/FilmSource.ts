import type { EventBus } from "@sovnation/shared/EventBus";
import type { GameView } from "../../view/GameView";
import type { Chronicler } from "../Chronicler";
import type { FilmView } from "./FilmShow";

/** What the film, and the front page, are made of. */
export interface FilmSource {
  game: GameView;
  chronicler: Chronicler;
  view: FilmView;
  eventBus: EventBus;
}
