/**
 * When things happen in the film of a game, in seconds. Its music has twelve
 * bars of 2.5 s, then a last chord (FILM_TRACK in sound/Sounds.ts): the great
 * moments fall on the bars, the game ends on the chord.
 */
export const FILM = {
  fps: 30,
  bar: 2.5,
  /** The title goes and the game begins. */
  opens: 2.5,
  /** First bar a great moment can be on: before, the world fills up. */
  first: 5,
  /** Last one: its name has to be read before the end. */
  last: 27.5,
  /** The last chord: the world as it stands, and who won. */
  chord: 30,
  length: 35,
} as const;

/** Its picture, in its own pixels; each is two of the video's. */
export const PICTURE = {
  w: 960,
  h: 540,
  /** Rows of the map in it, down to the seas of the far south; the words are
   *  under. */
  map: 420,
  scale: 2,
} as const;

/** How far each bomb reaches, in cells of the land log, and how long it is
 *  seen. A great moment's is drawn larger. */
export const BLAST = {
  atom: { reach: 8, lasts: 2.1 },
  hydrogen: { reach: 21, lasts: 2.7 },
  mirv: { reach: 7, lasts: 1.5 },
  great: 1.5,
} as const;

/** A battle's name on the map, from its beat. */
export const TITLE = { comes: -0.15, stays: 2.1, leaves: 0.3 } as const;
/** The words under the map. */
export const CAPTION = { stays: 2.3, fade: 0.22 } as const;
/** The camera goes to a place, stays, comes back. */
export const CAMERA = {
  goes: 0.85,
  stays: 1.75,
  returns: 0.9,
  near: 2,
} as const;
