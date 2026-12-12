import { GameMapType } from "@openfront/engine-api/game/GameTypes";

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
