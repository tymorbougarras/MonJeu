/**
 * Session flag set by "Play again" on a solo end screen: the home page that
 * loads next opens the solo window at once. In a module of its own because
 * the homepage must not import the game client (see LayerBoundaries).
 */
export const PLAY_AGAIN_KEY = "sov-play-again";
