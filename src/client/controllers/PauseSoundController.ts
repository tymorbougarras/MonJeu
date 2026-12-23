import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import type { EventBus } from "@sovnation/shared/EventBus";
import type { Controller } from "../Controller";
import { GameStillEvent } from "../sound/Sounds";
import { PauseGameIntentEvent } from "../Transport";
import type { GameView } from "../view";

/** A pause that was asked for and hasn't come after this many ticks was
 *  turned down: the game is heard again. */
const GIVES_UP = 30;

/**
 * Says when the game stands still, to whatever makes a sound (SoundManager):
 * at once when the pause is asked for here, and with the game's own word when
 * it is somebody else's, the host of a private game, or a save that opens.
 */
export class PauseSoundController implements Controller {
  private still = false;
  /** Ticks since something was asked for that the game hasn't done yet. */
  private waits: number | null = null;

  constructor(
    private readonly game: GameView,
    private readonly eventBus: EventBus,
  ) {}

  init(): void {
    this.eventBus.on(PauseGameIntentEvent, this.onAsked);
    // LocalServer opens a resumed game paused: not a note before that.
    if (this.game.resumedFromSave()) this.ask(true);
  }

  dispose(): void {
    this.eventBus.off(PauseGameIntentEvent, this.onAsked);
  }

  private onAsked = ({ paused }: PauseGameIntentEvent): void => {
    if (paused !== this.still) this.ask(paused);
  };

  private ask(still: boolean): void {
    this.waits = 0;
    this.say(still, false);
  }

  tick(): void {
    const told = this.game.updatesSinceLastTick()?.[GameUpdateType.GamePaused];
    const last = told?.[told.length - 1];
    if (last !== undefined) {
      this.waits = null;
      if (last.paused || this.still) this.say(last.paused, true);
      return;
    }
    // Neither the ticks still to come, nor those the test panel lets go by in
    // a paused game, say that it goes on.
    if (this.waits === null || this.game.isCatchingUp()) return;
    if (++this.waits <= GIVES_UP) return;
    this.waits = null;
    this.say(!this.still, true);
  }

  private say(still: boolean, settled: boolean): void {
    this.still = still;
    this.eventBus.emit(new GameStillEvent(still, settled));
  }
}
