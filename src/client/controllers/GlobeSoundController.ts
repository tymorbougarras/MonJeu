import { EventBus } from "@sovnation/shared/EventBus";
import { Controller } from "../Controller";
import { DragEvent } from "../InputHandler";
import { ENTER_MS, LEAVE_MS } from "../render/gl/globe/GlobeMotion";
import { preloadCue } from "../sound/CuePlayer";
import { PlaySoundEffectEvent, type SoundEffect } from "../sound/Sounds";
import { GlobeChangeEvent, type TransformHandler } from "../TransformHandler";

/** The globe turns in a ring of brass: pixels of the hand from one tooth to
 *  the next, and the least time between two, in milliseconds. */
const TOOTH = 44;
const TOOTH_MS = 60;

/** The map that curls up into a globe, unrolls, and turns under the hand. */
export class GlobeSoundController implements Controller {
  private turned = 0;
  private lastTooth = -Infinity;
  /** While it changes, the hand doesn't turn it. */
  private busyUntil = -Infinity;

  constructor(
    private readonly eventBus: EventBus,
    private readonly transform: TransformHandler,
  ) {}

  init(): void {
    this.eventBus.on(GlobeChangeEvent, this.onChange);
    this.eventBus.on(DragEvent, this.onDrag);
  }

  dispose(): void {
    this.eventBus.off(GlobeChangeEvent, this.onChange);
    this.eventBus.off(DragEvent, this.onDrag);
  }

  private onChange = ({ to }: GlobeChangeEvent): void => {
    const rising = to === "globe";
    this.turned = 0;
    this.busyUntil = performance.now() + (rising ? ENTER_MS : LEAVE_MS);
    this.play(rising ? "globe/rise" : "globe/dive");
    if (rising) preloadCue("globe/dive");
  };

  private onDrag = ({ deltaX, deltaY }: DragEvent): void => {
    const now = performance.now();
    if (!this.transform.onGlobe() || now < this.busyUntil) return;
    this.turned += Math.hypot(deltaX, deltaY);
    if (this.turned < TOOTH) return;
    this.turned %= TOOTH;
    if (now - this.lastTooth < TOOTH_MS) return;
    this.lastTooth = now;
    this.play("globe/notch");
  };

  private play(cue: SoundEffect): void {
    this.eventBus.emit(new PlaySoundEffectEvent(cue));
  }
}
