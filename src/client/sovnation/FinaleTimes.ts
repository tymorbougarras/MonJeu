/**
 * When things happen in the last scene of a game, in seconds from the moment
 * it is won or lost. The music is written on the same times.
 */
export const VICTORY = {
  /** Three rolls of light over the map; the flag climbs meanwhile. */
  beats: [0, 0.62, 1.24],
  /** The flag is up, the title falls into place. */
  title: 1.86,
  /** Confetti, and the great bouquet of fireworks. */
  climax: 4.34,
  /**
   * Fireworks over the scene: when each bursts, and where on the screen, 0..1
   * from its left and its top. Two alone, then the bouquet.
   */
  rockets: [
    { bursts: 2.7, x: 0.14, y: 0.34 },
    { bursts: 3.4, x: 0.87, y: 0.28 },
    { bursts: 4.34, x: 0.2, y: 0.24 },
    { bursts: 4.34, x: 0.8, y: 0.3 },
    { bursts: 4.5, x: 0.07, y: 0.52 },
    { bursts: 4.6, x: 0.93, y: 0.5 },
    { bursts: 4.85, x: 0.3, y: 0.44 },
    { bursts: 4.95, x: 0.69, y: 0.2 },
    { bursts: 5.4, x: 0.13, y: 0.22 },
    { bursts: 5.7, x: 0.88, y: 0.42 },
    { bursts: 6.2, x: 0.24, y: 0.6 },
  ],
  /** The end screen opens; the fireworks go on over the map. */
  opens: 6.6,
  /** The last of them. */
  ends: 15,
} as const;

export const DEFEAT = {
  /** Twice the dark comes closer. */
  beats: [0, 1.05],
  /** The last light goes out; the flag is at half mast. */
  out: 2.1,
  title: 2.5,
  opens: 5.6,
} as const;
