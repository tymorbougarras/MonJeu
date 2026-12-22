/**
 * Closer together than this, two frames are one too many: a 120 Hz screen
 * then draws the map every other time and a 240 Hz one every third, while a
 * screen of up to 100 Hz draws it each time. The interval is always a whole
 * number of the screen's own, so the movement stays even.
 */
const MIN_GAP_MS = 9.5;

/** Keeps the map's drawing near 60 frames per second on faster screens. */
export class FramePacer {
  private lastMs = -Infinity;

  /** Whether to draw on this animation frame. */
  due(nowMs: number): boolean {
    if (nowMs - this.lastMs < MIN_GAP_MS) return false;
    this.lastMs = nowMs;
    return true;
  }
}
