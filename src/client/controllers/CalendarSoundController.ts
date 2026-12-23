import { GameType } from "@sovnation/engine-api/game/GameTypes";
import type { Controller } from "../Controller";
import { earthAt } from "../render/gl/places/Styles";
import { playCue } from "../sound/CuePlayer";
import type { SoundEffect } from "../sound/Sounds";
import type { GameView } from "../view";

/** By quarter of the year from December on, north of the equator: six months
 *  away south of it. */
const SEASONS: readonly SoundEffect[] = [
  "world/winter",
  "world/spring",
  "world/summer",
  "world/autumn",
];
/** December, as a share of a quarter. */
const DECEMBER = 0.34;
/** Degrees from the equator under which the year has no seasons to speak of. */
const TROPIC = 15;
/** It is no news: a breath behind the rest. */
const SEASON = 0.8;
/** The last seconds before a game between people starts are counted, and those
 *  before the end of a game with a clock, as long as it flashes. */
const COUNTED = 3;
const LAST = 10;

/**
 * What only the clock decides: the last seconds before a game starts, the end
 * of the opening truce, and the four turns of the year, as they come to the
 * player's own country.
 */
export class CalendarSoundController implements Controller {
  private season: SoundEffect | null | undefined;
  private truce = false;
  private left = Infinity;
  private toTheEnd = Infinity;

  constructor(private readonly game: GameView) {}

  tick(): void {
    this.start();
    this.end();
    this.truceEnds();
    this.yearTurns();
  }

  private start(): void {
    const { game } = this;
    const config = game.config();
    if (config.gameConfig().gameType === GameType.Singleplayer) return;
    const was = this.left;
    this.left = game.inSpawnPhase()
      ? Math.ceil((config.numSpawnPhaseTurns() - game.ticks()) / 10)
      : 0;
    if (was === Infinity || this.left >= was || this.left > COUNTED) return;
    playCue("state/count", { gain: this.left > 0 ? 0.8 : 1 });
  }

  private end(): void {
    const { game } = this;
    const minutes = game.config().gameConfig().maxTimerValue;
    if (!minutes || game.inSpawnPhase() || game.gameOver()) return;
    const was = this.toTheEnd;
    this.toTheEnd = Math.ceil(minutes * 60 - game.elapsedGameSeconds());
    if (was === Infinity || this.toTheEnd >= was || game.isCatchingUp()) return;
    if (this.toTheEnd > LAST || this.toTheEnd < 0) return;
    playCue("state/count", { gain: 0.8 });
  }

  private truceEnds(): void {
    const { game } = this;
    const was = this.truce;
    this.truce =
      game.config().hasExtendedSpawnImmunity() && game.isSpawnImmunityActive();
    if (was && !this.truce && !game.isCatchingUp()) playCue("state/truce-over");
  }

  private yearTurns(): void {
    const was = this.season;
    this.season = this.seasonHere();
    // Where a game or a save opens, it has been that season for a while.
    if (was === undefined || !this.season || this.season === was) return;
    if (!this.game.isCatchingUp()) playCue(this.season, { gain: SEASON });
  }

  private seasonHere(): SoundEffect | null | undefined {
    const { game } = this;
    const year = game.config().seasonAt(game.ticks())?.year;
    if (year === undefined) return null;
    const home = game.myPlayer()?.nameLocation();
    if (!home) return this.season;
    const [lat] = earthAt(home.x, home.y, game.width(), game.height());
    if (Math.abs(lat) < TROPIC) return null;
    const quarter = Math.floor(year * 4 + DECEMBER) + (lat < 0 ? 2 : 0);
    return SEASONS[quarter % SEASONS.length];
  }
}
