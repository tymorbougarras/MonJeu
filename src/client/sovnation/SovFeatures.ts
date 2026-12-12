import { GameMapType } from "@sovnation/engine-api/game/GameTypes";

/**
 * What SovNation offers for now: private games between friends on one
 * detailed Earth. Everything else the original game had (the other maps,
 * public lobbies, ranked play, leaderboards, clans, the store…) is still in
 * the code, only hidden; widen these lists to bring it back.
 */

/** The maps players can pick. The first one is the default. */
export const SOV_MAPS: readonly GameMapType[] = [GameMapType.World4000];

export const SOV_DEFAULT_MAP: GameMapType = SOV_MAPS[0];

/** True when the map list is short enough to skip the tabs and search. */
export const SOV_SIMPLE_MAP_PICKER = SOV_MAPS.length <= 8;

/**
 * Accounts, achievements and the store live on OpenFront's closed API,
 * which SovNation doesn't run. Their buttons stay in the code, hidden,
 * until SovNation has accounts of its own.
 */
export const SOV_ACCOUNTS = false;

/**
 * OpenFront's promotions (store, Steam, its Discord and YouTube) on the end
 * screen. Hidden: SovNation has none of its own yet. An object so tests of
 * the kept promo code can switch them back on.
 */
export const sovPromos = { enabled: false };

/**
 * OpenFront's tutorial video in the help page: it shows OpenFront's game,
 * not SovNation's, so it stays hidden until SovNation has a video.
 */
export const sovTutorialVideo = { enabled: false };
