/**
 * Resolution of the map's drawing, as a share of the screen's own pixels:
 * below 1 when the PC can't keep up (MapQuality.ts). Module state, as the
 * canvas size, the camera and the text scaling must always agree on it.
 */
let scale = 1;

export function renderScale(): number {
  return scale;
}

/** Only MapRenderer.setQuality, which resizes the canvas with it. */
export function setRenderScale(value: number): void {
  scale = value;
}

/**
 * The screen's device-pixel-ratio, for sizes that must look the same at any
 * quality. Capped at 2 to avoid rendering at 3x on very high-DPI (mobile)
 * displays, which costs ~9x the fragment work of 1x for a marginal visual
 * gain over 2x.
 */
export function displayDpr(): number {
  return Math.min(window.devicePixelRatio || 2, 2);
}

/**
 * Device-pixel-ratio used by the WebGL renderer for its backing store and all
 * screen↔world math: the screen's, times the quality's scale.
 *
 * Every renderer call site that previously read `window.devicePixelRatio`
 * must go through this so the canvas size, camera math, and text scaling stay
 * on the same coordinate system.
 */
export function renderDpr(): number {
  return displayDpr() * scale;
}
