/**
 * Closer together than this, two frames are one too many: a 120 Hz screen
 * then draws the map every other time and a 240 Hz one every third, while a
 * screen of up to 100 Hz draws it each time. The interval is always a whole
 * number of the screen's own, so the movement stays even.
 */
const MIN_GAP_MS = 9.5;

/**
 * Keeps the map's drawing near 60 frames per second on faster screens, unless
 * the player unlocked it: then every frame of the screen is drawn.
 */
export class FramePacer {
  private lastMs = -Infinity;

  constructor(private readonly unlocked: () => boolean) {}

  /** Whether to draw on this animation frame. */
  due(nowMs: number): boolean {
    if (nowMs - this.lastMs < MIN_GAP_MS && !this.unlocked()) return false;
    this.lastMs = nowMs;
    return true;
  }
}

/** Whether a screen this fast shows more once the frames are unlocked. */
export function fasterUnlocked(screenFps: number): boolean {
  return 1000 / screenFps < MIN_GAP_MS;
}

/** How many frames a second are drawn on a screen this fast, at most. */
export function pacedFps(screenFps: number, unlocked: boolean): number {
  if (unlocked) return screenFps;
  return screenFps / Math.ceil((MIN_GAP_MS * screenFps) / 1000);
}
