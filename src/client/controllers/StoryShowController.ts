import { GameType } from "@sovnation/engine-api/game/GameTypes";
import type { EventBus } from "@sovnation/shared/EventBus";
import type { Controller } from "../Controller";
import type { MapRenderer } from "../render/gl/MapRenderer";
import { chroniclerOf } from "../story/Recorder";
import { ShowStoryEvent } from "../story/StoryEvents";
import type { StoryStage } from "../story/StoryStage";
import { PauseGameIntentEvent } from "../Transport";
import type { GameView } from "../view/GameView";

/**
 * Opens the film of the game, or its front page, when it is asked for: their
 * code only comes then. A solo game waits while they are looked at.
 */
export class StoryShowController implements Controller {
  private stage: StoryStage | null = null;
  private isOpening = false;

  constructor(
    private readonly game: GameView,
    private readonly eventBus: EventBus,
    private readonly view: Pick<MapRenderer, "wholeMap" | "setResting">,
  ) {}

  init(): void {
    this.eventBus.on(ShowStoryEvent, this.onShow);
  }

  dispose(): void {
    this.eventBus.off(ShowStoryEvent, this.onShow);
    this.stage?.close();
  }

  private onShow = ({ show }: ShowStoryEvent): void => void this.open(show);

  private async open(show: ShowStoryEvent["show"]): Promise<void> {
    const { game, eventBus, view } = this;
    const chronicler = chroniclerOf(game);
    if (chronicler === undefined || this.stage !== null || this.isOpening) {
      return;
    }
    this.isOpening = true;
    try {
      const stage =
        show === "film"
          ? new (await import("../story/film/FilmScreen")).FilmScreen()
          : new (await import("../story/page/PageScreen")).PageScreen();
      stage.source = { game, chronicler, view, eventBus };
      this.present(stage);
    } catch (e) {
      console.warn("the story of the game does not open", e);
    } finally {
      this.isOpening = false;
    }
  }

  private present(stage: StoryStage): void {
    const { game, eventBus, view } = this;
    const waits =
      game.config().gameConfig().gameType === GameType.Singleplayer &&
      !game.isPaused();
    if (waits) eventBus.emit(new PauseGameIntentEvent(true));
    view.setResting(true);
    stage.onClosed = () => {
      this.stage = null;
      view.setResting(false);
      if (waits) eventBus.emit(new PauseGameIntentEvent(false));
    };
    this.stage = stage;
    document.body.append(stage);
  }
}
