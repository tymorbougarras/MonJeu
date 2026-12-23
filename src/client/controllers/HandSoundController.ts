import type {
  EventBus,
  EventConstructor,
  GameEvent,
} from "@sovnation/shared/EventBus";
import type { Controller } from "../Controller";
import {
  AlternateViewEvent,
  CenterCameraEvent,
  RefreshGraphicsEvent,
  SelectAllWarshipsEvent,
  ToggleCoordinateGridEvent,
  TogglePerformanceOverlayEvent,
  WarshipSelectionBoxCancelEvent,
  WarshipSelectionBoxCompleteEvent,
  WarshipSelectionBoxUpdateEvent,
} from "../InputHandler";
import { playCue } from "../sound/CuePlayer";
import { byHand } from "../sound/DeskSounds";
import {
  GoToPlayerEvent,
  GoToPositionEvent,
  GoToUnitEvent,
} from "../TransformHandler";

/**
 * What the hand does on the map itself, where there is no button to answer it
 * (sound/DeskSounds.ts): the view that travels to what was asked for, the
 * frame drawn round one's ships, the map looked at another way, the keys that
 * do what no button does.
 */
export class HandSoundController implements Controller {
  private readonly off: (() => void)[] = [];
  private framing = false;
  private studying = false;

  constructor(private readonly eventBus: EventBus) {}

  init(): void {
    for (const travel of [
      GoToPlayerEvent,
      GoToPositionEvent,
      GoToUnitEvent,
      CenterCameraEvent,
    ] as EventConstructor<GameEvent>[]) {
      // The game also moves the view by itself: that is no touch.
      this.on(travel, () => byHand() && playCue("ui/glide"));
    }
    this.on(WarshipSelectionBoxUpdateEvent, () => {
      if (!this.framing) playCue("ui/grab");
      this.framing = true;
    });
    this.on(WarshipSelectionBoxCompleteEvent, () => {
      if (this.framing) playCue("ui/drop");
      this.framing = false;
    });
    this.on(WarshipSelectionBoxCancelEvent, () => (this.framing = false));
    this.on(SelectAllWarshipsEvent, () => playCue("ui/select"));
    this.on(AlternateViewEvent, ({ alternateView }) => {
      if (alternateView === this.studying) return;
      this.studying = alternateView;
      playCue(alternateView ? "ui/study" : "ui/study-off");
    });
    this.on(ToggleCoordinateGridEvent, ({ enabled }) =>
      playCue(enabled ? "ui/on" : "ui/off"),
    );
    this.on(TogglePerformanceOverlayEvent, () => playCue("ui/select"));
    this.on(RefreshGraphicsEvent, () => playCue("ui/tap"));
  }

  dispose(): void {
    for (const off of this.off.splice(0)) off();
  }

  private on<T extends GameEvent>(
    type: EventConstructor<T>,
    heard: (event: T) => void,
  ): void {
    this.eventBus.on(type, heard);
    this.off.push(() => this.eventBus.off(type, heard));
  }
}
