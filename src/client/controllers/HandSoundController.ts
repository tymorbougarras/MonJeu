import type {
  EventBus,
  EventConstructor,
  GameEvent,
} from "@sovnation/shared/EventBus";
import type { Controller } from "../Controller";
import {
  CenterCameraEvent,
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
 * frame drawn round one's ships.
 */
export class HandSoundController implements Controller {
  private readonly off: (() => void)[] = [];
  private framing = false;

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
