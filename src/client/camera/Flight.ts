/**
 * How the camera goes from one place to another: it draws back as much as the
 * way is long, travels, and comes down again, always at the same felt speed
 * (van Wijk and Nuij, "Smooth and efficient zooming and panning"). Nothing
 * here knows of the game.
 */

export interface View {
  /** The tile in the middle of the screen. */
  x: number;
  y: number;
  /** Pixels to a tile. */
  zoom: number;
}

export interface Flight {
  /** How long it takes, ms. */
  readonly ms: number;
  /** Where the camera is after that share of the time, 0..1. */
  at(share: number): View;
}

/** How much it draws back on a long way; more is higher and quicker. */
const RISE = 1.25;
/** Felt speed: units of the path a second. */
const PACE = 2.6;
const SHORTEST_MS = 420;
const LONGEST_MS = 2200;

/** Leaves and lands softly: no jerk at either end. */
export function soft(t: number): number {
  const s = Math.max(0, Math.min(1, t));
  return s * s * s * (s * (s * 6 - 15) + 10);
}

/**
 * @param across the width of the screen, pixels
 * @param ms     how long it should take; its natural time if not given
 */
export function flight(
  from: View,
  to: View,
  across: number,
  ms?: number,
): Flight {
  const w0 = across / from.zoom;
  const w1 = across / to.zoom;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const far = Math.hypot(dx, dy);

  let length: number;
  let along: (s: number) => { gone: number; w: number };
  if (far < 1e-3 * w0) {
    // On the spot: only closer or further.
    const way = Math.log(w1 / w0);
    length = Math.abs(way) / RISE;
    along = (s) => ({ gone: s, w: w0 * Math.exp(way * s) });
  } else {
    const r2 = RISE * RISE;
    const b0 = (w1 * w1 - w0 * w0 + r2 * r2 * far * far) / (2 * w0 * r2 * far);
    const b1 = (w1 * w1 - w0 * w0 - r2 * r2 * far * far) / (2 * w1 * r2 * far);
    const r0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0);
    const r1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1);
    length = (r1 - r0) / RISE;
    along = (s) => {
      const r = r0 + RISE * s * length;
      const gone =
        (w0 / (r2 * far)) * (Math.cosh(r0) * Math.tanh(r) - Math.sinh(r0));
      return { gone, w: (w0 * Math.cosh(r0)) / Math.cosh(r) };
    };
  }

  const natural = (length / PACE) * 1000;
  return {
    ms: ms ?? Math.max(SHORTEST_MS, Math.min(LONGEST_MS, natural)),
    at(share) {
      if (share >= 1) return { ...to };
      const { gone, w } = along(soft(share));
      return {
        x: from.x + dx * gone,
        y: from.y + dy * gone,
        zoom: across / w,
      };
    },
  };
}
