import { GameMapType } from "@sovnation/engine-api/game/GameTypes";
import { SOV_DEFAULT_MAP } from "@sovnation/shared/SovRules";

/**
 * What SovNation offers for now: private games between friends on one
 * detailed Earth. Everything else the original game had (the other maps,
 * public lobbies, ranked play, leaderboards, clans, the store…) is still in
 * the code, only hidden; widen these lists to bring it back.
 */

/** The maps players can pick. The first one is the default. */
export const SOV_MAPS: readonly GameMapType[] = [SOV_DEFAULT_MAP];

export { SOV_DEFAULT_MAP };

/** True when the map list is short enough to skip the tabs and search. */
export const SOV_SIMPLE_MAP_PICKER = SOV_MAPS.length <= 8;

/**
 * Accounts, achievements and the store live on OpenFront's closed API,
 * which SovNation doesn't run. Their buttons stay in the code, hidden,
 * until SovNation has accounts of its own.
 */
export const SOV_ACCOUNTS = false;

/**
 * Crowd Control lets the viewers of a stream act on a game, through a pack
 * that is OpenFront's. Its settings tab and its lobby option stay in the
 * code, hidden, until SovNation has a pack of its own.
 */
export const SOV_CROWD_CONTROL: boolean = false;

/**
 * OpenFront's promotions (store, Steam, its Discord and YouTube) on the end
 * screen. Hidden: SovNation has none of its own yet. An object so tests of
 * the kept promo code can switch them back on.
 */
export const sovPromos = { enabled: false };
