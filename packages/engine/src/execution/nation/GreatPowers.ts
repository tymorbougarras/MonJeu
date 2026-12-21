import { Difficulty } from "@sovnation/engine-api/game/GameTypes";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { simpleHash } from "@sovnation/engine-lib/Util";
import { Game, Player } from "../../game/Game";

/**
 * SovNation: a handful of nations play for the win. Without them 90 of the
 * 109 nations were still standing after an hour, the first at 5% of the
 * land, and nobody was the player's rival. One per part of the world is
 * drawn from the lists below each game; it earns more and fights like a
 * conqueror (NationStance), and its card says so.
 */
const POWER_REGIONS: readonly (readonly string[])[] = [
  ["us", "ca", "mx"],
  ["br", "ar"],
  ["fr", "de", "gb", "tr"],
  ["ru", "kz"],
  ["cn", "jp", "in"],
  ["eg", "ng", "za"],
  ["ir", "sa"],
];

/** How many of those parts of the world have one, keyed by difficulty. */
const POWER_COUNT: Record<Difficulty, number> = {
  [Difficulty.Easy]: 3,
  [Difficulty.Medium]: 4,
  [Difficulty.Hard]: 5,
  [Difficulty.Impossible]: 5,
};

/** Gold a great power gets each tick on top of its work, keyed by difficulty. */
export const POWER_GOLD: Record<Difficulty, bigint> = {
  [Difficulty.Easy]: 50n,
  [Difficulty.Medium]: 200n,
  [Difficulty.Hard]: 300n,
  [Difficulty.Impossible]: 400n,
};

/** Troops it gets each tick on top of its own, as a share of its cap. */
export const POWER_TROOPS: Record<Difficulty, number> = {
  [Difficulty.Easy]: 0.0003,
  [Difficulty.Medium]: 0.0006,
  [Difficulty.Hard]: 0.0008,
  [Difficulty.Impossible]: 0.0008,
};

/** Below this many nations on the map, every one counts and none is raised. */
const MIN_NATIONS = 40;

const drawn = new WeakMap<Game, ReadonlySet<string>>();

/**
 * The ids of this game's great powers. Drawn from what a game starts with
 * (its nations and their ids, themselves drawn from the game's), so every
 * client, and a game loaded from a snapshot, finds the same.
 */
export function greatPowers(game: Game): ReadonlySet<string> {
  const known = drawn.get(game);
  if (known !== undefined) return known;
  const ids = new Set<string>();
  const { tutorial, difficulty } = game.config().gameConfig();
  if (tutorial !== true && game.nations().length >= MIN_NATIONS) {
    const byFlag = new Map<string, string>();
    let seed = 0;
    for (const { playerInfo } of game.nations()) {
      if (playerInfo.nationFlag === null) continue;
      byFlag.set(playerInfo.nationFlag, playerInfo.id);
      seed = (seed + simpleHash(playerInfo.id)) % 1_000_003;
    }
    const random = new PseudoRandom(seed);
    const picks: string[] = [];
    for (const flags of POWER_REGIONS) {
      const here = flags.filter((f) => byFlag.has(f));
      if (here.length > 0) picks.push(byFlag.get(random.randElement(here))!);
    }
    for (const id of random
      .shuffleArray(picks)
      .slice(0, POWER_COUNT[difficulty])) {
      ids.add(id);
    }
  }
  drawn.set(game, ids);
  return ids;
}

export function isGreatPower(game: Game, player: Player): boolean {
  return greatPowers(game).has(player.id());
}
