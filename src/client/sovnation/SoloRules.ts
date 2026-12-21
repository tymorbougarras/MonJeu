/**
 * The rules a SovNation solo game starts with, apart from the setup page so
 * the help can quote them.
 */

/**
 * A solo game is won with more than a quarter of the land and a clear lead
 * over the next country (Config.winLeadTenths). With 108 countries on Earth
 * nobody came near the old 60%: every game waited for the finale to end it.
 */
export const SOLO_WIN_THRESHOLD_TENTHS = 250;

/** Minute the finale starts, so a game ends within the hour. */
export const SOLO_FINALE_MINUTE = 50;
