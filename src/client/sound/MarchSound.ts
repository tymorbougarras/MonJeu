import { playCue, setBed } from "./CuePlayer";
import type { Heard } from "./Ear";

/** Level of the march with nobody yet, and what the whole army adds. */
const FEW = 0.55;
const MORE = 0.45;
/** What is left of it when those absorbed stand and wait. */
const STANDING = 0.35;
/** With no news of them for this long (the game is paused), nobody walks. */
const LOST_MS = 1_500;

/**
 * Key G: boots, a handful for the first troops and a whole army at the end.
 * No note that climbs: what grows is the crowd.
 */
export class MarchSound {
  private walking = false;
  /** They have arrived: whoever still comes in does so quietly. */
  private over = false;
  private lost: ReturnType<typeof setTimeout> | null = null;

  /** The key is pressed: the first boots answer at once. */
  start(): void {
    this.over = false;
    this.walk(0, true);
  }

  /** `share` of the army (0–1) on its way to the cursor. `near`: how much of
   *  it the player sees, once they no longer hold it. */
  walk(share: number, moving: boolean, near = 1): void {
    if (this.over) return;
    this.walking = true;
    this.expectNews(true);
    // Half the crowd is there from a quarter of the army on.
    const crowd = Math.sqrt(Math.max(0, Math.min(1, share)));
    const level = (FEW + MORE * crowd) * (moving ? 1 : STANDING) * near;
    setBed("order/march-few", level * Math.sqrt(1 - crowd));
    setBed("order/march-many", level * Math.sqrt(crowd));
  }

  /** Where they were sent: two last steps, and quiet. Against a country
   *  (`clash`) they run into its line and push. Null `at`: out of view, where
   *  nothing is heard. */
  arrive(share: number, clash: boolean, at: Heard | null): void {
    if (!this.walking) return;
    this.stop();
    this.over = true;
    if (at === null) return;
    const many = 0.6 + 0.4 * Math.sqrt(Math.max(0, Math.min(1, share)));
    playCue(clash ? "order/clash" : "order/halt", {
      gain: at.gain * many,
      pan: at.pan,
    });
  }

  stop(): void {
    this.walking = false;
    this.expectNews(false);
    setBed("order/march-few", 0);
    setBed("order/march-many", 0);
  }

  private expectNews(on: boolean): void {
    if (this.lost !== null) clearTimeout(this.lost);
    this.lost = on ? setTimeout(() => this.stop(), LOST_MS) : null;
  }
}
